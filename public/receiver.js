document.addEventListener('DOMContentLoaded', () => {
    const remoteVideo = document.getElementById('remoteVideo');
    const statusDiv = document.getElementById('status');

    let peerConnection;
    let ws = null; // WebSocket 인스턴스를 null로 초기화
    let reconnectIntervalId = null;
    const RECONNECT_DELAY_MS = 3000; // 3초 후 재연결 시도
    const MAX_RECONNECT_ATTEMPTS = 10; // 최대 재연결 시도 횟수
    let reconnectAttempts = 0;

    const configuration = {
        iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            // 필요에 따라 TURN 서버를 추가할 수 있습니다.
        ]
    };

    // WebSocket 메시지 전송 함수
    function sendMessage(message) {
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(message));
        } else {
            console.warn('WebSocket is not open. Message not sent:', message);
            statusDiv.textContent = 'WebSocket not open. Message not sent.';
        }
    }

    // PeerConnection 생성 및 이벤트 핸들러 설정
    function createPeerConnection() {
        // 기존 PeerConnection이 있다면 닫고 새로 생성
        if (peerConnection) {
            peerConnection.close();
            console.log('Existing PeerConnection closed.');
        }
        peerConnection = new RTCPeerConnection(configuration);

        // 로컬 ICE 후보를 시그널링 서버로 전송
        peerConnection.onicecandidate = event => {
            if (event.candidate) {
                console.log('Sending ICE candidate:', event.candidate);
                sendMessage({ type: 'candidate', candidate: event.candidate });
            }
        };

        // 원격 스트림이 추가되었을 때 처리
        peerConnection.ontrack = event => {
            console.log('Remote stream received');
            if (remoteVideo.srcObject !== event.streams[0]) {
                remoteVideo.srcObject = event.streams[0];
                statusDiv.textContent = 'Remote stream received!';
            }
        };

        peerConnection.onconnectionstatechange = () => {
            console.log('PeerConnection state changed:', peerConnection.connectionState);
            statusDiv.textContent = `WebRTC state: ${peerConnection.connectionState}`;
            if (peerConnection.connectionState === 'disconnected' || peerConnection.connectionState === 'failed') {
                console.warn('WebRTC connection disconnected or failed. Attempting to re-establish...');
                // WebRTC 연결이 끊어졌을 때 재연결 로직 (필요시 구현)
                // 현재는 WebSocket 재연결에 초점을 맞춥니다.
            }
        };

        console.log('RTCPeerConnection created.');
    }

    // WebSocket 연결 함수
    function connectWebSocket() {
        if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
            console.log('WebSocket is already open or connecting.');
            return;
        }

        console.log(`Attempting to connect WebSocket (Attempt ${reconnectAttempts + 1}/${MAX_RECONNECT_ATTEMPTS})...`);
        statusDiv.textContent = `Connecting to signaling server (Attempt ${reconnectAttempts + 1})...`;

        // Tailscale HTTPS 웹소켓 주소 (예: wss://내-맥북-Tailscale-이름.ts.net:포트)
        // 실제 배포 시에는 아래 주석 처리된 라인을 사용하고, YOUR_TAILSCALE_DOMAIN_OR_IP 부분을 실제 값으로 변경하세요.
        // ws = new WebSocket(`wss://YOUR_TAILSCALE_DOMAIN_OR_IP:8080`);
        ws = new WebSocket(`wss://${location.host}`); // 현재 페이지의 호스트를 사용 (개발용)

        ws.onopen = async () => {
            console.log('Connected to WebSocket server');
            statusDiv.textContent = 'Connected to signaling server. Creating WebRTC offer...';
            reconnectAttempts = 0; // 성공적으로 연결되면 재연결 시도 횟수 초기화
            if (reconnectIntervalId) {
                clearInterval(reconnectIntervalId);
                reconnectIntervalId = null;
            }

            createPeerConnection(); // WebSocket 연결 시 PeerConnection 미리 생성

            try {
                // Receiver가 먼저 offer를 생성하여 전송
                const offer = await peerConnection.createOffer();
                await peerConnection.setLocalDescription(offer);
                console.log('Sending offer:', peerConnection.localDescription);
                sendMessage({ type: 'offer', sdp: peerConnection.localDescription });
                statusDiv.textContent = 'Offer sent. Waiting for answer from sender...';
            } catch (error) {
                console.error('Error creating offer:', error);
                statusDiv.textContent = `Error creating offer: ${error.message}`;
            }
        };

        ws.onmessage = async event => {
            console.log('Message from server:', event.data);
            const message = JSON.parse(event.data);

            if (!peerConnection) {
                console.warn('PeerConnection not yet created, but received message:', message);
                createPeerConnection(); // 메시지를 받기 전에 PeerConnection이 없으면 생성
            }

            try {
                // Receiver는 offer를 보내고 answer를 받아야 함
                if (message.type === 'answer') {
                    console.log('Received answer:', message.sdp);
                    await peerConnection.setRemoteDescription(new RTCSessionDescription(message.sdp));
                    statusDiv.textContent = 'Answer received. WebRTC connection established!';
                } else if (message.type === 'candidate') {
                    console.log('Received ICE candidate:', message.candidate);
                    await peerConnection.addIceCandidate(new RTCIceCandidate(message.candidate));
                    statusDiv.textContent = 'ICE candidate received.';
                } else if (message.type === 'offer') { // 이 경우는 sender가 offer를 보낸 경우 (예상치 못한 상황)
                    console.warn('Received unexpected offer from sender. This receiver should initiate the offer.');
                    // Optionally, handle this by creating an answer, but the primary flow is receiver-initiates.
                    await peerConnection.setRemoteDescription(new RTCSessionDescription(message.sdp));
                    const answer = await peerConnection.createAnswer();
                    await peerConnection.setLocalDescription(answer);
                    sendMessage({ type: 'answer', sdp: peerConnection.localDescription });
                    statusDiv.textContent = 'Received unexpected offer, sent answer.';
                }
                else {
                    console.log('Received unknown message type:', message.type);
                }
            } catch (error) {
                console.error('Error handling signaling message:', error);
                statusDiv.textContent = `Error handling signaling: ${error.message}`;
            }
        };

        ws.onclose = () => {
            console.log('Disconnected from WebSocket server');
            statusDiv.textContent = 'Disconnected from signaling server. Reconnecting...';
            if (peerConnection) {
                peerConnection.close(); // WebSocket이 끊어지면 PeerConnection도 닫음
                peerConnection = null;
            }
            // 재연결 로직 시작
            if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
                reconnectAttempts++;
                reconnectIntervalId = setTimeout(connectWebSocket, RECONNECT_DELAY_MS);
            } else {
                console.error('Max reconnect attempts reached. Please refresh the page.');
                statusDiv.textContent = 'Max reconnect attempts reached. Please refresh.';
            }
        };

        ws.onerror = error => {
            console.error('WebSocket error:', error);
            statusDiv.textContent = `WebSocket error: ${error.message}. Reconnecting...`;
            ws.close(); // 에러 발생 시 onclose 이벤트가 호출되도록 close() 호출
        };
    }

    // 클린업 함수: 페이지를 벗어날 때 WebSocket 및 PeerConnection 해제
    function cleanup() {
        console.log('Performing cleanup...');
        if (ws) {
            ws.close();
            ws = null;
            console.log('WebSocket closed.');
        }
        if (peerConnection) {
            peerConnection.close();
            peerConnection = null;
            console.log('PeerConnection closed.');
        }
        if (reconnectIntervalId) {
            clearInterval(reconnectIntervalId);
            reconnectIntervalId = null;
            console.log('Reconnect interval cleared.');
        }
    }

    // 페이지 로드 시 WebSocket 연결 시작
    connectWebSocket();

    // 페이지를 벗어날 때 클린업 함수 호출
    window.addEventListener('beforeunload', cleanup);
    window.addEventListener('pagehide', cleanup); // iOS Safari 등에서 beforeunload가 작동하지 않을 수 있으므로 추가
});