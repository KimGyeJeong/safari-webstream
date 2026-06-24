const express = require('express');
const https = require('https');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;

// SSL 인증서 로드
const privateKey = fs.readFileSync(path.join(__dirname, 'certs', 'key.pem'), 'utf8');
const certificate = fs.readFileSync(path.join(__dirname, 'certs', 'cert.pem'), 'utf8');
const credentials = { key: privateKey, cert: certificate };

// 정적 파일 서비스 (public 디렉토리)
app.use(express.static(path.join(__dirname, 'public')));

// HTTPS 서버 생성
const httpsServer = https.createServer(credentials, app);

// WebSocket 서버 생성 및 HTTPS 서버에 연결
const wss = new WebSocket.Server({ server: httpsServer });

wss.on('connection', ws => {
    console.log('Client connected');

    ws.on('message', message => {
        console.log(`Received message: ${message}`);
        let parsedMessage;
        try {
            parsedMessage = JSON.parse(message);
        } catch (error) {
            console.error('Failed to parse message as JSON:', error);
            return; // JSON 형식이 아닌 메시지는 무시
        }

        // WebRTC 시그널링 메시지 (offer, answer, candidate) 처리
        if (['offer', 'answer', 'candidate'].includes(parsedMessage.type)) {
            console.log(`Broadcasting WebRTC message type: ${parsedMessage.type}`);
            // 메시지를 보낸 클라이언트를 제외한 모든 연결된 클라이언트에게 브로드캐스트
            wss.clients.forEach(client => {
                if (client !== ws && client.readyState === WebSocket.OPEN) {
                    try {
                        client.send(JSON.stringify(parsedMessage)); // JSON 형태로 다시 직렬화하여 전송
                        console.log(`Message type ${parsedMessage.type} sent to a client.`);
                    } catch (error) {
                        console.error('Error sending message to client:', error);
                    }
                }
            });
        } else {
            console.log('Received non-WebRTC signaling message, ignoring.');
        }
    });

    ws.on('close', () => {
        console.log('Client disconnected');
    });

    ws.on('error', error => {
        console.error('WebSocket error:', error);
    });
});

// 서버 시작
httpsServer.listen(PORT, () => {
    console.log(`HTTPS Server running on https://localhost:${PORT}`);
    console.log('WebSocket Server also running');
});
