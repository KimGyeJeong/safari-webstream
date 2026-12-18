# HomeCam 한국어 사용 안내

> 다른 MacBook에 새로 설치하려면 [INSTALL_KR.md](INSTALL_KR.md)의 단계별 설명서를 따라 하세요.

HomeCam은 MacBook에서 HTTPS/WSS 서버를 실행하고, iPhone 카메라의 영상을 WebRTC로 시청 기기에 전송합니다. 외부 네트워크에서도 시청하려면 시그널링 서버뿐 아니라 WebRTC 미디어를 중계할 TURN 서버가 필요할 수 있습니다.

## 1. Tailscale 주소와 TURN 비밀 키 준비

MacBook에 Tailscale을 설치하고 로그인한 다음, 카메라 iPhone과 시청 iPhone도 같은 tailnet에 연결합니다. MacBook의 Tailscale IPv4 주소와 coturn 공유 비밀 키를 준비합니다.

```sh
tailscale ip -4
openssl rand -hex 32
```

생성한 비밀 키는 coturn과 HomeCam에 동일하게 설정합니다. 다른 사람에게 공개하거나 저장소에 커밋하지 마세요.

## 2. MacBook에 coturn 설치 및 설정

Homebrew로 coturn을 설치합니다.

```sh
brew install coturn
nano "$(brew --prefix)/etc/turnserver.conf"
```

설정 파일에 아래 내용을 추가합니다. `100.x.y.z`는 1단계에서 확인한 MacBook의 Tailscale IP, `192.168.x.y`는 MacBook의 집 LAN IP(`ipconfig getifaddr en0`)로, `static-auth-secret` 값은 생성한 비밀 키로 바꾸세요.

coturn을 LAN IP와 Tailscale IP에 모두 바인딩하면, 집 Wi-Fi에 있는 카메라 iPhone은 Tailscale 없이 LAN으로, 외부 5G의 시청 iPhone은 Tailscale로 같은 TURN 서버에 접속할 수 있습니다. 릴레이 주소(`relay-ip`)는 LAN IP로 두어 집 안의 카메라가 직접 도달할 수 있게 합니다.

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
static-auth-secret=여기에_생성한_비밀키
realm=homecam
```

coturn을 실행해 둡니다.

```sh
turnserver -c "$(brew --prefix)/etc/turnserver.conf" -v
```

서버를 중지하려면 실행 중인 터미널에서 `Ctrl+C`를 누릅니다. HomeCam을 사용하는 동안 coturn도 실행 중이어야 합니다.

## 3. HomeCam에 TURN 설정

새 터미널에서 HomeCam 프로젝트 폴더로 이동한 뒤, TURN 주소와 coturn에 설정한 것과 같은 비밀 키를 지정합니다.

`{host}`는 각 기기가 HomeCam에 접속한 호스트로 자동 치환됩니다. 카메라가 `https://192.168.x.y:3443`으로 접속하면 `turn:192.168.x.y:3478`을, 시청 기기가 `https://100.x.y.z:3443`으로 접속하면 `turn:100.x.y.z:3478`을 받습니다. 고정 주소를 쓰려면 `{host}` 대신 IP를 직접 적어도 됩니다.

```sh
export HOMECAM_TURN_URLS="turn:{host}:3478?transport=udp,turn:{host}:3478?transport=tcp"
export HOMECAM_TURN_SECRET="coturn에_설정한_동일한_비밀키"
export HOMECAM_TURN_TTL_SECONDS=600
```

우선 TURN 릴레이가 실제로 선택되는지 확인하려면 relay 전용 진단 모드를 켭니다.

```sh
export HOMECAM_ICE_TRANSPORT_POLICY=relay
```

그다음 HomeCam 서버를 실행합니다.

```sh
npm install
npm start
```

일반 실행에서는 `HOMECAM_ICE_TRANSPORT_POLICY`를 설정하지 않아도 됩니다. 기본값 `all`은 직접 연결을 먼저 시도하고, 연결할 수 없을 때 TURN 릴레이도 사용할 수 있도록 합니다. relay 진단이 끝나면 `HOMECAM_ICE_TRANSPORT_POLICY`를 해제하고 HomeCam을 재시작하세요.

## 4. iPhone에서 접속

