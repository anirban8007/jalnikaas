# Raspberry Pi 5 telemetry setup

The website's Express server accepts authenticated Pi readings at `POST /api/telemetry`.
The website and Pi must both be online; use the public HTTPS base URL of the running
website (not the Pi's local dashboard URL). The server keeps the latest reading in
memory, so it becomes available again after the Pi's next upload if the website restarts.

## Raspberry Pi 5 two-box bench prototype

Use `jalnikaas_pi5_bench.py` for the bench rig with **Box A = Farm Side** and
**Box B = Canal**. It posts measured water depths, raw ultrasonic distances, the
per-box junction status, and physical LED/buzzer states to
`POST /api/telemetry/bench`. Set the same `PI_TELEMETRY_API_KEY` on the website
server and Pi process. The script does not send inferred flow, capacity, freeboard,
or rate-of-rise metrics.

The pinout follows `Jal-Nikaas Wiring Guide Simple_3.pdf`:

| Device | BCM / physical pin | Wiring |
|---|---|---|
| Sensor A (Box A) TRIG / ECHO | GPIO 17 / Pin 11; GPIO 27 / Pin 13 | Echo through 1 kΩ / 2.0 kΩ divider |
| Sensor B (Box B) TRIG / ECHO | GPIO 22 / Pin 15; GPIO 23 / Pin 16 | Echo through 1 kΩ / 2.0 kΩ divider |
| Green LED | GPIO 24 / Pin 18 | 330 Ω series resistor |
| Red LED | GPIO 25 / Pin 22 | 330 Ω series resistor |
| Active buzzer | GPIO 18 / Pin 12 | Direct connection, maximum 14 mA at 3.3 V; no transistor |

Install the Pi 5 GPIO support and configure the API key in the process environment:

```sh
sudo apt install python3-gpiozero python3-rpi-lgpio
export PI_TELEMETRY_API_KEY='your-private-server-key'
python3 jalnikaas_pi5_bench.py --url https://this-jalnikaas-lac.vercel.app/api/telemetry/bench --node N1
```

The default sensor-to-bed heights are 20 cm; measure and set the actual height of
each mounted sensor with `--box-a-height` and `--box-b-height`. Water depth is
calculated as sensor height minus measured top distance, with negative values clamped
to zero. Median filtering is applied to each sensor, and the script waits at least
61 ms between the Sensor A and Sensor B measurement windows.

Box B alerts red below 4.5 cm and green in `(3.0, 7.0]` cm unless red takes
priority. Box A alerts red below 3.0 cm and green in `(3.0, 4.5]` cm. The shared
red LED and buzzer activate for either red alert; the green LED activates only
when there is a green alert and no red alert. `--sim` exercises the program without
GPIO, but simulated packets are deliberately acknowledged and not stored or shown
as live readings by the website.

## Configure the website

Set `PI_TELEMETRY_API_KEY` in the website server's environment to a new, long random
secret. For Vercel deployments, also configure the Upstash Redis REST URL and token as
described in the root README. Do not put the key in frontend code, `config.json`, or a
committed environment file.

## Files to put on the Pi

Put all three Python files in the same folder:

1. `jalnikaas_base.py` — the current script, unchanged but renamed.
2. `jalnikaas.py` — rename `updated_jalnikaas.py` from this folder to this name.
3. `website_telemetry.py` — the upload helper from this folder.

The launcher loads the original monitor, preserving its sensors, local Flask dashboard,
alerts, and SQLite logging while sending readings to the website.

## Step-by-step Pi setup

1. Back up the current Pi script, then rename it from `jalnikaas.py` to
   `jalnikaas_base.py`.
2. Upload `updated_jalnikaas.py` and `website_telemetry.py` from this repository's
   `raspberry_pi` folder to the same folder on the Pi. Rename
   `updated_jalnikaas.py` to `jalnikaas.py`.
3. On Raspberry Pi OS, install `python3-rpi-lgpio` for the original script's
   `RPi.GPIO` import on Pi 5. Do not install legacy `RPi.GPIO` alongside it. Keep
   the original script's other dependencies, including Flask, installed.
4. Configure the website server with `PI_TELEMETRY_API_KEY` (a new long random secret).
   Set the same secret in the Pi process environment; keep it private.
5. Add or merge these entries into the existing `config.json` beside
   `jalnikaas_base.py`. Preserve your existing sensor calibration and alert settings:

```json
{
  "website_url": "https://your-deployed-site.example",
  "node_code": "JN-001",
  "website_upload_interval_s": 5
}
```

On the Pi, export `PI_TELEMETRY_API_KEY` before starting the monitor, or configure it
in a private service environment file. Do not commit the key.

The website URL must be the public HTTPS address of the website, not the Pi's local
dashboard address. The API accepts `JN-001` through `JN-012`; `JN-001` is the default
for this two-sensor unit.

6. Test without hardware using `python3 jalnikaas.py --sim`, then run normally with
   `python3 jalnikaas.py`.
7. In the website's **Officer → Live Monitoring** view, select the configured node.
   It should show **Pi connected**, live levels, alerts, and the last received time.
   Data older than 30 seconds is marked stale.

The Pi's local dashboard remains at `http://<pi-ip>:5000`. Network connections require
HTTPS; plain HTTP is allowed only for localhost testing.
