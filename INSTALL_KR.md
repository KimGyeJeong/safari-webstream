# HomeCam 새 MacBook 설치 설명서

HomeCam 프로그램을 **다른 MacBook**에 옮겨 처음부터 설정하는 방법입니다.
컴퓨터를 잘 몰라도 순서대로 따라 하면 됩니다. 대부분의 설정은 스크립트가 자동으로 해 줍니다.

> 기존 Mac의 인증서, 비밀 키, Tailscale 계정은 **가져가지 않습니다.** 새 Mac에서 모두 새로 만듭니다.

---

## 한눈에 보기

| 단계 | 어디서 | 할 일 | 걸리는 시간 |
|---|---|---|---|
| 1 | 기존 Mac | 프로그램 압축해서 옮기기 | 1분 |
| 2 | 새 Mac | Homebrew 설치 | 5~10분 |
| 3 | 새 Mac + 시청 iPhone | Tailscale 설치, **새 계정**으로 로그인 | 5분 |
| 4 | 새 Mac | 설치 스크립트 실행 | 3~5분 |
| 5 | 모든 iPhone | 루트 인증서 설치 | iPhone당 2분 |
| 6 | 새 Mac | HomeCam 실행 | 1분 |
| 7 | iPhone | 접속해서 확인 | 2분 |

### 준비물

- 새 MacBook (집 Wi-Fi에 연결, Mac 로그인 암호를 알고 있어야 함)
- 카메라로 쓸 iPhone (집 Wi-Fi에 연결)
- 시청할 iPhone 또는 기기
- 새로 쓸 Tailscale 계정 (Google, Apple, Microsoft 계정 등으로 가입 가능)

### 터미널 여는 법

이 설명서에서 "터미널에 입력"이라고 하면:

1. `⌘ Command + Space`를 누르고 **터미널**이라고 입력한 뒤 `Enter`를 누릅니다.
2. 회색 상자 안의 명령을 **복사해서 붙여넣고** `Enter`를 누릅니다.
3. 암호를 물어보면 Mac 로그인 암호를 입력합니다. **입력해도 화면에 아무것도 표시되지 않는 것이 정상**입니다.

---

## 1. 기존 Mac에서 프로그램 압축하기

기존 Mac(지금 HomeCam을 쓰는 Mac)의 터미널에 입력합니다.

```bash
cd ~/Desktop/repos/web-safari-homecam && bash scripts/package.sh
```

바탕화면에 `homecam-날짜.zip` 파일이 생깁니다. 이 파일을 **AirDrop**이나 USB로 새 Mac에 보냅니다.

> 이 압축 파일에는 인증서, 키, 비밀 키, 녹화 파일이 들어 있지 않습니다. 안전하게 옮길 수 있습니다.

새 Mac에서:

1. 받은 zip 파일을 **바탕화면**으로 옮깁니다.
2. zip 파일을 **더블클릭**하면 `web-safari-homecam` 폴더가 생깁니다.

---

## 2. 새 Mac: Homebrew 설치

Homebrew는 Mac에 프로그램을 설치해 주는 도구입니다. 이미 설치되어 있다면 이 단계를 건너뜁니다.

터미널에 입력합니다.

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

- 암호를 물어보면 Mac 로그인 암호를 입력합니다.
- `Press RETURN to continue` 가 나오면 `Enter`를 누릅니다.
- "Command Line Tools" 설치 창이 뜨면 **설치**를 누르고 끝날 때까지 기다립니다.
- 끝나면 화면 아래 **Next steps** 에 명령이 2~3줄 나옵니다. 그 명령을 그대로 복사해서 실행합니다.
- 터미널을 **완전히 닫았다가 다시 엽니다.** (`⌘ Command + Q`)

---

## 3. Tailscale 설치하고 새 계정으로 로그인

Tailscale은 집 밖(5G 등)에서도 MacBook에 안전하게 접속하게 해 주는 프로그램입니다.

