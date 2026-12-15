#!/usr/bin/env python3
"""
Jal-Nikaas: Raspberry Pi Live Bench Hardware Telemetry Bridge
=============================================================

Reads two HC-SR04 ultrasonic distance sensors mounted over the two-box bench rig:
  - Box A (Farm Side, 21 x 15 cm)
  - Box B (Canal, 21 x 15 cm)
connected by a tube with a clamp (sluice). Applies median filtering with >60 ms
inter-sensor spacing to eliminate acoustic cross-talk, converts measured air-gap
distance into water level using datum mount offsets, drives local status LEDs and
active buzzer, and POSTs JSON telemetry to: POST /api/telemetry/bench.

Jal-Nikaas Wiring Guide Simple Pinout (BCM / Physical Pin):
  - Sensor A / S1 (Farm Side, Box A):
      TRIG = GPIO 17 (Pin 11)
      ECHO = GPIO 27 (Pin 13) via 1 kOhm / 2.0 kOhm voltage divider
  - Sensor B / S2 (Canal, Box B):
      TRIG = GPIO 22 (Pin 15)
      ECHO = GPIO 23 (Pin 16) via 1 kOhm / 2.0 kOhm voltage divider
  - Green Status LED (Normal):    GPIO 24 (Pin 18) via 330 Ohm resistor
  - Red Status LED (Alert/Fault): GPIO 25 (Pin 22) via 330 Ohm resistor
  - Active Buzzer (Alarm):        GPIO 18 (Pin 12, <= 14 mA at 3.3 V direct, no transistor)
  - Optional Float Switch:        Disabled by default (enable with --float-gpio <BCM>)

Note: This simple bench rig has two ultrasonic sensors, two LEDs, and an active
buzzer (no physical radar flow velocity sensor and no float switch in the base rig).

Off-Pi Fallback:
  When RPi.GPIO / gpiozero are not available (or when --dry-run is passed),
  this script automatically falls back to a deterministic mock sensor driver
  so you can verify end-to-end server & dashboard integration on any machine.

Examples:
  # On Raspberry Pi targeting node N1:
  python3 scripts/pi_bench_bridge.py --url http://localhost:3000/api/telemetry/bench --node N1

  # Off-Pi dry-run cycling through normal -> rising -> backflow -> critical -> fault:
  python3 scripts/pi_bench_bridge.py --dry-run --dry-run-scenario cycle --interval 1.5
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import statistics
import sys
import time
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

# ---------------- HARDWARE PIN & ACOUSTIC CONSTANTS (BCM) ----------------

S1_TRIG_PIN = 17  # Farm-side ultrasonic trigger
S1_ECHO_PIN = 27  # Farm-side ultrasonic echo

S2_TRIG_PIN = 22  # Downstream canal ultrasonic trigger
S2_ECHO_PIN = 23  # Downstream canal ultrasonic echo

GREEN_LED_PIN = 24  # Safe / Normal indicator LED
RED_LED_PIN = 25    # Warning / Danger / Fault indicator LED
BUZZER_PIN = 18     # Audible warning beacon buzzer

# Acoustic cross-talk prevention: strictly > 60 ms between ultrasonic pings
INTER_PING_DELAY_S = 0.075  # 75 ms spacing (> 60 ms requirement)
PULSE_TIMEOUT_S = 0.035     # ~6m max round-trip echo timeout
SPEED_OF_SOUND_CM_S = 34300.0
MIN_VALID_DIST_CM = 2.0
MAX_VALID_DIST_CM = 450.0


class BenchHardwareDriver:
    """Abstraction over RPi.GPIO / gpiozero with automatic off-Pi dry-run fallback."""

    def __init__(
        self,
        dry_run: bool = False,
        float_gpio: Optional[int] = None,
        dry_scenario: str = "cycle",
    ) -> None:
        self.dry_run = dry_run
        self.float_gpio = float_gpio
        self.dry_scenario = dry_scenario
        self.backend = "mock"
        self.gpio = None
        self._gz_devices: Dict[str, Any] = {}
        self._cycle_step = 0

        if not self.dry_run:
            if self._init_rpi_gpio():
                self.backend = "RPi.GPIO"
            elif self._init_gpiozero():
                self.backend = "gpiozero"
            else:
                print(
                    "[pi_bench_bridge] RPi.GPIO/gpiozero not available; falling back to dry-run mock mode.",
                    file=sys.stderr,
                )
                self.dry_run = True
                self.backend = "mock"

    def _init_rpi_gpio(self) -> bool:
        try:
            import RPi.GPIO as GPIO  # type: ignore

            GPIO.setmode(GPIO.BCM)
            GPIO.setwarnings(False)

            for trig in (S1_TRIG_PIN, S2_TRIG_PIN):
                GPIO.setup(trig, GPIO.OUT, initial=GPIO.LOW)
            for echo in (S1_ECHO_PIN, S2_ECHO_PIN):
                GPIO.setup(echo, GPIO.IN)

            for out_pin in (GREEN_LED_PIN, RED_LED_PIN, BUZZER_PIN):
                GPIO.setup(out_pin, GPIO.OUT, initial=GPIO.LOW)

            if self.float_gpio is not None:
                GPIO.setup(self.float_gpio, GPIO.IN, pull_up_down=GPIO.PUD_UP)

            self.gpio = GPIO
            # Allow ultrasonic transducers to settle
            time.sleep(0.05)
            return True
        except Exception:
            return False

    def _init_gpiozero(self) -> bool:
        try:
            from gpiozero import Button, Buzzer, DistanceSensor, LED  # type: ignore

            self._gz_devices["s1"] = DistanceSensor(
                echo=S1_ECHO_PIN, trigger=S1_TRIG_PIN, max_distance=4.5
            )
            self._gz_devices["s2"] = DistanceSensor(
                echo=S2_ECHO_PIN, trigger=S2_TRIG_PIN, max_distance=4.5
            )
            self._gz_devices["green"] = LED(GREEN_LED_PIN)
            self._gz_devices["red"] = LED(RED_LED_PIN)
            self._gz_devices["buzzer"] = Buzzer(BUZZER_PIN)
            if self.float_gpio is not None:
                self._gz_devices["float"] = Button(self.float_gpio, pull_up=True)
            return True
        except Exception:
            return False

    def measure_single_distance_cm(self, trig_pin: int, echo_pin: int, sensor_id: str) -> Optional[float]:
        """Measures a single raw ultrasonic distance in cm, returning None on timeout."""
        if self.backend == "mock":
            return self._mock_distance_cm(sensor_id)

        if self.backend == "gpiozero":
            sensor = self._gz_devices[sensor_id]
            dist_cm = round(float(sensor.distance) * 100.0, 2)
            if dist_cm < MIN_VALID_DIST_CM or dist_cm > MAX_VALID_DIST_CM:
                return None
            return dist_cm

        # RPi.GPIO raw trigger/echo timing
        GPIO = self.gpio
        assert GPIO is not None

        GPIO.output(trig_pin, GPIO.LOW)
        time.sleep(0.000002)
        GPIO.output(trig_pin, GPIO.HIGH)
        time.sleep(0.000010)  # 10 microsecond trigger pulse
        GPIO.output(trig_pin, GPIO.LOW)

        wait_start = time.monotonic()
        while GPIO.input(echo_pin) == 0:
            if time.monotonic() - wait_start > PULSE_TIMEOUT_S:
                return None

        pulse_start = time.monotonic()
        while GPIO.input(echo_pin) == 1:
            if time.monotonic() - pulse_start > PULSE_TIMEOUT_S:
                return None
        pulse_end = time.monotonic()

        duration = pulse_end - pulse_start
        distance_cm = (duration * SPEED_OF_SOUND_CM_S) / 2.0
        if distance_cm < MIN_VALID_DIST_CM or distance_cm > MAX_VALID_DIST_CM:
            return None
        return round(distance_cm, 2)

    def read_median_distance_cm(
        self,
        trig_pin: int,
        echo_pin: int,
        sensor_id: str,
        samples: int = 5,
    ) -> Optional[float]:
        """Collects N samples separated by >60 ms and returns the median valid distance."""
        valid: List[float] = []
        for idx in range(samples):
            reading = self.measure_single_distance_cm(trig_pin, echo_pin, sensor_id)
            if reading is not None:
                valid.append(reading)
            if idx < samples - 1:
                time.sleep(INTER_PING_DELAY_S)

        if not valid:
            return None
        return round(float(statistics.median(valid)), 2)

    def read_float_switch(self) -> bool:
        """Returns True if optional high-water float switch is tripped."""
        if self.backend == "mock":
            return self._mock_float_tripped()
        if self.float_gpio is None:
            return False
        if self.backend == "gpiozero":
            return bool(self._gz_devices["float"].is_pressed)
        if self.gpio is not None:
            # Active-low contact closure with internal pull-up
            return self.gpio.input(self.float_gpio) == self.gpio.LOW
        return False

    def set_outputs(self, green_on: bool, red_on: bool, buzzer_on: bool) -> None:
        """Drives status LEDs (GPIO24 green, GPIO25 red) and buzzer (GPIO18)."""
        if self.backend == "mock":
            return
        if self.backend == "gpiozero":
            self._gz_devices["green"].on() if green_on else self._gz_devices["green"].off()
            self._gz_devices["red"].on() if red_on else self._gz_devices["red"].off()
            self._gz_devices["buzzer"].on() if buzzer_on else self._gz_devices["buzzer"].off()
            return
        if self.gpio is not None:
            GPIO = self.gpio
            GPIO.output(GREEN_LED_PIN, GPIO.HIGH if green_on else GPIO.LOW)
            GPIO.output(RED_LED_PIN, GPIO.HIGH if red_on else GPIO.LOW)
            GPIO.output(BUZZER_PIN, GPIO.HIGH if buzzer_on else GPIO.LOW)

    def cleanup(self) -> None:
        """Resets output pins safely on exit."""
        try:
            self.set_outputs(False, False, False)
            if self.backend == "RPi.GPIO" and self.gpio is not None:
                self.gpio.cleanup()
            elif self.backend == "gpiozero":
                for dev in self._gz_devices.values():
                    dev.close()
        except Exception:
            pass

    # ---------------- MOCK / DRY-RUN SIMULATED SENSOR PROFILES ----------------

    def _current_mock_mode(self) -> str:
        if self.dry_scenario != "cycle":
            return self.dry_scenario
        phases = ["normal", "normal", "rising", "rising", "backflow", "backflow", "critical", "fault"]
        return phases[(self._cycle_step // 2) % len(phases)]

    def _mock_distance_cm(self, sensor_id: str) -> Optional[float]:
        # Assumes default 160 cm datum mount height: water_level = 160 - distance
        mode = self._current_mock_mode()
        jitter = ((self._cycle_step % 3) - 1) * 0.3

        if mode == "fault":
            return None if sensor_id == "s1" else 142.0
        if mode == "critical":
            # Farm water ~84 cm (dist 76 cm), downstream ~64 cm (dist 96 cm)
            return round((76.0 if sensor_id == "s1" else 96.0) + jitter, 2)
        if mode == "backflow":
            # Downstream canal higher than farm: farm ~58 cm (dist 102 cm), canal ~72 cm (dist 88 cm)
            return round((102.0 if sensor_id == "s1" else 88.0) + jitter, 2)
        if mode == "rising":
            # Farm ~56 cm (dist 104 cm), downstream ~40 cm (dist 120 cm)
            return round((104.0 if sensor_id == "s1" else 120.0) + jitter, 2)
        # Normal: Farm ~30 cm (dist 130 cm), downstream ~16 cm (dist 144 cm)
        return round((130.0 if sensor_id == "s1" else 144.0) + jitter, 2)

    def _mock_float_tripped(self) -> bool:
        # Simple two-box bench rig does not include a mechanical float switch by default
        return self.float_gpio is not None and self._current_mock_mode() == "critical"

    def advance_mock_cycle(self) -> None:
        self._cycle_step += 1


def distance_to_water_level_cm(distance_cm: Optional[float], mount_height_cm: float) -> Optional[float]:
    """Converts sensor-to-water air gap distance into water depth above channel bed."""
    if distance_cm is None:
        return None
    return round(mount_height_cm - distance_cm, 1)


def post_bench_payload(url: str, payload: Dict[str, Any], timeout_s: float = 4.0) -> Optional[Dict[str, Any]]:
    """POSTs JSON telemetry payload to /api/telemetry/bench and returns decoded JSON."""
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw)
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"[pi_bench_bridge] POST failed ({url}): {exc}", file=sys.stderr)
        return None


def resolve_led_buzzer_state(
    server_response: Optional[Dict[str, Any]],
    farm_level_cm: Optional[float],
    downstream_level_cm: Optional[float],
    float_tripped: bool,
) -> Tuple[bool, bool, bool]:
    """Determines (green_led, red_led, buzzer) from server riskPreview with local fail-safe fallback."""
    if server_response and isinstance(server_response.get("riskPreview"), dict):
        preview = server_response["riskPreview"]
        if (
            isinstance(preview.get("greenLedOn"), bool)
            and isinstance(preview.get("redLedOn"), bool)
            and isinstance(preview.get("buzzerOn"), bool)
        ):
            return preview["greenLedOn"], preview["redLedOn"], preview["buzzerOn"]
        risk = preview.get("riskLevel", "NORMAL")
        beacon = bool(preview.get("beaconActive", False))
        if risk == "NORMAL":
            return True, False, False
        if risk in ("WARNING", "ELEVATED", "SENSOR_FAULT"):
            return False, True, beacon
        return False, True, True

    # Offline / unreachable server fallback
    if farm_level_cm is None or downstream_level_cm is None or farm_level_cm < 0 or farm_level_cm > 450:
        return False, True, False
    if float_tripped or farm_level_cm >= 75 or farm_level_cm <= downstream_level_cm:
        return False, True, True
    if farm_level_cm >= 50:
        return False, True, False
    return True, False, False


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Jal-Nikaas Raspberry Pi Dual-Ultrasonic Bench Telemetry Bridge"
    )
    parser.add_argument(
        "--url",
        default=os.environ.get("JAL_NIKAAS_BENCH_URL", "http://localhost:3000/api/telemetry/bench"),
        help="Target /api/telemetry/bench endpoint URL",
    )
    parser.add_argument(
        "--node",
        default=os.environ.get("JAL_NIKAAS_NODE_KEY", "N1"),
        help="Target nodeKey (e.g. N1..N12)",
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=1.5,
        help="Polling/publish interval in seconds (default: 1.5)",
    )
    parser.add_argument(
        "--samples",
        type=int,
        default=5,
        help="Samples per ultrasonic median filter window (default: 5)",
    )
    parser.add_argument(
        "--s1-mount-cm",
        type=float,
        default=160.0,
        help="Mount height above datum bed for S1 farm sensor in cm (default: 160.0)",
    )
    parser.add_argument(
        "--s2-mount-cm",
        type=float,
        default=160.0,
        help="Mount height above datum bed for S2 downstream sensor in cm (default: 160.0)",
    )
    parser.add_argument(
        "--channel-depth-cm",
        type=float,
        default=160.0,
        help="Total channel depth in cm for freeboard calculation (default: 160.0)",
    )
    parser.add_argument(
        "--float-gpio",
        type=int,
        default=None,
        help="Optional BCM GPIO pin for mechanical high-water float switch",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Run off-Pi using simulated bench sensor readings",
    )
    parser.add_argument(
        "--dry-run-scenario",
        choices=["normal", "rising", "backflow", "critical", "fault", "cycle"],
        default="cycle",
        help="Simulated profile when running in --dry-run mode (default: cycle)",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Publish a single reading and exit",
    )

    args = parser.parse_args()
    driver = BenchHardwareDriver(
        dry_run=args.dry_run,
        float_gpio=args.float_gpio,
        dry_scenario=args.dry_run_scenario,
    )

    print(
        f"[pi_bench_bridge] Started | backend={driver.backend} | node={args.node} | url={args.url}"
    )

    try:
        while True:
            cycle_start = time.monotonic()

            # 1. Read S1 (Farm-side) with median filtering
            s1_dist = driver.read_median_distance_cm(
                S1_TRIG_PIN, S1_ECHO_PIN, "s1", samples=args.samples
            )

            # 2. Enforce >60 ms acoustic guard band before triggering S2
            time.sleep(INTER_PING_DELAY_S)

            # 3. Read S2 (Downstream canal) with median filtering
            s2_dist = driver.read_median_distance_cm(
                S2_TRIG_PIN, S2_ECHO_PIN, "s2", samples=args.samples
            )

            # 4. Convert air-gap distances to water levels using datum offsets
            farm_level_cm = distance_to_water_level_cm(s1_dist, args.s1_mount_cm)
            downstream_level_cm = distance_to_water_level_cm(s2_dist, args.s2_mount_cm)
            float_tripped = driver.read_float_switch()

            sensor_fault = farm_level_cm is None or downstream_level_cm is None
            fault_reasons: List[str] = []
            if farm_level_cm is None:
                fault_reasons.append("S1 (GPIO17/27) echo timeout or out-of-range")
            if downstream_level_cm is None:
                fault_reasons.append("S2 (GPIO22/23) echo timeout or out-of-range")

            # Determine physical LED & active buzzer state from measured ultrasonic levels first,
            # then confirm/apply with server response if available.
            green_on, red_on, buzzer_on = resolve_led_buzzer_state(
                None, farm_level_cm, downstream_level_cm, float_tripped
            )

            payload: Dict[str, Any] = {
                "nodeKey": args.node,
                "farmLevelCm": farm_level_cm,
                "downstreamLevelCm": downstream_level_cm,
                "farmDistanceCm": s1_dist,
                "downstreamDistanceCm": s2_dist,
                "floatTripped": float_tripped,
                "sensorFault": sensor_fault,
                "greenLedOn": green_on,
                "redLedOn": red_on,
                "buzzerOn": buzzer_on,
                "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            }
            if farm_level_cm is not None:
                payload["freeboardCm"] = round(max(0.0, args.channel_depth_cm - farm_level_cm), 1)
            if fault_reasons:
                payload["faultReason"] = "; ".join(fault_reasons)

            # 5. POST telemetry to Jal-Nikaas backend
            response = post_bench_payload(args.url, payload)

            # 6. Drive GPIO24 (Green LED), GPIO25 (Red LED), GPIO18 (Buzzer)
            green_on, red_on, buzzer_on = resolve_led_buzzer_state(
                response, farm_level_cm, downstream_level_cm, float_tripped
            )
            driver.set_outputs(green_on, red_on, buzzer_on)

            risk_label = (
                response.get("riskPreview", {}).get("riskLevel", "OFFLINE")
                if response
                else "OFFLINE"
            )
            print(
                f"[{payload['timestamp']}] node={args.node} farm={farm_level_cm}cm "
                f"down={downstream_level_cm}cm float={float_tripped} risk={risk_label} "
                f"LED(G={int(green_on)},R={int(red_on)}) BUZ={int(buzzer_on)}"
            )

            if args.once:
                break

            driver.advance_mock_cycle()
            elapsed = time.monotonic() - cycle_start
            sleep_for = max(0.2, args.interval - elapsed)
            time.sleep(sleep_for)

    except KeyboardInterrupt:
        print("\n[pi_bench_bridge] Stopping cleanly...")
    finally:
        driver.cleanup()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
