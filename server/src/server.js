const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { createSignalingServer } = require('./signaling');
const { createRecordingService } = require('./recording');
const { createRtcConfigProvider } = require('./rtc-config');

const PORT = 3443;
const CERT_PATH = path.resolve(__dirname, '../certs/homecam-cert.pem');
const KEY_PATH = path.resolve(__dirname, '../certs/homecam-key.pem');
const PUBLIC_PATH = path.resolve(__dirname, '../../web/public');

function getLanAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];

  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }

  return [...new Set(addresses)];
}

function createApp(options = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.use((_request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'homecam',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/cameras', (_request, response) => {
    response.json({ cameras: options.getCameras ? options.getCameras() : [] });
  });

  app.get('/api/rtc-config', (request, response, next) => {
    try {
      response.setHeader('Cache-Control', 'no-store');
      response.json(options.getRtcConfig ? options.getRtcConfig({ host: request.hostname }) : { iceServers: [], turnConfigured: false });
    } catch (error) {
      next(error);
    }
  });

  options.recordings?.registerRoutes(app);
  app.use(express.static(PUBLIC_PATH));
  app.use((error, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    console.error(`HomeCam 요청 처리 오류: ${error.message}`);
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600
      ? error.status : 500;
    response.status(status).json({
      error: status === 413 ? '요청 데이터가 허용된 크기를 초과했습니다.' :
        String(error.message || '').includes('HOMECAM_TURN') ? error.message : '요청을 처리하지 못했습니다.',
    });
  });
  return app;
}

function startServer() {
  for (const filePath of [CERT_PATH, KEY_PATH]) {
    if (!fs.existsSync(filePath)) {
      console.error(
        `HomeCam을 시작할 수 없습니다: 인증서 파일을 찾을 수 없습니다.\n` +
        `확인할 경로: ${filePath}\n` +
        'HTTPS 인증서와 키를 준비한 뒤 다시 실행해 주세요.'
      );
      process.exitCode = 1;
      return null;
    }
  }

  let credentials;
  try {
    credentials = {
      cert: fs.readFileSync(CERT_PATH),
      key: fs.readFileSync(KEY_PATH),
    };
  } catch (error) {
    console.error(`HTTPS 인증서 파일을 읽지 못했습니다: ${error.message}`);
    process.exitCode = 1;
    return null;
  }

  const recordings = createRecordingService();
  const getRtcConfig = createRtcConfigProvider();
  let signaling;
  let server;
  try {
    server = https.createServer(credentials, createApp({
      getCameras: () => signaling?.getCameras() || [],
      recordings,
      getRtcConfig,
    }));
    signaling = createSignalingServer(server, { recordings });
  } catch (error) {
    console.error(`HTTPS 서버를 구성하지 못했습니다. 인증서와 키 파일을 확인해 주세요: ${error.message}`);
    process.exitCode = 1;
    return null;
  }

  server.on('error', (error) => {
    console.error(`HomeCam HTTPS 서버 오류: ${error.message}`);
    process.exitCode = 1;
  });
  recordings.initialize().then(() => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`HomeCam 서버가 포트 ${PORT}에서 실행 중입니다.`);
      console.log(`MacBook: https://localhost:${PORT}`);

      const addresses = getLanAddresses();
      if (addresses.length === 0) {
        console.log('iPhone 접속 주소를 찾지 못했습니다. MacBook의 네트워크 주소를 확인해 주세요.');
      } else {
        for (const address of addresses) {
          console.log(`네트워크 기기: https://${address}:${PORT}`);
        }
      }
    });
  }).catch((error) => {
    console.error(`녹화 저장소를 초기화하지 못했습니다: ${error.message}`);
    process.exitCode = 1;
  });

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { createApp, startServer };
