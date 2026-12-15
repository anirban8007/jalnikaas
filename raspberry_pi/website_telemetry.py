"""Send the Pi monitor's latest sensor state to the Jal-Nikaas website API."""

import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request


class WebsiteTelemetryPublisher:
    def __init__(self, config):
        self.url = config.get("website_url", "").rstrip("/")
        self.api_key = os.environ.get("PI_TELEMETRY_API_KEY", "")
        self.node_code = config.get("node_code", "JN-001")
        self.interval = max(1, int(config.get("website_upload_interval_s", 5)))
        self._lock = threading.Lock()
        self._state = None
        self._thread = None

        if self.url and not self.api_key:
            raise ValueError("Set PI_TELEMETRY_API_KEY in the process environment.")

        if self.url:
            parsed = urllib.parse.urlparse(self.url)
            if parsed.scheme != "https" and parsed.hostname not in (
                "localhost",
                "127.0.0.1",
                "::1",
            ):
                raise ValueError("website_url must use HTTPS when connecting over a network")
            self._thread = threading.Thread(target=self._run, daemon=True)
            self._thread.start()

    def publish(self, state):
        if self._thread is None:
            return
        with self._lock:
            self._state = dict(state)

    def _run(self):
        while True:
            time.sleep(self.interval)
            with self._lock:
                state = dict(self._state) if self._state is not None else None
            if state is None:
                continue

            payload = {
                "nodeCode": self.node_code,
                "farm_cm": state.get("farm_cm"),
                "canal_cm": state.get("canal_cm"),
                "status": state.get("status", "NORMAL"),
                "alerts": state.get("alerts", []),
                "rate_farm": state.get("rate_farm", 0.0),
                "rate_canal": state.get("rate_canal", 0.0),
            }
            request = urllib.request.Request(
                f"{self.url}/api/telemetry",
                data=json.dumps(payload).encode("utf-8"),
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                method="POST",
            )
            try:
                with urllib.request.urlopen(request, timeout=8) as response:
                    if response.status != 202:
                        print(f"Website telemetry rejected: HTTP {response.status}")
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                print(f"Website telemetry failed: {exc}")
