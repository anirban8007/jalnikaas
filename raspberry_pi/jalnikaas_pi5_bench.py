#!/usr/bin/env python3
"""Jal-Nikaas Raspberry Pi 5 two-box bench telemetry and alert controller."""

import argparse
import datetime
import json
import math
import os
import statistics
import sys
import time
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

PIN_TRIG_A = 17
PIN_ECHO_A = 27
PIN_TRIG_B = 22
PIN_ECHO_B = 23
PIN_GREEN_LED = 24
PIN_RED_LED = 25
PIN_BUZZER = 18

DEFAULT_CONFIG: Dict[str, Any] = {
    "node_key": "N1",
    "website_url": "https://jalnikaas-lac.vercel.app/api/telemetry/bench",
    "poll_interval_s": 2.0,
    "samples_per_read": 5,
    "inter_sensor_delay_s": 0.08,
    "max_distance_cm": 400.0,
    "min_distance_cm": 2.0,
    "sensor_a_height_from_bed_cm": 20.0,
    "sensor_b_height_from_bed_cm": 20.0,
    "box_a_red_below_cm": 3.0,
    "box_a_green_min_cm": 3.0,
    "box_a_green_max_cm": 4.5,
    "box_b_red_below_cm": 4.5,
    "box_b_green_min_cm": 3.0,
    "box_b_green_max_cm": 7.0,
    "buzzer_frequency_hz": 2000,
}


