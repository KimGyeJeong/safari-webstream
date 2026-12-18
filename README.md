# HomeCam

HomeCam runs an HTTPS server and WSS signaling service on port `3443`. Install dependencies and start it on the MacBook:

```sh
npm install
npm start
```

Provide the existing TLS certificate and private key at `server/certs/homecam-cert.pem` and `server/certs/homecam-key.pem`. Open the printed `https://<MacBook-LAN-IP>:3443` address on the iPhone and other devices, and make sure those devices trust the certificate. Camera access requires HTTPS.

- `/camera.html`: start the camera and optionally broadcast over WebRTC.
- `/viewer.html`: select a connected camera, watch over WebRTC, and independently record/upload that viewer's stream.
- `/recordings.html`: browse completed recordings and inspect interrupted recordings whose uploaded chunks were preserved.
- Recordings and their JSON metadata index are stored under `storage/recordings/`.
- Set `HOMECAM_MAX_RECORDING_BYTES` and `HOMECAM_MAX_CHUNK_BYTES` in the server process environment to adjust upload limits.
- WebRTC uses the ICE settings returned by `/api/rtc-config`. It defaults to a public STUN server. To relay media between devices on a Tailscale network, run a TURN server such as coturn on a tailnet-reachable machine and configure:

```sh
export HOMECAM_TURN_URLS='turn:{host}:3478?transport=udp,turn:{host}:3478?transport=tcp'
export HOMECAM_TURN_SECRET='<same-long-random-secret-configured-in-coturn>'
export HOMECAM_TURN_TTL_SECONDS=600
npm start
```

`{host}` is replaced with the host each device used to open HomeCam, so a camera at home on the LAN gets `turn:<LAN IP>` while a remote viewer on Tailscale gets `turn:<Tailscale IP>`. You can also write a fixed Tailscale IP or MagicDNS name instead. Configure coturn with `use-auth-secret`, the same `static-auth-secret`, and a matching realm. Allow the TURN listener (typically TCP/UDP 3478) and the configured UDP relay port range in the server firewall and Tailscale ACLs between both phones and the TURN host. The server issues time-limited HMAC-SHA1 credentials; the shared secret stays on the server. `HOMECAM_STUN_URLS` optionally overrides the comma-separated STUN URL list.

The TURN server must actually be running and reachable from both phones; setting these environment variables alone does not install or open coturn. If the Tailscale path does not pass TURN relay UDP, use a TURN endpoint reachable over an allowed transport/network. No router port forwarding is required when the TURN host and both phones can reach one another through Tailscale.

Example coturn settings (replace the addresses and secret; keep the secret private). Binding to both the LAN IP and the Tailscale IP lets a home camera without Tailscale and a remote viewer on Tailscale share one TURN server:

```ini
listening-port=3478
listening-ip=192.168.x.y
listening-ip=100.x.y.z
relay-ip=192.168.x.y
min-port=49160
max-port=49200
fingerprint
lt-cred-mech
use-auth-secret
static-auth-secret=<same-long-random-secret>
realm=homecam
```

Set `HOMECAM_TURN_URLS` to that host's actual Tailscale address. The coturn host must bind and advertise an address that both phones can route to over Tailscale; allow UDP `49160-49200` as well as port `3478` in the relevant host firewall and tailnet policy. Open HomeCam on the MacBook's Tailscale HTTPS name/address too, and ensure the HTTPS certificate is trusted and valid for that exact hostname.

For a TURN-only diagnostic (to confirm the selected ICE path is relayed), temporarily set `HOMECAM_ICE_TRANSPORT_POLICY=relay` and restart HomeCam. The default `all` policy allows both direct and relayed paths. Remove the diagnostic setting after confirming TURN works, or leave it enabled if all media must be relayed.

The initial release has no user authentication, so use it only on a trusted network. Safari may suspend camera capture when the Camera tab is backgrounded or the phone locks, and may interrupt Viewer-side recording when that tab is backgrounded. Uploaded chunks remain available as an incomplete recording. Browser-to-browser camera, audio, and recording playback need to be verified on the actual iPhone and viewer devices; the server/API signaling paths can be smoke-tested locally.