> **중요:** 새 Mac과 시청 iPhone은 반드시 **같은 새 Tailscale 계정**으로 로그인해야 합니다.
> 기존 Mac에서 쓰던 계정과 다른 계정이어도 괜찮습니다.

### 새 Mac

1. https://tailscale.com/download/mac 에서 Tailscale을 내려받아 설치합니다. (Mac App Store의 Tailscale도 괜찮습니다)
2. Tailscale을 실행하고, "VPN 구성 추가" 허용 창이 뜨면 **허용**을 누릅니다.
3. 메뉴 막대(화면 오른쪽 위)의 Tailscale 아이콘 → **Log in** → 새 계정으로 로그인합니다.
4. 메뉴 막대 아이콘을 눌렀을 때 **Connected** 로 표시되면 완료입니다.

### 시청 iPhone

1. App Store에서 **Tailscale**을 설치합니다.
2. **새 Mac과 같은 계정**으로 로그인하고, VPN 구성 추가를 허용합니다.
3. 집 밖에서 볼 때 Tailscale 연결 스위치를 켭니다.

> 카메라 iPhone은 집 Wi-Fi에 연결되어 있다면 Tailscale이 **필요 없습니다.**

---

## 4. 설치 스크립트 실행

새 Mac의 터미널에 입력합니다.

```bash
cd ~/Desktop/web-safari-homecam && bash scripts/setup.sh
```

> "터미널이 데스크탑 폴더에 접근하려고 합니다" 창이 뜨면 **허용**을 누릅니다.

스크립트가 자동으로 다음을 처리합니다.

1. 필요한 프로그램 설치 (Node.js, mkcert, coturn)
2. 집 Wi-Fi 주소와 Tailscale 주소 확인
3. HomeCam 패키지 설치
4. HTTPS 인증서 만들기 (**Mac 로그인 암호를 물어봅니다**)
5. TURN 서버 설정과 비밀 키 만들기

끝나면 **설치 완료!** 와 함께 접속 주소가 표시되고, 루트 인증서(`rootCA.pem`)가 있는 Finder 창이 열립니다. 이 화면을 메모하거나 사진으로 찍어 두세요.

```
 3) 접속 주소
    카메라 iPhone (집 Wi-Fi): https://192.168.x.x:3443/camera.html
    시청 기기 (Tailscale)   : https://100.x.x.x:3443/viewer.html
```

`[중단]` 메시지가 나오면 메시지 안내대로 고친 뒤 같은 명령을 다시 실행하면 됩니다. 여러 번 실행해도 괜찮습니다.

---

## 5. 모든 iPhone에 루트 인증서 설치

iPhone의 Safari가 HomeCam을 믿을 수 있도록 **카메라 iPhone과 시청 iPhone 모두**에 설치합니다.

1. 4단계에서 열린 Finder 창의 **`rootCA.pem`** 파일을 AirDrop으로 iPhone에 보냅니다.
   (`rootCA-key.pem` 은 **절대 보내지 마세요.**)
2. iPhone에서 **설정** 앱을 열면 맨 위에 **프로파일이 다운로드됨** 이 보입니다. 눌러서 **설치**합니다.
   - 안 보이면: 설정 → 일반 → VPN 및 기기 관리 → 다운로드된 프로파일
3. **설정 → 일반 → 정보 → 인증서 신뢰 설정** 으로 가서 `mkcert ...` 항목의 스위치를 **켭니다.**

> 이 iPhone을 기존 Mac에도 쓰고 있었다면, 기존 인증서는 그대로 두고 새 인증서를 **추가로** 설치하면 됩니다.

---

## 6. HomeCam 실행

새 Mac의 터미널에 입력합니다.

```bash
cd ~/Desktop/web-safari-homecam && bash scripts/start-all.sh
```

