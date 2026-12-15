#!/usr/bin/env python3
"""Run the original Jal-Nikaas monitor and publish its readings to the website."""

import importlib.util
import os
import sys
import threading
import time

from website_telemetry import WebsiteTelemetryPublisher


HERE = os.path.dirname(os.path.abspath(__file__))
BASE_SCRIPT = os.path.join(HERE, "jalnikaas_base.py")


def load_base_script():
    if not os.path.isfile(BASE_SCRIPT):
        raise FileNotFoundError(
            f"Missing {BASE_SCRIPT}. Rename your existing monitor script to "
            "'jalnikaas_base.py' and place it beside this file."
        )
    spec = importlib.util.spec_from_file_location("jalnikaas_base", BASE_SCRIPT)
    if spec is None or spec.loader is None:
        raise ImportError(f"Unable to load the original monitor from {BASE_SCRIPT}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def main():
    monitor_module = load_base_script()
    config = monitor_module.load_config()
    publisher = WebsiteTelemetryPublisher(config)
    original_sensor_loop = monitor_module.Monitor.sensor_loop

    def sensor_loop_with_website(self):
        def publish_latest_state():
            while self.running:
                with self.lock:
                    state = dict(self.state)
                if state.get("status") in ("NORMAL", "ALERT"):
                    publisher.publish(state)
                time.sleep(1)

        threading.Thread(target=publish_latest_state, daemon=True).start()
        original_sensor_loop(self)

    monitor_module.Monitor.sensor_loop = sensor_loop_with_website
    monitor_module.main()


if __name__ == "__main__":
    main()
