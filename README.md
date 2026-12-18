# HomeCam

남는 iPhone을 **집 안 카메라**로 쓰고, 다른 기기(iPhone·PC 등)의 브라우저로 **실시간 시청·녹화**하는 개인용 홈캠입니다.
별도 앱 설치 없이 Safari/브라우저만 사용하며, 영상은 외부 클라우드를 거치지 않고 내 컴퓨터(서버)를 통해서만 오갑니다.

```
 [카메라 iPhone]  ──영상(WebRTC)──▶  [시청 기기: iPhone / PC / Mac]
        │  ▲                                  ▲
        └──┴──── 연결 중개 (HTTPS + WSS) ──────┘
                 [서버 PC: Mac / Windows / Linux]  ← 이 프로젝트를 실행하는 곳
```

## 목차

1. [사용 기술](#1-사용-기술)
2. [기능과 화면](#2-기능과-화면)
3. [설치 전 준비물](#3-설치-전-준비물)
4. [OS별 설치·실행 방법](#4-os별-설치실행-방법)
   - [macOS](#macos-자동-설치-스크립트-제공) · [Windows](#windows) · [Linux](#linux)
5. [iPhone에서 사용하기](#5-iphone에서-사용하기)
6. [집 밖에서 보기 (Tailscale + TURN)](#6-집-밖에서-보기-tailscale--turn-선택)
7. [설정값(환경 변수)](#7-설정값환경-변수)
8. [문제 해결](#8-문제-해결)
9. [프로젝트 구조와 보안 주의](#9-프로젝트-구조와-보안-주의)

---

## 1. 사용 기술

| 영역 | 기술 | 하는 일 |
|---|---|---|
| 서버 | **Node.js 22.9 이상** | 서버 실행 환경 |
| 웹 서버 | **Express 5** | 웹 화면 제공, REST API (`/api/cameras`, `/api/rtc-config`, 녹화 업로드/재생) |
| 연결 중개 | **WebSocket (`ws`)** over TLS (WSS) | 카메라·시청 기기가 서로를 찾고 WebRTC 연결 정보를 교환 (시그널링) |
| 영상 전송 | **WebRTC** (`RTCPeerConnection`) | 카메라 → 시청 기기로 영상·음성을 실시간(저지연) 전송 |
| 카메라 접근 | **getUserMedia** | 브라우저에서 카메라·마이크 사용 (HTTPS 필수) |
| 녹화 | **MediaRecorder** + 서버 청크 업로드 | 시청 기기에서 받은 영상을 조각(chunk)으로 서버에 저장. 중간에 끊겨도 올라간 조각은 보존 |
| 암호화 | **HTTPS / WSS** + **mkcert** | 브라우저는 HTTPS에서만 카메라를 허용하므로, 로컬용 인증서를 직접 발급해 사용 |
| NAT 통과 | **STUN**(기본, Google 공개 서버) / **TURN**(**coturn**, 선택) | 같은 Wi-Fi에서는 직접 연결, 집 밖에서는 TURN 중계 |
| 원격 접속 | **Tailscale** (선택) | 포트포워딩 없이 집 밖에서 안전하게 서버에 접속하는 VPN |
| 화면 | 순수 HTML / CSS / JavaScript | 프레임워크·빌드 과정 없음 |

의존 패키지는 `express`, `ws` 두 개뿐이라 `npm install` 한 번이면 준비됩니다.

---

## 2. 기능과 화면

서버를 켠 뒤 `https://<서버주소>:3443` 으로 접속하면 홈 화면에서 아래 페이지로 이동할 수 있습니다.

| 주소 | 기기 | 설명 |
|---|---|---|
| `/camera.html` | **카메라 iPhone** | 카메라·마이크 시작 후 **실시간 송출 시작** |
| `/viewer.html` | **시청 기기** | 온라인 카메라를 골라 시청, 시청 기기 쪽에서 녹화 |
| `/recordings.html` | 시청 기기 | 완료된 녹화 재생, 끊겨서 미완료된 녹화 확인 |
| `/guide.html` | 모두 | 앱 안의 사용 설명서 |

- 녹화 파일: `storage/recordings/` (Git에는 올라가지 않음)
- 업로드 용량 제한 변경: [설정값](#7-설정값환경-변수) 참고

---

## 3. 설치 전 준비물

| 준비물 | 설명 |
|---|---|
| **서버 PC** 1대 | HomeCam을 켜 두는 컴퓨터 (Mac / Windows / Linux). 켜져 있는 동안만 동작합니다 |
| **카메라 iPhone** | 서버와 **같은 Wi-Fi**에 연결 |
| **시청 기기** | 같은 Wi-Fi의 iPhone/PC, 또는 (집 밖이면) Tailscale이 설치된 기기 |
| **Node.js 22.9 이상** | 서버 실행용 (아래 OS별 설치 방법 참고) |
| **mkcert** | HTTPS 인증서 발급용 도구 (아래 OS별 설치 방법 참고) |
| (선택) Tailscale, coturn | 집 밖에서 볼 때만 필요 |

> **집 안(같은 Wi-Fi)에서만 쓴다면** Node.js + mkcert만 있으면 됩니다. Tailscale과 TURN은 건너뛰세요.

### 먼저 코드를 받으세요

```sh
git clone https://github.com/KimGyeJeong/safari-webstream.git
cd safari-webstream
```

(Git이 없다면 GitHub 페이지에서 **Code → Download ZIP** 후 압축을 풀고 그 폴더에서 진행)

---

## 4. OS별 설치·실행 방법

> 공통 흐름은 모두 같습니다: **① Node.js·mkcert 설치 → ② `npm install` → ③ 인증서 발급 → ④ 서버 실행 → ⑤ iPhone에 인증서 신뢰 설정.**
> macOS는 이 과정을 자동으로 해 주는 스크립트가 있고, Windows/Linux는 아래 명령을 순서대로 실행하면 됩니다.
> (Windows/Linux 절차는 스크립트가 아닌 수동 방식이며 macOS처럼 충분히 검증되지는 않았습니다. 막히면 [문제 해결](#8-문제-해결)을 참고하세요.)

### macOS (자동 설치 스크립트 제공)

터미널(`⌘ Space` → "터미널")에서 실행합니다.

**1) Homebrew 설치** (이미 있으면 건너뜀)

```sh
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

**2) (집 밖에서도 볼 경우만) Tailscale 설치·로그인** — https://tailscale.com/download/mac

**3) 자동 설치 스크립트 실행**

```sh
bash scripts/setup.sh
```

Node.js·mkcert·coturn 설치, `npm install`, 인증서 발급, TURN 설정까지 한 번에 처리합니다. 끝나면 접속 주소가 표시되고 `rootCA.pem`이 들어 있는 폴더가 열립니다. (Mac 로그인 암호를 물어봅니다.)

**4) 실행**

```sh
bash scripts/start-all.sh
```

- 처음 실행 시 방화벽 창에서 `node`, `turnserver`를 **허용**하세요.
- 터미널 창을 닫거나 `Ctrl + C`를 누르면 꺼집니다. 덮개를 닫으면 잠자기에 들어가니 전원 어댑터를 연결하고 열어 두세요.
- 집 Wi-Fi 주소가 바뀌었다는 메시지가 나오면 `bash scripts/setup.sh`를 다시 실행합니다.

> 다른 Mac으로 옮겨 설치하는 아주 상세한 설명은 [INSTALL_KR.md](INSTALL_KR.md)를 보세요.

### Windows

**PowerShell**을 열어(시작 메뉴 → "PowerShell") 실행합니다.

**1) Node.js, mkcert 설치**

```powershell
winget install OpenJS.NodeJS.LTS
winget install FiloSottile.mkcert
```

설치 후 **PowerShell 창을 닫고 다시 엽니다.** 확인: `node -v` 가 `v22.9` 이상이어야 합니다. (낮으면 https://nodejs.org 에서 최신 LTS 설치)

**2) 패키지 설치**

```powershell
npm install
```

**3) 인증서 발급** — 먼저 내 PC의 Wi-Fi 주소(IPv4)를 확인합니다.

```powershell
ipconfig        # "Wi-Fi 어댑터"의 IPv4 주소 예: 192.168.0.10
mkcert -install # 이 PC가 인증서를 신뢰하도록 등록 (관리자 승인 창이 뜨면 "예")
mkcert -cert-file server\certs\homecam-cert.pem -key-file server\certs\homecam-key.pem localhost 127.0.0.1 ::1 192.168.0.10
```

`192.168.0.10` 자리에는 **내 IPv4 주소**를 넣으세요. (Tailscale도 쓴다면 Tailscale IP도 뒤에 추가)

**4) 방화벽 열기** — 관리자 권한 PowerShell에서 한 번만:

```powershell
New-NetFirewallRule -DisplayName "HomeCam 3443" -Direction Inbound -Protocol TCP -LocalPort 3443 -Action Allow
```

**5) 실행**

```powershell
npm start
```

`HomeCam 서버가 포트 3443에서 실행 중입니다.` 와 함께 `https://192.168.x.x:3443` 주소가 표시되면 성공입니다.
PC가 절전에 들어가지 않게 **설정 → 시스템 → 전원 → 절전 안 함**(전원 연결 시)으로 바꿔 두세요.

**6) iPhone 인증서 설치용 파일 위치**

```powershell
mkcert -CAROOT   # 이 폴더의 rootCA.pem 을 iPhone으로 보냅니다 (rootCA-key.pem 은 절대 보내지 마세요)
```

### Linux

Ubuntu/Debian 기준입니다. 터미널에서 실행합니다.

**1) Node.js 22 이상 설치**

```sh
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v          # v22.9 이상인지 확인
```

(Fedora/Arch 등은 배포판 패키지 또는 [nvm](https://github.com/nvm-sh/nvm)으로 Node 22 이상을 설치하세요)

**2) mkcert 설치**

```sh
sudo apt install -y libnss3-tools mkcert
```

`mkcert` 패키지가 없다면 https://github.com/FiloSottile/mkcert/releases 에서 Linux 바이너리를 받아 `/usr/local/bin/mkcert`로 옮기고 `chmod +x` 하세요. (Homebrew for Linux의 `brew install mkcert`도 가능)

**3) 패키지 설치와 인증서 발급**

```sh
npm install
mkcert -install
mkcert -cert-file server/certs/homecam-cert.pem -key-file server/certs/homecam-key.pem \
  localhost 127.0.0.1 ::1 "$(hostname -I | awk '{print $1}')"
```

`hostname -I`는 이 PC의 집 Wi-Fi/LAN 주소입니다. (Tailscale을 쓰면 `tailscale ip -4` 결과도 뒤에 추가)

**4) 방화벽 열기** (ufw를 쓰는 경우)

```sh
sudo ufw allow 3443/tcp
```

**5) 실행**

```sh
npm start
```

서버 PC가 절전하지 않도록 설정하고, 계속 켜 두려면 `tmux` 등에서 실행하세요.

**6) iPhone 인증서 설치용 파일 위치**

```sh
mkcert -CAROOT   # 이 폴더의 rootCA.pem 을 iPhone으로 보냅니다 (rootCA-key.pem 은 절대 보내지 마세요)
```

---

## 5. iPhone에서 사용하기

### ① 루트 인증서 설치 (iPhone마다 처음 한 번)

Safari가 HomeCam의 HTTPS를 믿도록 **카메라 iPhone과 시청 iPhone 모두** 설정합니다.

1. 서버 PC의 `rootCA.pem`을 iPhone으로 보냅니다. (Mac은 AirDrop, 그 외는 메일·클라우드·USB 등)
2. iPhone **설정** 맨 위의 **프로파일이 다운로드됨** → **설치**
   (안 보이면 설정 → 일반 → VPN 및 기기 관리 → 다운로드된 프로파일)
3. **설정 → 일반 → 정보 → 인증서 신뢰 설정**에서 `mkcert …` 항목을 **켭니다.**

### ② 카메라 iPhone

1. Safari에서 `https://<서버 LAN 주소>:3443/camera.html` 접속
2. **카메라 시작** → 카메라·마이크 **허용** → **실시간 송출 시작**
3. 화면을 켜 둔 채 유지하세요. 화면이 잠기거나 Safari가 백그라운드로 가면 송출이 멈출 수 있습니다.

### ③ 시청 기기

1. `https://<서버 주소>:3443/viewer.html` 접속
2. 온라인 카메라를 선택하면 영상이 재생됩니다. **녹화** 버튼으로 저장할 수 있습니다.

`<서버 LAN 주소>`는 서버 실행 시 터미널에 `네트워크 기기: https://…` 로 출력됩니다.

---

## 6. 집 밖에서 보기 (Tailscale + TURN, 선택)

같은 Wi-Fi 밖(5G 등)에서 시청하려면 두 가지가 필요합니다.

1. **Tailscale** — 서버 PC와 시청 기기에 설치하고 **같은 계정**으로 로그인. 시청 기기는 서버의 Tailscale 주소(`100.x.x.x`)로 접속합니다.
2. **TURN 서버(coturn)** — 영상이 집 밖으로 직접 가지 못할 때 중계해 주는 서버. 서버 PC에 설치해 함께 실행합니다.

- **macOS**: `scripts/setup.sh`가 coturn 설치·설정·비밀 키 생성(`.env`)을 모두 해 주고, `scripts/start-all.sh`가 coturn과 서버를 함께 실행합니다.
- **Windows/Linux**: coturn을 직접 설치·설정해야 하며, 설정 방법은 [README_KR.md](README_KR.md)에 있습니다. 서버 쪽에는 아래 환경 변수를 지정합니다. (프로젝트 폴더의 `.env` 파일에 적어도 됩니다.)

```sh
HOMECAM_TURN_URLS=turn:{host}:3478?transport=udp,turn:{host}:3478?transport=tcp
HOMECAM_TURN_SECRET=<coturn의 static-auth-secret 과 같은 값>
HOMECAM_TURN_TTL_SECONDS=600
```

필요한 포트: `3443/TCP`(HomeCam), `3478/UDP·TCP`와 `49160-49200/UDP`(TURN). 공유기 포트포워딩은 필요 없습니다 (Tailscale 사용 시).
시청 화면에 `TURN · ICE: connected` 가 보이면 중계 연결 성공입니다.

---

## 7. 설정값(환경 변수)

서버 실행 전에 환경 변수로 지정하거나, 프로젝트 폴더의 `.env` 파일에 `이름=값` 형태로 적습니다. (`npm start`가 `.env`를 자동으로 읽습니다)

| 이름 | 기본값 | 설명 |
|---|---|---|
| `HOMECAM_TURN_URLS` | (없음) | TURN 서버 주소. `{host}`는 접속한 주소로 자동 치환 |
| `HOMECAM_TURN_SECRET` | (없음) | coturn과 공유하는 비밀 키 (외부에 공개 금지) |
| `HOMECAM_TURN_TTL_SECONDS` | `600` | TURN 임시 계정 유효 시간 |
| `HOMECAM_STUN_URLS` | Google 공개 STUN | 쉼표로 구분한 STUN 주소 목록 |
| `HOMECAM_ICE_TRANSPORT_POLICY` | `all` | `relay`로 두면 TURN 중계만 사용 (진단용) |
| `HOMECAM_MAX_RECORDING_BYTES` | 2 GiB | 녹화 1개 최대 크기 |
| `HOMECAM_MAX_CHUNK_BYTES` | 16 MiB | 업로드 조각 1개 최대 크기 |

---

## 8. 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 서버 시작 시 "인증서 파일을 찾을 수 없습니다" | `server/certs/homecam-cert.pem`, `homecam-key.pem` 이 있는지 → [4단계](#4-os별-설치실행-방법)의 인증서 발급 다시 실행 |
| `--env-file-if-exists` 관련 오류 | Node.js 버전이 22.9 미만입니다. `node -v` 확인 후 업그레이드 |
| Safari "연결이 비공개로 설정되어 있지 않습니다" | iPhone의 **인증서 신뢰 설정** 스위치를 켰는지, 접속한 주소가 인증서 발급 시 넣은 주소(IP)와 같은지 확인 |
| iPhone이 서버에 접속 안 됨 | 같은 Wi-Fi인지, 서버 PC 방화벽에서 `3443/TCP`가 열려 있는지, 주소를 정확히 입력했는지 확인 |
| 서버 PC의 IP가 바뀜 | 인증서를 새 IP로 다시 발급하고 서버를 재시작. 공유기에서 서버 PC의 IP를 **고정(DHCP 예약)** 하면 편합니다 |
| 카메라가 카메라 목록에 안 보임 | 카메라 iPhone에서 **실시간 송출 시작**을 눌렀는지, 화면이 잠기지 않았는지 확인 |
| `ICE: checking`이 계속되거나 `failed` | 집 밖이면 TURN/Tailscale 설정 확인 ([6장](#6-집-밖에서-보기-tailscale--turn-선택)) |
| 카메라 권한 창이 안 뜸 | HTTPS(자물쇠)로 접속했는지 확인. `http://`로는 카메라를 쓸 수 없습니다 |

---

## 9. 프로젝트 구조와 보안 주의

```
server/src/   서버 코드 (server.js, signaling.js, recording.js, rtc-config.js)
server/certs/ HTTPS 인증서 보관 위치 (Git 제외)
web/public/   웹 화면 (camera / viewer / recordings / guide 페이지와 js, css)
scripts/      macOS 설치·실행 스크립트 (setup.sh, start-all.sh, generate-cert.sh, package.sh)
storage/      녹화 파일 저장 위치 (Git 제외)
```

- **로그인 기능이 없습니다.** 같은 네트워크(또는 내 Tailscale 계정)에 접속한 사람은 누구나 영상을 볼 수 있으므로, 신뢰할 수 있는 네트워크에서만 쓰세요. 모르는 기기를 Tailscale 계정에 추가하지 마세요.
- 아래 파일은 **절대 공유하거나 Git에 올리지 마세요**: `.env`(TURN 비밀 키), `server/certs/*.pem`(인증서 키), `rootCA-key.pem`(mkcert 루트 키).
- Safari는 화면 잠금·백그라운드 전환 시 카메라 촬영이나 시청 쪽 녹화를 중단할 수 있습니다. 중단 전에 업로드된 조각은 "미완료 녹화"로 보존됩니다.

더 자세한 문서: [INSTALL_KR.md](INSTALL_KR.md)(다른 Mac에 설치) · [README_KR.md](README_KR.md)(TURN/Tailscale 수동 설정)
