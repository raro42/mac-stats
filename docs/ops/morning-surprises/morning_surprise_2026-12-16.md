# Morning surprise — 2026-12-16

Overnight Track B (mac-stats product ratchet, window 2026-12-15 20:00 → 2026-12-16 06:00) shipped design-review Agent Ops + AI Chat + Process Details + CPU metrics + Disk Cleanup + Monitors polish, layout-daily Data Poster composer CRT + Monitors add URL CRT, media-download / live-stream hang-guards, torrent / P2P swarm hang-guards, Usenet / NZB download hang-guards, chat / IM protocol hang-guards, email sync / IMAP hang-guards, then calendar / contacts CalDAV/CardDAV hang-guards, then cloud file sync / WebDAV hang-guards, then backup / archive sync hang-guards, then peer continuous file mirror hang-guards, then FUSE / remote network mount hang-guards, then remote desktop / VNC / RDP session hang-guards, then VPN / network tunnel hang-guards, then Tor / onion routing hang-guards, then I2P / Freenet / IPFS / Hypercore overlay hang-guards, then blockchain / crypto P2P node hang-guards, then crypto mining / hashrate worker hang-guards, then volunteer / distributed scientific compute hang-guards, then HPC / batch cluster scheduler hang-guards, then scientific workflow / pipeline engine hang-guards.

## Shipped (keep)

- **v0.1.3332** — RUN_CMD rejects `python -m snakemake` / `nextflow` / `cromwell` / `flyte` / `flytekit` / `kedro` / `cwltool` / `toil` / `pegasus` / `bpipe` (scientific workflow / pipeline engine forever leftovers after HPC / batch cluster scheduler hang-guards).
- **v0.1.3331** — RUN_CMD rejects `python -m htcondor` / `condor` / `pyslurm` / `slurm` / `pbs` / `torque` / `pbspro` / `sge` / `gridscheduler` / `drmaa` / `lsf` / `openlava` (HPC / batch cluster scheduler forever leftovers after volunteer / distributed scientific compute hang-guards).
- **v0.1.3330** — RUN_CMD rejects `python -m boinc` / `pyboinc` / `boinc_client` / `boinccmd` / `foldingathome` / `fahclient` / `fah` / `worldcommunitygrid` / `gridrepublic` / `charityengine` (volunteer / distributed scientific compute forever leftovers after crypto mining / hashrate worker hang-guards).
- **v0.1.3329** — RUN_CMD rejects `python -m xmrig` / `ethminer` / `minerd` / `cpuminer` / `cgminer` / `bfgminer` / `nbminer` / `nicehash` / `mining` / `pyminers` (crypto mining / hashrate worker forever leftovers after blockchain / crypto P2P node hang-guards).
- **v0.1.3328** — RUN_CMD rejects `python -m bitcoin` / `bitcoinrpc` / `bitcoinlib` / `bitcoind` / `ethereum` / `web3` / `geth` / `ganache` / `ganache_cli` / `brownie` / `solana` / `substrate` (blockchain / crypto P2P node forever leftovers after I2P / Freenet / IPFS / Hypercore overlay hang-guards).
- **v0.1.3327** — RUN_CMD rejects `python -m i2p` / `i2plib` / `pyi2p` / `freenet` / `ipfs` / `ipfshttpclient` / `ipfsapi` / `aioipfs` / `kubo` / `hypercore` / `hyperdrive` / `dat` (I2P / Freenet / IPFS / Hypercore overlay forever leftovers after Tor / onion routing hang-guards).
- **v0.1.3326** — RUN_CMD rejects `python -m tor` / `stem` / `txtorcon` / `nyx` / `onionbalance` / `torsocks` / `torpy` / `pytor` (Tor / onion routing forever leftovers after VPN / network tunnel hang-guards).
- **v0.1.3325** — RUN_CMD rejects `python -m openvpn` / `openvpn3` / `openconnect` / `sshuttle` / `softether` / `softether_vpn` / `pritunl` / `outline_vpn` (VPN / network tunnel forever leftovers after remote desktop / VNC / RDP hang-guards).
- **v0.1.3324** — RUN_CMD rejects `python -m rdpy` / `pyrdp` / `vncdotool` / `pyvnc` / `pyvnc2swf` / `novnc` / `xpra` (remote desktop / VNC / RDP session forever leftovers after FUSE / remote network mount hang-guards).
- **v0.1.3323** — RUN_CMD rejects `python -m fusepy` / `pyfuse3` / `llfuse` / `fuse` / `s3fs` / `gcsfs` / `sshfs` (FUSE / remote network mount forever leftovers after peer continuous file mirror hang-guards).
- **v0.1.3322** — RUN_CMD rejects `python -m syncthing` / `pysyncthing` / `dirsync` / `gitannex` / `git_annex` / `foldersync` (peer continuous file mirror / bidirectional sync forever leftovers after backup / archive hang-guards).
- **v0.1.3321** — RUN_CMD rejects `python -m duplicity` / `borgbackup` / `borg` / `rdiff_backup` / `bup` / `attic` (backup / archive sync forever leftovers after cloud file sync / WebDAV hang-guards).
- **v0.1.3320** — RUN_CMD rejects `python -m wsgidav` / `webdav3` / `webdavclient3` / `pywebdav` / `pywebdav3` / `nextcloud` / `nextcloud_client` / `owncloud` / `owncloud_client` / `dropbox` / `seafile` (cloud file sync / WebDAV forever leftovers after calendar / contacts CalDAV hang-guards).
- **v0.1.3319** — RUN_CMD rejects `python -m vdirsyncer` / `caldav` / `carddav` / `khal` / `todoman` / `radicale` (calendar / contacts CalDAV/CardDAV forever leftovers after email sync / IMAP hang-guards).
- **v0.1.3318** — RUN_CMD rejects `python -m offlineimap` / `getmail` / `mailpile` / `imapclient` / `imapfw` / `alot` (email sync / IMAP forever leftovers after chat/IM protocol hang-guards).
- **v0.1.3317** — Data Poster Monitors add-form URL input rests on CRT `#0b0b10` (drop 5% white lift; focus accent wash matches AI Chat composer). Layout-daily data-poster 2026-12-16 (Linux rack / no Mac window capture this tick).
- **v0.1.3316** — RUN_CMD rejects `python -m irc` / `pydle` / `sopel` / `limnoria` / `slixmpp` / `sleekxmpp` (chat / IM protocol forever leftovers after Usenet/NZB hang-guards).
- **v0.1.3315** — RUN_CMD rejects `python -m sabnzbd` / `nzbget` / `nzbhydra` / `nzbhydra2` / `pynewsreader` / `sabnzbdapi` (Usenet / NZB download forever leftovers after torrent/P2P swarm hang-guards).
- **v0.1.3314** — RUN_CMD rejects `python -m libtorrent` / `python_libtorrent` / `aria2p` / `transmission_rpc` / `transmissionrpc` / `qbittorrentapi` / `deluge` / `deluge_client` (torrent / P2P swarm forever leftovers after media-download hang-guards).
- **v0.1.3313** — RUN_CMD rejects `python -m yt_dlp` / `youtube_dl` / `pytube` / `you_get` / `streamlink` / `gallery_dl` (media download / live-stream capture forever leftovers after video demux-encode hang-guards).
- **v0.1.3312** — Data Poster AI Chat composer (`#chat-input`) rests on opaque CRT `#0b0b10` instead of early lifted `#12121a` (Neon solid-field parity; focus uses accent wash on the same shell). Layout-daily data-poster (Linux rack / no Mac window capture this tick).
- **v0.1.3311** — Monitors empty DOWN fail reason (list meta · detail Failure · summary · tooltip) and Settings rows without cached status show **None yet** (latency + last-check parity; URL / host stay Unknown as identity). Design-review `feature-monitors` polish-without-capture (Linux rack / no Mac window capture this tick).
- **v0.1.3310** — Disk Cleanup empty scope kind / last-run trigger and category labels show **None yet** (Live source + Process Details meta parity; scope label stays Unknown as identity; path copy skips the placeholder). Design-review `feature-disk-cleanup` polish-without-capture (Linux rack / no Mac window capture this tick).
- **v0.1.3309** — Details CPU / GPU Power keep last watts or show **None yet** when power cannot be read (drop cold `--:--` clock-like placeholder). Design-review `feature-cpu-metrics` polish-without-capture.
- **v0.1.3308** — Process Details empty Parent / User / Effective User show **None yet** (GPU + Agent Ops Live source parity; name stays Unknown as identity). Design-review `feature-processes` polish-without-capture.
- **v0.1.3307** — AI Chat message-list kb-hint names **Errors** with All · You · Assistant (chip-bar parity). Design-review `feature-ai-chat` polish-without-capture.
- **v0.1.3306** — Agent Ops Sessions files empty source hint / title show **None yet** (overview Recent + Sessions tab; Live source parity; copy chips skip the placeholder). Design-review `feature-agent-ops` polish-without-capture.

