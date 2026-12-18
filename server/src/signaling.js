const crypto = require('node:crypto');
const WebSocket = require('ws');

const CAMERA_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

function createSignalingServer(server, options = {}) {
  const wss = new WebSocket.Server({ noServer: true, maxPayload: 1024 * 1024 });
  const cameras = new Map();
  const viewers = new Map();

  function send(socket, message) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }

  function cameraList() {
    return [...cameras.values()].map(({ cameraId, viewers: cameraViewers }) => ({
      cameraId,
      online: true,
      viewerCount: cameraViewers.size,
    }));
  }

  function broadcastCameraList() {
    const message = { type: 'camera_list', cameras: cameraList() };
    for (const viewer of viewers.values()) send(viewer.socket, message);
  }

  function fail(socket, message, code = 'INVALID_MESSAGE') {
    send(socket, { type: 'error', code, message });
  }

  server.on('upgrade', (request, socket, head) => {
    let pathname;
    try {
      pathname = new URL(request.url, 'https://localhost').pathname;
      if (request.headers.origin && new URL(request.headers.origin).host !== request.headers.host) {
        socket.destroy();
        return;
      }
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (webSocket) => {
      wss.emit('connection', webSocket, request);
    });
  });

  wss.on('connection', (socket) => {
    socket.identity = null;
    socket.on('error', (error) => {
      console.warn(`HomeCam WebSocket 오류: ${error.message}`);
    });
    socket.on('message', (data, isBinary) => {
      if (isBinary) {
        fail(socket, 'WebSocket 시그널링 메시지는 JSON 텍스트여야 합니다.');
        return;
      }

      let message;
      try {
        message = JSON.parse(data.toString());
      } catch {
        fail(socket, '올바른 JSON 메시지가 아닙니다.');
        return;
      }
      if (!message || typeof message !== 'object' || Array.isArray(message) ||
          typeof message.type !== 'string') {
        fail(socket, '메시지 형식이 올바르지 않습니다.');
        return;
      }

      if (message.type === 'register') {
        if (socket.identity) {
          fail(socket, '이미 등록된 연결입니다.');
          return;
        }
        if (message.role === 'camera') {
          if (typeof message.cameraId !== 'string' || !CAMERA_ID_PATTERN.test(message.cameraId)) {
            fail(socket, '카메라 ID 형식이 올바르지 않습니다.');
            return;
          }
          if (cameras.has(message.cameraId)) {
            fail(socket, '같은 카메라 ID가 이미 연결되어 있습니다.', 'CAMERA_ALREADY_ONLINE');
            socket.close(1008, 'Camera already online');
            return;
          }
          const camera = { cameraId: message.cameraId, socket, viewers: new Set() };
          cameras.set(message.cameraId, camera);
          socket.identity = { role: 'camera', cameraId: message.cameraId };
          send(socket, { type: 'registered', role: 'camera', cameraId: message.cameraId });
          broadcastCameraList();
          return;
        }
        if (message.role === 'viewer') {
          const viewerId = crypto.randomUUID();
          const viewer = { viewerId, socket, cameraId: null };
          viewers.set(viewerId, viewer);
          socket.identity = { role: 'viewer', viewerId };
          send(socket, { type: 'registered', role: 'viewer', viewerId });
          send(socket, { type: 'camera_list', cameras: cameraList() });
          return;
        }
        fail(socket, '역할은 camera 또는 viewer여야 합니다.');
        return;
      }

      if (!socket.identity) {
        fail(socket, '먼저 연결 역할을 등록해 주세요.', 'NOT_REGISTERED');
        return;
      }

      if (message.type === 'watch') {
        const identity = socket.identity;
        if (identity.role !== 'viewer' ||
            typeof message.cameraId !== 'string' ||
            !CAMERA_ID_PATTERN.test(message.cameraId)) {
          fail(socket, '시청 요청 형식이 올바르지 않습니다.');
          return;
        }
        const camera = cameras.get(message.cameraId);
        if (!camera) {
          send(socket, { type: 'camera_status', cameraId: message.cameraId, online: false });
          return;
        }
        const viewer = viewers.get(identity.viewerId);
        if (viewer.cameraId) {
          fail(socket, '먼저 현재 카메라 연결을 종료해 주세요.');
          return;
        }
        viewer.cameraId = camera.cameraId;
        camera.viewers.add(viewer.viewerId);
        send(camera.socket, { type: 'viewer_joined', viewerId: viewer.viewerId });
        send(socket, { type: 'camera_status', cameraId: camera.cameraId, online: true });
        broadcastCameraList();
        return;
      }

      if (message.type === 'unwatch') {
        const identity = socket.identity;
        if (identity.role !== 'viewer') {
          fail(socket, '시청 종료 요청은 viewer만 보낼 수 있습니다.');
          return;
        }
        const viewer = viewers.get(identity.viewerId);
        if (viewer?.cameraId) {
          const camera = cameras.get(viewer.cameraId);
          camera?.viewers.delete(viewer.viewerId);
          if (camera) send(camera.socket, { type: 'viewer_left', viewerId: viewer.viewerId });
          viewer.cameraId = null;
          broadcastCameraList();
        }
        return;
      }

      if (['offer', 'answer', 'ice_candidate'].includes(message.type)) {
        const identity = socket.identity;
        let cameraId;
        let viewerId;
        let target;
        if (identity.role === 'camera') {
          cameraId = identity.cameraId;
          viewerId = message.viewerId;
          const camera = cameras.get(cameraId);
          if (!camera || typeof viewerId !== 'string' || !camera.viewers.has(viewerId)) {
            fail(socket, '해당 시청자와 연결되어 있지 않습니다.', 'INVALID_PEER');
            return;
          }
          if (message.type === 'answer') {
            fail(socket, '카메라가 answer를 전달할 수 없습니다.');
            return;
          }
          target = viewers.get(viewerId)?.socket;
        } else {
          const viewer = viewers.get(identity.viewerId);
          cameraId = viewer?.cameraId;
          viewerId = identity.viewerId;
          if (!cameraId || (message.cameraId && message.cameraId !== cameraId)) {
            fail(socket, '먼저 온라인 카메라를 시청해 주세요.', 'NOT_WATCHING');
            return;
          }
          if (message.type === 'offer') {
            fail(socket, 'viewer가 offer를 전달할 수 없습니다.');
            return;
          }
          target = cameras.get(cameraId)?.socket;
        }

        if (!target || !message.payload || typeof message.payload !== 'object' ||
            Array.isArray(message.payload)) {
          fail(socket, '전달할 시그널 데이터가 올바르지 않습니다.');
          return;
        }
        send(target, { type: message.type, cameraId, viewerId, payload: message.payload });
        return;
      }

      fail(socket, `지원하지 않는 메시지 종류입니다: ${message.type}`);
    });

    socket.on('close', () => {
      const identity = socket.identity;
      if (!identity) return;
      if (identity.role === 'camera') {
        const camera = cameras.get(identity.cameraId);
        if (!camera || camera.socket !== socket) return;
        cameras.delete(identity.cameraId);
        for (const viewerId of camera.viewers) {
          const viewer = viewers.get(viewerId);
          if (viewer) {
            viewer.cameraId = null;
            send(viewer.socket, {
              type: 'camera_status',
              cameraId: identity.cameraId,
              online: false,
            });
          }
        }
        broadcastCameraList();
        return;
      }

      options.recordings?.markViewerDisconnected(identity.viewerId)
        .catch((error) => console.error(`viewer 녹화 세션을 미완료로 저장하지 못했습니다: ${error.message}`));
      const viewer = viewers.get(identity.viewerId);
      if (!viewer) return;
      if (viewer.cameraId) {
        const camera = cameras.get(viewer.cameraId);
        camera?.viewers.delete(viewer.viewerId);
        if (camera) send(camera.socket, { type: 'viewer_left', viewerId: viewer.viewerId });
      }
      viewers.delete(identity.viewerId);
      broadcastCameraList();
    });
  });

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.isAlive === false) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, 30000);
  wss.on('connection', (socket) => {
    socket.isAlive = true;
    socket.on('pong', () => {
      socket.isAlive = true;
    });
  });
  wss.on('close', () => clearInterval(heartbeat));

  return {
    getCameras: cameraList,
    close() {
      clearInterval(heartbeat);
      for (const socket of wss.clients) socket.close();
      wss.close();
    },
  };
}

module.exports = { createSignalingServer };
