# safari-webstream

## 프로젝트 개요

이 프로젝트는 WebRTC 기술과 Tailscale VPN을 활용하여 구형 아이폰(iPhone 12 mini)을 홈 캠(송신단)으로 사용하고, 외부 기기(맥북, 아이패드 등)에서 실시간으로 영상을 모니터링(수신단)하는 시스템입니다. 모든 통신은 Tailscale VPN을 통해 안전하게 이루어지며, HTTPS 프로토콜을 사용하여 iOS Safari에서도 카메라 접근이 가능하도록 구현되었습니다.

## 주요 기능

*   **Tailscale VPN 기반**: 모든 기기가 Tailscale 가상 네트워크(100.x.x.x 대역)에 연결되어 외부 클라우드 없이 안전한 통신을 제공합니다.
*   **HTTPS 웹 서버**: `mkcert`로 생성된 로컬 SSL 인증서를 사용하여 HTTPS로 Express 웹 서버 및 WebSocket 서버를 구동합니다.
*   **WebRTC 시그널링**: WebSocket을 통해 WebRTC `offer`, `answer`, `candidate` 데이터를 중계하여 P2P 연결을 설정합니다.
*   **아이폰 송신단**:
    *   iOS Safari 호환성을 위한 `playsinline`, `autoplay`, `muted` 비디오 속성 적용.
    *   발열 및 배터리 소모 최소화를 위해 720p 해상도, 오디오 트랙 제외, 후면 카메라(`facingMode: "environment"`) 사용.
    *   수신단이 `offer`를 보낼 때까지 카메라를 켠 채로 대기하며, `offer` 수신 시 `answer`를 생성하여 스트림 전송을 시작합니다.
*   **외부 기기 수신단**:
    *   페이지 접속 시 송신단에게 능동적으로 `offer`를 보내 WebRTC 연결을 시작합니다.
    *   아이폰으로부터 들어오는 실시간 카메라 스트림을 반응형으로 브라우저 화면에 표시합니다.
    *   브라우저 탭을 닫거나 페이지를 벗어날 때 WebSocket 및 WebRTC 연결을 안전하게 해제하여 송신단 아이폰의 자원 소모를 방지합니다.
*   **자동 재연결**: 네트워크 불안정 시 WebSocket 연결이 자동으로 재연결을 시도합니다.

## 프로젝트 구조

```
safari-webstream/
├── certs/
│   ├── cert.pem        # mkcert로 생성될 SSL 인증서 파일
│   └── key.pem         # mkcert로 생성될 SSL 개인 키 파일
├── public/
│   ├── index.html      # (선택 사항) 기본 페이지
│   ├── sender.html     # 아이폰 송신단 웹페이지
│   ├── sender.js       # 아이폰 송신단 WebRTC 로직
│   ├── receiver.html   # 외부 기기 수신단 웹페이지
│   └── receiver.js     # 외부 기기 수신단 WebRTC 로직
├── server.js           # Node.js Express + WebSocket 서버
└── package.json        # 프로젝트 의존성 및 스크립트
```

## 시작하기

### 1. 전제 조건