class HardwareController:
    """Controls the two ultrasonic sensors and shared bench indicators."""

    def __init__(self, simulate: bool = False, buzzer_freq_hz: int = 2000) -> None:
        self.simulate = simulate
        self.buzzer_freq_hz = buzzer_freq_hz
        self.sensor_a = None
        self.sensor_b = None
        self.green_led = None
        self.red_led = None
        self.buzzer = None
        self._sim_step = 0
        self._distance_sensor_class = None

        if not simulate:
            self._init_hardware()

    def _init_hardware(self) -> None:
        try:
            from gpiozero import Device, DistanceSensor, LED, PWMOutputDevice
            from gpiozero.pins.mock import MockFactory
        except ImportError as exc:
            raise RuntimeError(
                "gpiozero is required for hardware mode; install python3-gpiozero "
                "or run with --sim."
            ) from exc

        try:
            from gpiozero.pins.lgpio import LGPIOFactory

            Device.pin_factory = LGPIOFactory()
        except Exception as exc:
            print(
                f"[WARN] Could not initialize LGPIOFactory; using gpiozero's default pin factory: {exc}",
                file=sys.stderr,
            )

        try:
            self._distance_sensor_class = DistanceSensor
            self.green_led = LED(PIN_GREEN_LED)
            self.red_led = LED(PIN_RED_LED)
            self.buzzer = PWMOutputDevice(
                PIN_BUZZER,
                frequency=max(100, int(self.buzzer_freq_hz)),
                initial_value=0.0,
            )
            if isinstance(Device.pin_factory, MockFactory):
                raise RuntimeError(
                    "gpiozero selected MockFactory; install python3-rpi-lgpio for Pi 5 hardware."
                )
        except Exception as exc:
            self.cleanup()
            raise RuntimeError(
                f"Failed to initialize Raspberry Pi 5 GPIO hardware: {exc}. "
                "Check GPIO access and the wiring, or run with --sim."
            ) from exc

    def _read_single_sensor_cm(
        self,
        echo_pin: int,
        trigger_pin: int,
        samples: int,
        min_cm: float,
        max_cm: float,
    ) -> Optional[float]:
        readings: List[float] = []
        sensor = self._distance_sensor_class(
            echo=echo_pin,
            trigger=trigger_pin,
            min_distance=0.02,
            max_distance=4.0,
            queue_len=1,
        )
        try:
            for _ in range(max(1, samples)):
                try:
                    distance_cm = round(float(sensor.distance) * 100.0, 2)
                except Exception as exc:
                    print(f"[WARN] Ultrasonic sample failed: {exc}", file=sys.stderr)
                    distance_cm = math.nan
                if math.isfinite(distance_cm) and min_cm <= distance_cm <= max_cm:
                    readings.append(distance_cm)
                time.sleep(0.1)
        finally:
            sensor.close()

        if not readings:
            return None
        return round(float(statistics.median(readings)), 2)

    def read_top_distances_cm(
        self,
        samples: int,
        inter_delay_s: float,
        min_cm: float,
        max_cm: float,
    ) -> Tuple[Optional[float], Optional[float]]:
        """Return median top-to-water distances for Box A and Box B."""
        if self.simulate:
            self._sim_step += 1
            phase = (self._sim_step // 5) % 4
            return (
                (16.2, 14.5),
                (17.8, 15.0),
                (16.4, 16.5),
                (12.0, 11.5),
            )[phase]

        distance_a = self._read_single_sensor_cm(
            PIN_ECHO_A, PIN_TRIG_A, samples, min_cm, max_cm
        )
        time.sleep(max(0.061, inter_delay_s))
        distance_b = self._read_single_sensor_cm(
            PIN_ECHO_B, PIN_TRIG_B, samples, min_cm, max_cm
        )
        return distance_a, distance_b

    def set_outputs(self, green_on: bool, red_on: bool, buzzer_on: bool) -> None:
        if self.simulate:
            return
        if green_on:
            self.green_led.on()
        else:
            self.green_led.off()
        if red_on:
            self.red_led.on()
        else:
            self.red_led.off()
        self.buzzer.value = 0.5 if buzzer_on else 0.0

    def cleanup(self) -> None:
        for device in (self.green_led, self.red_led, self.buzzer, self.sensor_a, self.sensor_b):
            if device is not None:
                try:
                    device.close()
                except Exception as exc:
                    print(f"[WARN] GPIO cleanup failed: {exc}", file=sys.stderr)


def distance_to_water_level_cm(
    top_distance_cm: Optional[float],
    sensor_height_from_bed_cm: float,
) -> Optional[float]:
    """Convert top-mounted sensor distance to water depth above the tub bed."""
    if top_distance_cm is None or not math.isfinite(top_distance_cm):
        return None
    return max(0.0, round(sensor_height_from_bed_cm - top_distance_cm, 2))


def evaluate_bench_thresholds(
    level_a_cm: Optional[float],
    level_b_cm: Optional[float],
    cfg: Dict[str, Any],
) -> Dict[str, Any]:
    """Evaluate the Box A and Box B alert bands and shared physical outputs."""
    a_red = level_a_cm is not None and level_a_cm < cfg["box_a_red_below_cm"]
    a_green = (
        level_a_cm is not None
        and cfg["box_a_green_min_cm"] < level_a_cm <= cfg["box_a_green_max_cm"]
    )
    b_red = level_b_cm is not None and level_b_cm < cfg["box_b_red_below_cm"]
    b_green = (
        level_b_cm is not None
        and cfg["box_b_green_min_cm"] < level_b_cm <= cfg["box_b_green_max_cm"]
        and not b_red
    )

    a_status = (
        "FAULT"
        if level_a_cm is None
        else f"RED_ALERT (<{cfg['box_a_red_below_cm']} cm)"
        if a_red
        else f"GREEN_ALERT ({cfg['box_a_green_min_cm']}-{cfg['box_a_green_max_cm']} cm)"
        if a_green
        else "NO_ALERT_BAND"
    )
    b_status = (
        "FAULT"
        if level_b_cm is None
        else f"RED_ALERT (<{cfg['box_b_red_below_cm']} cm)"
        if b_red
        else f"GREEN_ALERT ({cfg['box_b_green_min_cm']}-{cfg['box_b_green_max_cm']} cm)"
        if b_green
        else "NO_ALERT_BAND"
    )

    red_led_on = a_red or b_red
    green_led_on = not red_led_on and (a_green or b_green)
    buzzer_on = red_led_on

    if level_a_cm is None or level_b_cm is None:
        flow_note = "Junction comparison unavailable because a sensor reading is missing."
    elif level_b_cm > level_a_cm:
        delta = round(level_b_cm - level_a_cm, 2)
        flow_note = (
            f"Canal (Box B) is higher than Farm (Box A) by {delta} cm "
            "(potential backflow)."
        )
    elif level_a_cm > level_b_cm:
        delta = round(level_a_cm - level_b_cm, 2)
        flow_note = f"Farm (Box A) is higher than Canal (Box B) by {delta} cm."
    else:
        flow_note = f"Farm (Box A) and Canal (Box B) are equal at {level_a_cm} cm."

    detail = (
        f"Box A (Farm Side): {level_a_cm if level_a_cm is not None else 'FAULT'} cm "
        f"[{a_status}] | Box B (Canal): "
        f"{level_b_cm if level_b_cm is not None else 'FAULT'} cm [{b_status}] | {flow_note}"
    )
    return {
        "sensorFault": level_a_cm is None or level_b_cm is None,
        "greenLedOn": green_led_on,
        "redLedOn": red_led_on,
        "buzzerOn": buzzer_on,
        "boxAStatus": a_status,
        "boxBStatus": b_status,
        "junctionDetail": detail,
    }


def post_telemetry(url: str, payload: Dict[str, Any], timeout_s: float = 4.0) -> None:
    data = json.dumps(payload).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    api_key = os.environ.get("PI_TELEMETRY_API_KEY")
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    request = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=timeout_s) as response:
            print(f"[POST] HTTP {response.getcode()}")
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        print(f"[WARN] Failed to POST telemetry to {url}: {exc}", file=sys.stderr)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Jal-Nikaas Raspberry Pi 5 two-box bench telemetry bridge"
    )
    parser.add_argument("--url", default=DEFAULT_CONFIG["website_url"], help="POST /api/telemetry/bench URL")
    parser.add_argument("--node", default=DEFAULT_CONFIG["node_key"], help="Target node key, e.g. N1")
    parser.add_argument("--interval", type=float, default=DEFAULT_CONFIG["poll_interval_s"], help="Loop interval in seconds")
    parser.add_argument("--box-a-height", type=float, default=DEFAULT_CONFIG["sensor_a_height_from_bed_cm"], help="Box A sensor height above bed (cm)")
    parser.add_argument("--box-b-height", type=float, default=DEFAULT_CONFIG["sensor_b_height_from_bed_cm"], help="Box B sensor height above bed (cm)")
    parser.add_argument("--buzzer-freq", type=int, default=DEFAULT_CONFIG["buzzer_frequency_hz"], help="Buzzer frequency in Hz")
    parser.add_argument("--sim", action="store_true", help="Use test distances without accessing GPIO")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if not os.environ.get("PI_TELEMETRY_API_KEY"):
        raise SystemExit("Set PI_TELEMETRY_API_KEY in the process environment before starting.")
    cfg = dict(DEFAULT_CONFIG)
    cfg.update(
        {
            "node_key": args.node,
            "website_url": args.url,
            "poll_interval_s": max(0.5, args.interval),
            "sensor_a_height_from_bed_cm": args.box_a_height,
            "sensor_b_height_from_bed_cm": args.box_b_height,
            "buzzer_frequency_hz": args.buzzer_freq,
        }
    )

    hardware = HardwareController(simulate=args.sim, buzzer_freq_hz=cfg["buzzer_frequency_hz"])
    print(
        f"[Jal-Nikaas Pi5] Started | node={cfg['node_key']} | sim={args.sim} "
        f"| url={cfg['website_url']}"
    )

    try:
        while True:
            loop_start = time.monotonic()
            distance_a, distance_b = hardware.read_top_distances_cm(
                samples=cfg["samples_per_read"],
                inter_delay_s=cfg["inter_sensor_delay_s"],
                min_cm=cfg["min_distance_cm"],
                max_cm=cfg["max_distance_cm"],
            )
            level_a = distance_to_water_level_cm(
                distance_a, cfg["sensor_a_height_from_bed_cm"]
            )
            level_b = distance_to_water_level_cm(
                distance_b, cfg["sensor_b_height_from_bed_cm"]
            )
            outcome = evaluate_bench_thresholds(level_a, level_b, cfg)
            hardware.set_outputs(
                green_on=outcome["greenLedOn"],
                red_on=outcome["redLedOn"],
                buzzer_on=outcome["buzzerOn"],
            )

            payload = {
                "nodeKey": cfg["node_key"],
                "farmLevelCm": level_a,
                "downstreamLevelCm": level_b,
                "farmDistanceCm": distance_a,
                "downstreamDistanceCm": distance_b,
                "sensorFault": outcome["sensorFault"],
                "faultReason": outcome["junctionDetail"] if outcome["sensorFault"] else None,
                "greenLedOn": outcome["greenLedOn"],
                "redLedOn": outcome["redLedOn"],
                "buzzerOn": outcome["buzzerOn"],
                "boxAStatus": outcome["boxAStatus"],
                "boxBStatus": outcome["boxBStatus"],
                "junctionDetail": outcome["junctionDetail"],
                "simulated": args.sim,
                "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            }
            post_telemetry(cfg["website_url"], payload)
            print(
                f"[{'SIM' if args.sim else 'LIVE'}] {outcome['junctionDetail']} | "
                f"GREEN={int(outcome['greenLedOn'])} RED={int(outcome['redLedOn'])} "
                f"BUZZER={int(outcome['buzzerOn'])}"
            )

            time.sleep(max(0.05, cfg["poll_interval_s"] - (time.monotonic() - loop_start)))
    except KeyboardInterrupt:
        print("\n[Jal-Nikaas Pi5] Stopped by user.")
    finally:
        hardware.cleanup()


if __name__ == "__main__":
    main()
