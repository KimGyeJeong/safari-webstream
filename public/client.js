document.addEventListener('DOMContentLoaded', () => {
    const localVideo = document.getElementById('localVideo');
    const remoteVideo = document.getElementById('remoteVideo');

    let localStream;
    let peerConnection;
    const ws = new WebSocket(`wss://${location.host}`);

    const configuration = {
        iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            // 필요에 따라 TURN 서버를 추가할 수 있습니다.
            // { urls: 'turn:your_turn_server.com', username: 'user', credential: 'password' }
        ]
    };

    // WebSocket 메시지 전송 함수
    function sendMessage(message) {
        ws.send(JSON.stringify(message));
    }

    // PeerConnection 생성 및 이벤트 핸들러 설정
    function createPeerConnection() {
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
            }
        };

        // 로컬 스트림의 트랙을 PeerConnection에 추가
        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });
    }

    ws.onopen = () => {
        console.log('Connected to WebSocket server');
        // WebSocket 연결 후 바로 미디어 스트림을 가져옵니다.
        // 이 시점에서 PeerConnection을 생성하고 offer를 보낼 준비를 합니다.
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
            navigator.mediaDevices.getUserMedia({ video: true, audio: true })
                .then(stream => {
                    localVideo.srcObject = stream;
                    localStream = stream;
                    console.log('Local stream obtained');

                    createPeerConnection(); // PeerConnection 생성

                    // 초기 연결 시 offer 생성 (발신자 역할)
                    // 실제 애플리케이션에서는 누가 offer를 생성할지 결정하는 로직이 필요합니다.
                    // 여기서는 간단하게 첫 연결 시 offer를 생성하도록 합니다.
                    peerConnection.createOffer()
                        .then(offer => peerConnection.setLocalDescription(offer))
                        .then(() => {
                            console.log('Sending offer:', peerConnection.localDescription);
                            sendMessage({ type: 'offer', sdp: peerConnection.localDescription });
                        })
                        .catch(error => console.error('Error creating offer:', error));
                })
                .catch(error => {
                    console.error('Error accessing media devices:', error);
                    alert('카메라/마이크 접근 권한이 필요합니다. HTTPS 환경에서 실행 중인지 확인하세요.');
                });
        } else {
            alert('getUserMedia를 지원하지 않는 브라우저입니다.');
        }
    };

    ws.onmessage = async event => {
        console.log('Message from server:', event.data);
        const message = JSON.parse(event.data);

        if (!peerConnection) {
            // PeerConnection이 아직 생성되지 않았다면, 메시지를 받기 전에 생성합니다.
            // 이는 주로 offer를 받는 쪽에서 발생합니다.
            createPeerConnection();
        }

        try {
            if (message.type === 'offer') {
                console.log('Received offer:', message.sdp);
                await peerConnection.setRemoteDescription(new RTCSessionDescription(message.sdp));
                const answer = await peerConnection.createAnswer();
                await peerConnection.setLocalDescription(answer);
                console.log('Sending answer:', peerConnection.localDescription);
                sendMessage({ type: 'answer', sdp: peerConnection.localDescription });
            } else if (message.type === 'answer') {
                console.log('Received answer:', message.sdp);
                await peerConnection.setRemoteDescription(new RTCSessionDescription(message.sdp));
            } else if (message.type === 'candidate') {
                console.log('Received ICE candidate:', message.candidate);
                await peerConnection.addIceCandidate(new RTCIceCandidate(message.candidate));
            }
        } catch (error) {
            console.error('Error handling signaling message:', error);
        }
    };

    ws.onclose = () => {
        console.log('Disconnected from WebSocket server');
        if (peerConnection) {
            peerConnection.close();
        }
    };

    ws.onerror = error => {
        console.error('WebSocket error:', error);
    };
});