*   **Node.js 및 npm**: Node.js 14 이상 버전이 설치되어 있어야 합니다. (https://nodejs.org/)
*   **Tailscale**: 모든 기기(서버, 송신단, 수신단)에 Tailscale이 설치되고 동일한 Tailnet에 연결되어 있어야 합니다. (https://tailscale.com/download)
*   **mkcert**: 로컬 SSL 인증서 생성을 위한 도구입니다. (https://mkcert.dev/)
    *   macOS: `brew install mkcert`
    *   Windows/Linux: mkcert 공식 문서 참조

### 2. 프로젝트 설정

1.  **저장소 클론**:
    ```bash
    git clone https://github.com/kimgyejeong/safari-webstream.git 
    cd safari-webstream
    ```

2.  **Node.js 의존성 설치**:
    프로젝트 루트 디렉토리에서 다음 명령어를 실행합니다.
    ```bash
    npm install
    ```

3.  **Tailscale IP 및 MagicDNS 도메인 확인**:
    *   **집의 맥북 (서버를 구동할 기기)**의 Tailscale IP 주소 (예: `100.100.100.100`)와 Tailscale에서 제공하는 MagicDNS 도메인 (예: `my-macbook.tailscale.net`)을 확인합니다. 이 정보는 다음 단계에서 인증서 생성에 사용됩니다.
    *   Tailscale 대시보드(https://login.tailscale.com/admin/machines) 또는 터미널에서 `tailscale ip` 명령어로 확인할 수 있습니다.

4.  **SSL 인증서 생성 (`mkcert`)**:
    *   프로젝트 루트 디렉토리에서 다음 명령어를 실행하여 `mkcert` 로컬 CA를 설치합니다.
        ```bash
        mkcert -install
        ```
    *   **Tailscale IP 주소와 MagicDNS 도메인을 포함하여 인증서를 생성합니다.** `[YOUR_TAILSCALE_IP]`와 `[YOUR_TAILSCALE_DOMAIN]`을 **실제 값**으로 대체하세요.
        ```bash
        # 프로젝트 루트 디렉토리에서 실행
        mkcert -key-file certs/key.pem -cert-file certs/cert.pem localhost 127.0.0.1 ::1 [YOUR_TAILSCALE_IP] [YOUR_TAILSCALE_DOMAIN]
        ```
        **예시:**
        ```bash
        mkcert -key-file certs/key.pem -cert-file certs/cert.pem localhost 127.0.0.1 ::1 100.100.100.100 home-mac.tailscale.net
        ```
    *   생성된 `cert.pem`과 `key.pem` 파일이 `certs/` 디렉토리에 있는지 확인합니다.

### 3. 프로젝트 실행

1.  **Node.js 서버 시작 (집의 맥북)**:
    **집의 맥북**에서 프로젝트 루트 디렉토리에서 터미널을 열고 다음 명령어를 실행하여 서버를 시작합니다.
    ```bash
    npm start
    ```
    서버가 성공적으로 시작되면 터미널에 `HTTPS Server running on port 8080` 등의 메시지가 출력됩니다. 이 터미널 창은 서버가 실행되는 동안 계속 열어두어야 합니다.

2.  **송신단 (아이폰 12 mini) 웹페이지 접속**:
    1.  **아이폰 12 mini**의 Safari 브라우저를 엽니다.
    2.  **주소창에 다음 URL을 입력합니다.** `[YOUR_TAILSCALE_DOMAIN]` 또는 `[YOUR_TAILSCALE_IP]`는 **집의 맥북의 Tailscale 주소**로 바꿔야 합니다.
        *   **Tailscale MagicDNS 도메인 사용 권장:**
            ```
            https://[YOUR_TAILSCALE_DOMAIN]:8080/sender.html
            ```
            (예: `https://home-mac.tailscale.net:8080/sender.html`)
        *   **Tailscale IP 주소 사용 시:**
            ```
            https://[YOUR_TAILSCALE_IP]:8080/sender.html
            ```
            (예: `https://100.100.100.100:8080/sender.html`)
    3.  **경고 메시지 처리**: 처음 접속 시 "이 연결은 비공개로 설정되어 있지 않습니다."와 같은 경고가 나타날 수 있습니다. "세부사항 보기" 또는 "고급" 옵션을 선택한 후, "웹 사이트 방문" 또는 "신뢰"와 같은 옵션을 통해 접속을 허용합니다.
    4.  **카메라 접근 허용**: 카메라 접근 권한 요청 팝업이 나타나면 "허용"을 선택합니다.
    5.  아이폰 화면에 후면 카메라 영상이 나타나고, 상태 메시지가 "Camera stream obtained. Waiting for receiver to send offer..." 등으로 변경되는 것을 확인합니다.

3.  **수신단 (외부 맥북/아이패드) 웹페이지 접속**:
    1.  **외부 맥북 또는 아이패드**의 웹 브라우저 (Chrome, Safari 등)를 엽니다.
    2.  **주소창에 다음 URL을 입력합니다.** `[YOUR_TAILSCALE_DOMAIN]` 또는 `[YOUR_TAILSCALE_IP]`는 **집의 맥북의 Tailscale 주소**로 바꿔야 합니다.
        *   **Tailscale MagicDNS 도메인 사용 권장:**
            ```
            https://[YOUR_TAILSCALE_DOMAIN]:8080/receiver.html
            ```
            (예: `https://home-mac.tailscale.net:8080/receiver.html`)
        *   **Tailscale IP 주소 사용 시:**
            ```
            https://[YOUR_TAILSCALE_IP]:8080/receiver.html
            ```
            (예: `https://100.100.100.100:8080/receiver.html`)
    3.  **경고 메시지 처리**: 인증서 경고가 나타나면 접속을 허용합니다.
    4.  수신단 페이지가 로드되면, 자동으로 `offer`를 생성하여 송신단(아이폰)으로 보내고 연결을 시도합니다.
    5.  외부 맥북/아이패드 화면에 아이폰에서 전송되는 영상이 실시간으로 나타나고, 상태 메시지가 "Remote stream received!" 등으로 변경되는 것을 확인합니다.

## 문제 해결

*   **인증서 경고**: `mkcert`로 생성한 인증서는 브라우저가 기본적으로 신뢰하는 CA가 아니므로, 처음 접속 시 경고가 나타나는 것은 정상입니다. "고급" 또는 "세부 정보"를 통해 접속을 허용해야 합니다.
*   **카메라/마이크 접근 오류**: iOS Safari는 HTTPS 환경에서만 카메라 접근을 허용합니다. `mkcert` 설정이 올바른지, 그리고 `https://` 주소로 접속했는지 확인하세요.
*   **연결 실패**:
    *   모든 기기가 Tailscale VPN에 연결되어 있는지 확인합니다.
    *   집의 맥북 방화벽에서 8080 포트가 열려 있는지 확인합니다.
    *   `mkcert` 명령어를 실행할 때 Tailscale IP와 도메인을 정확히 포함했는지 확인합니다.
    *   Tailscale IP 주소는 네트워크 환경에 따라 변경될 수 있습니다. IP가 변경되었다면 `mkcert` 명령어를 다시 실행하여 인증서를 업데이트해야 합니다.
*   **로그 확인**: 문제가 발생하면 집의 맥북 서버 터미널과 각 기기의 브라우저 개발자 도구(콘솔)를 확인하여 오류 메시지를 살펴보세요.