- TURN 서버(coturn)와 HomeCam 서버가 함께 실행됩니다.
- 처음 실행할 때 **"수신 연결을 허용하겠습니까?"** 창이 뜨면 `node` 와 `turnserver` 모두 **허용**을 누릅니다.
- **터미널 창을 닫지 마세요.** 창을 닫거나 `Ctrl + C` 를 누르면 HomeCam이 꺼집니다.
- MacBook **덮개를 닫으면** 잠자기에 들어가 HomeCam이 멈춥니다. 덮개를 열어 두고 전원 어댑터를 연결해 두세요.
  (시스템 설정 → 배터리 → 옵션 → "전원 어댑터 사용 시 디스플레이가 꺼져 있을 때 자동으로 잠자지 않게 하기" 를 켜면 더 안정적입니다)

다음에 다시 켤 때도 이 명령만 실행하면 됩니다.

---

## 7. iPhone에서 접속

4단계에서 메모한 주소를 Safari에 입력합니다.

**카메라 iPhone** (집 Wi-Fi)

1. `https://192.168.x.x:3443/camera.html` 접속
2. **카메라 시작** → 카메라·마이크 권한 **허용** → **실시간 송출 시작**
3. 화면을 켠 채로 두세요. 화면이 잠기거나 Safari를 닫으면 송출이 멈춥니다.

**시청 기기**

1. 집 밖이라면 Tailscale 연결을 켭니다.
2. `https://100.x.x.x:3443/viewer.html` 접속
3. 온라인 카메라를 선택합니다.
4. 상태 표시에 `TURN · ICE: connected` 가 보이면 성공입니다.

---

## 집 Wi-Fi 주소가 바뀌었을 때

공유기를 재시작하거나 다른 Wi-Fi에 연결하면 Mac의 주소가 바뀔 수 있습니다. 이때 6단계 실행 명령이
"주소가 바뀌었습니다" 라고 알려 줍니다. 그러면 아래 명령을 실행한 뒤 다시 6단계를 실행하세요.

```bash
cd ~/Desktop/web-safari-homecam && bash scripts/setup.sh
```

- iPhone의 루트 인증서는 **다시 설치할 필요 없습니다.**
- 카메라 iPhone의 접속 주소는 새로 표시된 주소로 바꿔야 합니다.
- 주소가 자주 바뀌면 공유기 설정에서 MacBook의 IP를 **고정(DHCP 예약)** 하는 것을 권장합니다.

---

## 문제 해결

| 증상 | 확인할 것 |
|---|---|
| Safari에 "연결이 비공개로 설정되어 있지 않습니다" | 5단계의 **인증서 신뢰 설정** 스위치를 켰는지 확인 |
| 홈 화면에 "서버 연결 실패" | 6단계 터미널이 켜져 있는지, 주소를 정확히 입력했는지, 시청 기기의 Tailscale이 켜져 있는지 확인 |
| 카메라 목록이 비어 있음 | 카메라 iPhone에서 **실시간 송출 시작**을 눌렀는지, 화면이 잠기지 않았는지 확인 |
| "STUN만 설정됨" 표시 | `bash scripts/start-all.sh` 로 실행했는지 확인 (`npm start` 대신) |
| `ICE: checking` 이 계속되거나 `failed` | 시스템 설정 → 네트워크 → 방화벽에서 `node`, `turnserver` 가 허용되어 있는지 확인 |
| 집 밖에서만 안 됨 | Mac과 시청 iPhone이 **같은 Tailscale 계정**인지, 둘 다 Connected인지 확인 |
| 설치 중 `[중단]` | 메시지 안내대로 고친 뒤 `bash scripts/setup.sh` 다시 실행 |

자세한 구조와 수동 설정 방법은 HomeCam 화면의 **사용 설명서**(`/guide.html`) 또는 `README_KR.md`를 참고하세요.

---

## 보안 주의

- 다음 파일은 다른 사람에게 보내거나 공유하지 마세요.
  - `.env` (TURN 비밀 키)
  - `server/certs/homecam-key.pem` (인증서 키)
  - `rootCA-key.pem` (mkcert 루트 키)
- HomeCam에는 아직 로그인 기능이 없습니다. 내 Tailscale 계정에 **모르는 사람이나 기기를 추가하지 마세요.**
