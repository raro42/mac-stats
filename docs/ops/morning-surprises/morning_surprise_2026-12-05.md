# Morning surprise — 2026-12-05

Overnight Track B (mac-stats product ratchet, window 2026-12-04 20:00 → 2026-12-05 06:00) keeps Discord / Instant unwedged by closing forever RUN_CMD leftovers that slip past earlier hang-guards.

## Shipped (keep)

- **v0.1.3304** — reject `python -m moviepy` / `imageio` / `imageio_ffmpeg` / `av` / `skvideo` / `vidgear` / `decord` / `ffmpeg` / `pyffmpeg` (video / media demux-encode forever leftovers that slipped past already-blocked camera/webcam cv2/…; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3303** — reject `python -m cv2` / `opencv` / `picamera` / `picamera2` / `pygrabber` / `v4l2capture` / `simplecv` (camera / webcam capture forever leftovers that slipped past already-blocked screen-capture mss/… and voice/mic speech_recognition/…; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3302** — reject `python -m mss` / `dxcam` / `bettercam` / `pyscreenshot` / `desktopmagic` / `python_mss` (screen-capture / framebuffer-grab forever leftovers that slipped past already-blocked browser-automation selenium/… and desktop automation pyautogui/…; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3301** — reject `python -m selenium` / `playwright` / `splinter` / `pyppeteer` / `seleniumwire` / `helium` (browser-automation forever leftovers that slipped past already-blocked packet-capture / sniff and npx Playwright/Puppeteer; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3300** — reject `python -m scapy` / `pyshark` / `pcapy` / `pcapyplus` / `pypcap` / `netfilterqueue` / `nflog` (packet-capture / sniff forever leftovers that slipped past already-blocked USB / HID device-I/O listeners; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3299** — reject `python -m pyusb` / `usb` / `usb1` / `libusb1` / `hid` / `hidapi` / `easyhid` / `cython_hidapi` (USB / HID forever device-I/O leftovers that slipped past already-blocked BLE / mDNS device-discovery scanners; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3298** — reject `python -m bleak` / `bluepy` / `pybluez` / `bleson` / `adafruit_ble` / `zeroconf` / `netdisco` / `pybonjour` (BLE / mDNS device-discovery forever-scanner leftovers that slipped past already-blocked voice/mic listeners; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).

## Tried / context

- Digester open empty (create-tool/time/prior Slowest filtered as shipped noise).
- Design-review grace (Screen Recording TCC / Display Shield; Agent Ops ~2.98d).
- Layout-daily Neon + Futuristic marked 2026-12-04 (Architect remaps already present — spot-check next layout day).
- Install/kickstart v0.1.3304; Discord Bot connected after restart.

## Next

- Mac feature-* window-only recapture when Screen Recording TCC allows.
- Forever leftovers only if a clear new hang class appears — SoftDisabled/host-env/hang-guards through camera-webcam-capture + video-media-demux closed; not Quiet/Empty/streamlit/npx-serve/vitest/npm-test-watch/tkinter/npm-docs/webbrowser/celery/flower/ray/vllm/chromadb/debugpy/mkdocs/httpbin/proxy/protocol-server/rpc/broker/nats/websockets/zmq/pgcli/duckdb/textual/pywebview/rumps/pynput/pyautogui/speech_recognition/bleak/pyusb/scapy/selenium/mss/cv2/moviepy clones.
