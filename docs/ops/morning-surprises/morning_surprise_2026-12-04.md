# Morning surprise — 2026-12-04

Overnight Track B (mac-stats product ratchet, window 2026-12-03 20:00 → 2026-12-04 06:00) keeps Discord / Instant unwedged by closing forever RUN_CMD leftovers that slip past earlier hang-guards.

## Shipped (keep)

- **v0.1.3294** — reject `python -m rumps` / `pystray` (menu-bar / status-item tray leftovers that slipped past already-blocked desktop webview / CEF (pywebview/…) and native widget GUIs (tkinter/PyQt); finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3293** — reject `python -m pywebview` / `webview` / `eel` / `cefpython3` / `flaskwebgui` (embedded desktop webview / CEF leftovers that slipped past already-blocked TUI frameworks (textual/…) and native widget GUIs (tkinter/PyQt); finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3292** — reject `python -m textual` / `urwid` / `asciimatics` / `npyscreen` / `jupyter_console` / `xonsh` (general TUI app framework / interactive console-frontend leftovers that slipped past already-blocked data-explorer TUIs (duckdb/harlequin/visidata) and python REPL; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3291** — Futuristic layout-daily: `.chat-kb-hint` opaque white-on-`#0b0b10` parity with empty/composer hints (shared Apple `#ffffff` mix left the expanded AI Chat message-list keyboard hint muddy on the Futuristic field — same gap Neon closed in v0.1.3283).
- **v0.1.3290** — reject `python -m duckdb` / `harlequin` / `visidata` (interactive data-explorer / embedded-SQL TUI leftovers that slipped past already-blocked remote DB client shells (pgcli/…) and python REPL; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3289** — reject `python -m pgcli` / `mycli` / `litecli` / `iredis` / `mssql_cli` / `sqlcl` / `serial.tools.miniterm` (interactive DB / TTY client-shell leftovers that slipped past already-blocked python REPL and ZeroMQ / nanomsg; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3288** — reject `python -m zmq` / `pyzmq` / `nng` / `pynng` / `nanomsg` (ZeroMQ / nanomsg brokerless messaging leftovers that slipped past already-blocked WebSocket / Socket.IO and NATS/Pulsar; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3287** — reject `python -m websockets` / `websocket` / `socketio` / `python_socketio` / `engineio` / `python_engineio` (WebSocket / Socket.IO forever-listener leftovers that slipped past already-blocked HTTP ASGI/WSGI and NATS/Pulsar alt-messaging; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3286** — reject `python -m nats` / `pulsar` / `memcached` / `pymemcache` / `etcd3` / `consul` / `kazoo` (alt-messaging / memcache / coordination leftovers that slipped past already-blocked Redis / Kafka / AMQP broker-consumers; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3285** — reject `python -m pika` / `kombu` / `aio_pika` / `aiokafka` / `kafka` / `redis` / `aredis` / `aioredis` (AMQP / Kafka / Redis broker-consumer leftovers that slipped past already-blocked Celery task workers and RPC / remote-object remoting; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3284** — reject `python -m rpyc` / `pyro4` / `pyro5` / `zerorpc` / `nameko` / `grpclib` / `aiogrpc` / `grpc_tools` / `thriftpy2` / `jsonrpclib` / `jsonrpclib_pelix` (RPC / remote-object forever-server leftovers that slipped past already-blocked non-HTTP protocol-servers and stdlib `xmlrpc.server`; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3283** — Neon layout-daily: `.chat-kb-hint` opaque white-on-`#08120c` parity with empty/composer hints (shared Apple `#ffffff` mix left the expanded AI Chat message-list keyboard hint muddy on the Neon field).
- **v0.1.3282** — reject `python -m aiosmtpd` / `pyftpdlib` / `amqtt` / `hbmqtt` / `gmqtt` / `dnslib` (non-HTTP protocol-server leftovers — SMTP / FTP / MQTT / DNS — that slipped past already-blocked HTTP/SOCKS proxies and stdlib `smtpd` / `socketserver`; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3273** — reject `python -m celery` / `rq` / `dramatiq` / `huey` / `arq` / `watchfiles` / `watchdog` (forever task-queue workers + file-watcher leftovers that slipped past already-blocked webbrowser / bpython / GUI-Tk / notebook; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3274** — reject `python -m flower` / `prefect` / `airflow` / `dagster` / `luigi` / `locust` / `mitmproxy` / `mitmdump` / `mitmweb` / `scrapy` / `honcho` / `foreman` (workflow-orchestrator / load-test / MITM-proxy / Procfile leftovers that slipped past already-blocked celery / watchfiles; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3275** — reject `python -m ray` / `dask` / `pyspark` / `ipyparallel` / `supervisor` / `supervisord` / `circus` (distributed-compute cluster + process-supervisor leftovers that slipped past already-blocked flower / honcho / foreman; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3276** — reject `python -m vllm` / `sglang` / `llama_cpp` / `bentoml` / `mlserver` / `mosec` / `torchserve` / `text_generation_server` / `lmdeploy` / `openllm` / `infinity` / `infinity_emb` / `tensorrt_llm` / `trtllm` (ML model-serving leftovers that slipped past already-blocked ray / dask / supervisor; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3277** — reject `python -m chromadb` / `chroma` / `qdrant` / `milvus` / `weaviate` / `txtai` / `lancedb` / `deeplake` (vector-DB / embedding-index leftovers that slipped past already-blocked vllm / sglang / bentoml; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3278** — reject `python -m debugpy` / `ptvsd` / `pydevd` / `remote_pdb` / `web_pdb` / `pudb` / `ipdb` / `wdb` / `rpdb` (remote/IDE debugger-attach + extra interactive-debugger leftovers that slipped past already-blocked chromadb / pdb / ipython / bpython; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3279** — reject `python -m mkdocs` / `sphinx_autobuild` / `livereload` / `pelican` / `lektor` / `nikola` / `grip` (docs / static-site live-reload leftovers that slipped past already-blocked debugpy / notebook / classic-web; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3281** — reject `python -m proxy` / `pproxy` / `shadowsocks` / `sslocal` / `ssserver` (local HTTP/SOCKS proxy leftovers that slipped past already-blocked pyngrok / sshtunnel reverse tunnels and mitmproxy; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).
- **v0.1.3280** — reject `python -m httpbin` / `moto` / `moto_server` / `localstack` / `localstack_core` / `minio` / `pyngrok` / `sshtunnel` / `pytest_httpserver` / `wiremock` (API-mock / cloud-emulator / reverse-tunnel leftovers that slipped past already-blocked mkdocs / mitmproxy / classic-web; finite `python3 -c` / `python3 -m json.tool` / short scripts stay allowed).

## Tried / context

- Digester open empty (create-tool/time/prior Slowest filtered as shipped noise).
- Design-review grace (Screen Recording TCC / Display Shield; surfaces ~2.24d).
- Layout-daily Neon + Futuristic marked 2026-12-04 (Architect remaps already present — spot-check next layout day). Dark was 2026-12-03.
- Install/kickstart v0.1.3294; Discord Bot connected after restart.

## Next

- Capture `theme-futuristic.png` / `theme-neon.png` when TCC allows.
- Mac feature-* window-only recapture when TCC allows.
- Forever leftovers only if a clear new hang class appears — SoftDisabled/host-env/hang-guards through desktop-webview + menu-bar-tray closed; not Quiet/Empty/streamlit/npx-serve/vitest/npm-test-watch/tkinter/npm-docs/webbrowser/celery/flower/ray/vllm/chromadb/debugpy/mkdocs/httpbin/proxy/protocol-server/rpc/broker/nats/websockets/zmq/pgcli/duckdb/textual/pywebview/rumps clones.