## Tried / context

- Digester open: empty (0 Slowest / 7d).
- Design review: grace after feature-monitors (Agent Ops / AI Chat / Processes / CPU metrics / Disk Cleanup / Monitors).
- Layout daily: data-poster marked 2026-12-16 (dark/neon/futuristic still DUE next layout day).
- Sibling: OpenClaw/Hermes missing git this host.
- Debug.log: no ERROR/WARN/panic clusters in window.
- Linux rack: no /Applications install/kickstart.

## Next

- Layout dark (or neon/futuristic) when day quota opens.
- Mac feature-* window-only recapture when Screen Recording TCC allows.
- Forever leftovers only if a clear new hang class appears. SoftDisabled/host-env/hang-guards through video-media-demux + media-download-livestream + torrent-p2p-swarm + usenet-nzb-download + chat-im-protocol + email-sync-imap + calendar-contacts-caldav + cloud-file-webdav + backup-archive-sync + peer-file-mirror + fuse-remote-mount + remote-desktop-vnc-rdp + vpn-network-tunnel + tor-onion-routing + i2p-ipfs-overlay + blockchain-crypto-p2p + crypto-mining-hashrate + volunteer-distributed-compute + hpc-batch-scheduler + Live/Sessions-files None yet + chat-kb-hint Errors + Process Details parent/user None yet + Details CPU/GPU Power None yet + Disk Cleanup kind/trigger None yet + Monitors fail-reason None yet + Data Poster chat-input CRT + Monitors add URL CRT closed. Not Quiet/Empty/streamlit/npx-serve/vitest/npm-test-watch/tkinter/npm-docs/webbrowser/celery/flower/ray/vllm/chromadb/debugpy/mkdocs/httpbin/proxy/protocol-server/rpc/broker/nats/websockets/zmq/pgcli/duckdb/textual/pywebview/rumps/pynput/pyautogui/speech_recognition/bleak/pyusb/scapy/selenium/mss/cv2/moviepy/yt_dlp/libtorrent/sabnzbd/irc/offlineimap/vdirsyncer/wsgidav/duplicity/syncthing/fusepy/rdpy/openvpn/tor/i2p/bitcoin/xmrig/boinc/htcondor clones.