1. 시청 iPhone에서 Tailscale 연결을 켭니다. 카메라 iPhone은 집 Wi-Fi에 있다면 Tailscale 없이 LAN 주소(`https://192.168.x.y:3443`)로 접속해도 됩니다.
2. 카메라 iPhone에서 카메라 페이지를 열고 카메라를 시작한 다음 **실시간 송출 시작**을 누릅니다.
3. 시청 iPhone에서 MacBook의 Tailscale 주소로 HomeCam에 접속합니다. 예: `https://100.x.y.z:3443`
4. Viewer 화면에서 온라인 카메라를 선택합니다.
5. 연결 상태에 `ICE: connected`가 표시되고 영상과 소리가 재생되는지 확인합니다.
6. `HOMECAM_ICE_TRANSPORT_POLICY=relay` 진단 모드에서 연결되면 TURN 릴레이를 통한 연결입니다.

HTTPS 인증서는 iPhone에서 신뢰되어야 하며 접속한 Tailscale IP 또는 호스트 이름과 인증서 이름이 일치해야 합니다. mkcert를 사용한다면 LAN IP, Tailscale IP, MagicDNS 이름을 모두 넣어 다시 발급하세요(iPhone에는 `mkcert -CAROOT` 폴더의 `rootCA.pem`이 설치·신뢰되어 있어야 합니다).

```sh
mkcert -cert-file server/certs/homecam-cert.pem -key-file server/certs/homecam-key.pem \
  localhost 127.0.0.1 ::1 "$(ipconfig getifaddr en0)" "$(tailscale ip -4)" \
  "$(tailscale status --self --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
```

 인증서가 맞지 않으면 HTTPS/WSS 연결과 카메라 권한이 동작하지 않을 수 있습니다.

## 5. 방화벽과 Tailscale 네트워크 조건

MacBook 방화벽과 Tailscale ACL/정책에서 카메라 iPhone 및 시청 iPhone이 MacBook의 다음 포트에 접근할 수 있어야 합니다.

- `3443/TCP`: HomeCam HTTPS 및 WSS
- `3478/UDP` 및 `3478/TCP`: coturn 연결
- `49160-49200/UDP`: coturn 미디어 릴레이 포트 범위

coturn은 설정된 LAN IP와 Tailscale IP에 바인딩하고, 각 iPhone에서 해당 IP로 라우팅 가능해야 합니다. 이 방식은 기기 간 Tailscale 연결을 사용하므로 일반적으로 공유기 포트 포워딩은 필요하지 않습니다. 그래도 TURN 릴레이 포트가 방화벽이나 tailnet 정책에서 차단되어 있으면 외부 시청이 실패합니다.

## 6. 동작 확인 및 문제 해결

- Viewer에서 카메라 목록이 보이지 않으면 HomeCam 서버 주소, HTTPS 인증서, WSS 연결 및 카메라의 송출 상태를 먼저 확인합니다.
- 카메라 목록은 보이지만 `ICE: checking`이 오래 지속되거나 `ICE: failed`가 표시되면 WebRTC 미디어 경로 문제일 가능성이 큽니다.
- `HOMECAM_ICE_TRANSPORT_POLICY=relay`를 켠 상태에서 연결되지 않으면 coturn 실행 여부, 공유 비밀 일치 여부, Tailscale IP, 방화벽 및 `49160-49200/UDP` 허용 여부를 확인합니다.
- `/api/rtc-config`는 서버가 발급한 만료형 coturn 자격 증명을 반환합니다. coturn의 `static-auth-secret`과 `HOMECAM_TURN_SECRET`은 반드시 동일해야 합니다.
- 설정값을 바꾸면 HomeCam과 필요에 따라 coturn을 재시작합니다.

`turnserver` 설정만 추가한다고 coturn이 자동 설치·실행되거나 방화벽이 열리는 것은 아닙니다. 실제 외부 연결은 양쪽 iPhone의 Tailscale 연결과 coturn 네트워크 경로가 준비된 뒤 기기에서 확인해야 합니다.

## 7. 기타 기능

- `/camera.html`: iPhone 카메라·마이크 시작 및 WebRTC 송출
- `/viewer.html`: 연결된 카메라 시청 및 Viewer별 녹화
- `/recordings.html`: 완료된 녹화 재생 및 연결 중단으로 미완료된 녹화 확인
- 녹화 파일 저장 위치: `storage/recordings/`
- 녹화 파일 재생은 HTTP Range 요청을 지원합니다.

사용자 인증 기능은 아직 없으므로 신뢰할 수 있는 네트워크에서만 사용하세요. Safari에서 화면 잠금 또는 백그라운드 전환 시 카메라 촬영이나 Viewer 녹화가 중단될 수 있습니다. 중단 전에 서버로 업로드된 청크는 미완료 녹화로 보존됩니다.
