document.addEventListener('DOMContentLoaded', () => {
    const localVideo = document.getElementById('localVideo');
    const statusDiv = document.getElementById('status');

    let localStream;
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

    // 미디어 제약 조건: 720p 또는 VGA 해상도, 오디오 제외, 후면 카메라
    const mediaConstraints = {
        video: {
            width: { ideal: 1280, max: 1280 }, // 720p
            height: { ideal: 720, max: 720 },
            facingMode: "environment" // 후면 카메라
        },
        audio: false // 오디오 트랙 제외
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

        // 원격 스트림이 추가되었을 때 (송신단에서는 사용되지 않지만, 표준 이벤트 핸들러)
        peerConnection.ontrack = event => {
            console.log('Remote track received (sender should not receive remote stream)');
            // 송신단에서는 원격 스트림을 표시할 필요가 없으므로 아무것도 하지 않습니다.
        };

        peerConnection.onconnectionstatechange = () => {
            console.log('PeerConnection state changed:', peerConnection.connectionState);
            statusDiv.textContent = `WebRTC state: ${peerConnection.connectionState}`;
            if (peerConnection.connectionState === 'disconnected' || peerConnection.connectionState === 'failed') {
                console.warn('WebRTC connection disconnected or failed.');
                // WebRTC 연결이 끊어졌을 때 재연결 로직 (필요시 구현)
                // 현재는 WebSocket 재연결에 초점을 맞춥니다.
            }
        };

        // 로컬 스트림의 트랙을 PeerConnection에 추가
        if (localStream) {
            localStream.getTracks().forEach(track => {
                peerConnection.addTrack(track, localStream);
            });
            console.log('Local stream tracks added to PeerConnection.');
        } else {
            console.error('Local stream is not available to add to PeerConnection.');
            statusDiv.textContent = 'Error: Local stream not available for PeerConnection.';
        }
    }

    // WebSocket 연결 함수
    async function connectWebSocket() {
        if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
            console.log('WebSocket is already open or connecting.');
            return;
        }

        console.log(`Attempting to connect WebSocket (Attempt ${reconnectAttempts + 1}/${MAX_RECONNECT_ATTEMPTS})...`);
        statusDiv.textContent = `Connecting to signaling server (Attempt ${reconnectAttempts + 1})...`;

        ws = new WebSocket(`wss://${location.host}`);

        ws.onopen = async () => {
            console.log('Connected to WebSocket server');
            statusDiv.textContent = 'Connected to signaling server. Getting camera...';
            reconnectAttempts = 0; // 성공적으로 연결되면 재연결 시도 횟수 초기화
            if (reconnectIntervalId) {
                clearInterval(reconnectIntervalId);
                reconnectIntervalId = null;
            }

            try {
                // localStream이 없으면 새로 가져오기
                if (!localStream) {
                    localStream = await navigator.mediaDevices.getUserMedia(mediaConstraints);
                    localVideo.srcObject = localStream;
                    console.log('Local stream obtained with constraints:', mediaConstraints);
                }
                statusDiv.textContent = 'Camera stream obtained. Waiting for receiver...';

                createPeerConnection(); // PeerConnection 생성

                // offer 생성 및 전송
                const offer = await peerConnection.createOffer();
                await peerConnection.setLocalDescription(offer);
                console.log('Sending offer:', peerConnection.localDescription);
                sendMessage({ type: 'offer', sdp: peerConnection.localDescription });
                statusDiv.textContent = 'Offer sent. Waiting for answer...';

            } catch (error) {
                console.error('Error accessing media devices or creating offer:', error);
                statusDiv.textContent = `Error: ${error.message}. Please ensure HTTPS and camera access.`;
                alert(`카메라 접근 권한이 필요합니다. HTTPS 환경에서 실행 중인지 확인하세요. 오류: ${error.message}`);
            }
        };

        ws.onmessage = async event => {
            console.log('Message from server:', event.data);
            const message = JSON.parse(event.data);

            if (!peerConnection) {
                console.warn('PeerConnection not yet created, but received message:', message);
                // 송신단은 offer를 먼저 보내므로, answer나 candidate를 받기 전에 peerConnection이 없을 일은 드뭅니다.
                // 하지만 혹시 모를 상황에 대비하여 PeerConnection을 생성할 수도 있습니다.
                // createPeerConnection(); // 필요한 경우 주석 해제
            }

            try {
                if (message.type === 'answer') {
                    console.log('Received answer:', message.sdp);
                    await peerConnection.setRemoteDescription(new RTCSessionDescription(message.sdp));
                    statusDiv.textContent = 'Answer received. WebRTC connection established!';
                } else if (message.type === 'candidate') {
                    console.log('Received ICE candidate:', message.candidate);
                    await peerConnection.addIceCandidate(new RTCIceCandidate(message.candidate));
                    statusDiv.textContent = 'ICE candidate received.';
                } else {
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

    // 페이지 로드 시 WebSocket 연결 시작
    connectWebSocket();
});
