(() => {
  const cameraList = document.getElementById('camera-list');
  const remoteVideo = document.getElementById('remote-video');
  const serverStatus = document.getElementById('server-status');
  const connectionStatus = document.getElementById('connection-status');
  const errorMessage = document.getElementById('viewer-error');
  const stopButton = document.getElementById('watch-stop');
  const muteButton = document.getElementById('mute-toggle');
  const cameras = new Map();
  let signaling = null;
  let viewerId = null;
  let selectedCameraId = null;
  let rtcConfiguration = null;
  let peer = null;
  let remoteStream = null;
  let pendingCandidates = [];
  let connectedCameraId = null;
  let shouldWatch = false;
  let watchRequestPending = false;

  function showError(message) {
    errorMessage.textContent = message;
    errorMessage.hidden = false;
  }

  function setStatus(message) {
    connectionStatus.textContent = message;
  }

  function closePeer(message) {
    window.HomeCamRecording?.setSource(null, null, null);
    if (peer) peer.close();
    peer = null;
    remoteStream = null;
    pendingCandidates = [];
    connectedCameraId = null;
    remoteVideo.srcObject = null;
    stopButton.disabled = true;
    if (message) setStatus(message);
  }

  function renderCameras() {
    cameraList.replaceChildren();
    if (cameras.size === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = '온라인 카메라가 없습니다.';
      cameraList.append(empty);
      return;
    }
    for (const camera of cameras.values()) {
      const row = document.createElement('div');
      row.className = 'camera-row';
      const details = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = camera.cameraId;
      const state = document.createElement('small');
      state.className = camera.online ? 'online-label' : 'offline-label';
      state.textContent = camera.online ? `온라인 · 시청자 ${camera.viewerCount || 0}명` : '오프라인';
      details.append(name, state);
      const button = document.createElement('button');
      button.className = 'button-link';
      button.type = 'button';
      button.textContent = selectedCameraId === camera.cameraId && shouldWatch ? '선택됨' : '시청';
      button.disabled = !camera.online || (shouldWatch && selectedCameraId === camera.cameraId);
      button.addEventListener('click', () => watch(camera.cameraId));
      row.append(details, button);
      cameraList.append(row);
    }
  }

  function requestWatchIfReady() {
    const camera = cameras.get(selectedCameraId);
    if (!watchRequestPending && shouldWatch && camera?.online &&
        signaling?.send({ type: 'watch', cameraId: selectedCameraId })) {
      watchRequestPending = true;
      setStatus(`카메라 ${selectedCameraId} 연결 요청 중…`);
    }
  }

  function watch(cameraId) {
    if (!signaling || !cameras.get(cameraId)?.online) return;
    if (shouldWatch) signaling.send({ type: 'unwatch' });
    closePeer();
    shouldWatch = true;
    watchRequestPending = false;
    selectedCameraId = cameraId;
    errorMessage.hidden = true;
    renderCameras();
    requestWatchIfReady();
  }

  async function handleOffer(message) {
    if (!shouldWatch || message.cameraId !== selectedCameraId ||
        message.payload?.type !== 'offer' || typeof message.payload.sdp !== 'string') return;
    closePeer();
    try {
      const config = await window.loadHomeCamRtcConfig();
      if (!shouldWatch || message.cameraId !== selectedCameraId) return;
      rtcConfiguration = {
        iceServers: config.iceServers,
        iceTransportPolicy: config.iceTransportPolicy || 'all',
      };
      setStatus(config.turnConfigured
        ? 'TURN 릴레이 설정됨 · WebRTC 연결 중…'
        : 'STUN만 설정됨 · 외부망 연결에는 TURN이 필요할 수 있습니다.');
    } catch (error) {
      setStatus('ICE 설정을 불러오지 못했습니다.');
      showError(`WebRTC ICE 설정 오류: ${error.message}`);
      return;
    }
    const currentPeer = new RTCPeerConnection(rtcConfiguration);
    peer = currentPeer;
    connectedCameraId = message.cameraId;
    currentPeer.addEventListener('track', (event) => {
      if (event.streams[0]) {
        remoteStream = event.streams[0];
      } else {
        remoteStream ||= new MediaStream();
        if (!remoteStream.getTracks().some((track) => track.id === event.track.id)) {
          remoteStream.addTrack(event.track);
        }
      }
      remoteVideo.srcObject = remoteStream;
      window.HomeCamRecording?.setSource(remoteStream, selectedCameraId, viewerId);
      remoteVideo.play().catch(() => setStatus('재생하려면 영상 영역을 누르세요.'));
    });
    currentPeer.addEventListener('icecandidate', (event) => {
      if (event.candidate) {
        signaling?.send({
          type: 'ice_candidate',
          cameraId: selectedCameraId,
          payload: event.candidate.toJSON(),
        });
      }
    });
    currentPeer.addEventListener('connectionstatechange', () => {
      if (peer !== currentPeer) return;
      setStatus(`${configStatus()} · WebRTC: ${currentPeer.connectionState} · ICE: ${currentPeer.iceConnectionState}`);
    });
    currentPeer.addEventListener('iceconnectionstatechange', () => {
      if (peer === currentPeer) {
        setStatus(`${configStatus()} · WebRTC: ${currentPeer.connectionState} · ICE: ${currentPeer.iceConnectionState}`);
      }
    });
    stopButton.disabled = false;
    try {
      await currentPeer.setRemoteDescription(message.payload);
      for (const candidate of pendingCandidates.splice(0)) await currentPeer.addIceCandidate(candidate);
      const answer = await currentPeer.createAnswer();
      await currentPeer.setLocalDescription(answer);
      signaling?.send({
        type: 'answer',
        cameraId: selectedCameraId,
        payload: { type: currentPeer.localDescription.type, sdp: currentPeer.localDescription.sdp },
      });
    } catch (error) {
      closePeer('WebRTC 연결을 설정하지 못했습니다.');
      showError(`연결 오류: ${error.message}`);
    }

    function configStatus() {
      return rtcConfiguration?.iceServers.some((server) =>
        (Array.isArray(server.urls) ? server.urls : [server.urls]).some((url) => /^turns?:/i.test(url))
      ) ? 'TURN' : 'STUN only';
    }
  }

  function handleSignal(message) {
    if (message.type === 'registered') {
      viewerId = message.viewerId;
      signaling?.markRegistered();
      return;
    }
    if (message.type === 'camera_list' && Array.isArray(message.cameras)) {
      cameras.clear();
      for (const camera of message.cameras) {
        if (typeof camera.cameraId === 'string') cameras.set(camera.cameraId, camera);
      }
      renderCameras();
      requestWatchIfReady();
      return;
    }
    if (message.type === 'camera_status') {
      if (message.online) {
        const camera = cameras.get(message.cameraId) || { cameraId: message.cameraId, viewerCount: 0 };
        cameras.set(message.cameraId, { ...camera, online: true });
        renderCameras();
        requestWatchIfReady();
      } else {
        cameras.delete(message.cameraId);
        watchRequestPending = false;
        if (message.cameraId === selectedCameraId) {
          closePeer('카메라 연결이 종료되었습니다.');
          shouldWatch = false;
        }
        renderCameras();
      }
      return;
    }
    if (message.type === 'offer') {
      handleOffer(message);
      return;
    }
    if (message.type === 'ice_candidate' && message.cameraId === selectedCameraId && message.payload?.candidate) {
      if (peer?.remoteDescription) {
        peer.addIceCandidate(message.payload).catch((error) => showError(`ICE 연결 오류: ${error.message}`));
      } else {
        pendingCandidates.push(message.payload);
      }
      return;
    }
    if (message.type === 'error') showError(message.message || '시그널링 오류가 발생했습니다.');
  }

  signaling = new window.HomeCamSignaling({
    role: 'viewer',
    onMessage: handleSignal,
    onState: (state, detail) => {
      serverStatus.textContent = detail || ({
        connecting: '서버 연결 중…',
        connected: '서버 연결됨',
        disconnected: '서버 연결 끊김',
        reconnecting: '서버 재접속 중…',
      }[state] || state);
      if (state === 'disconnected') {
        watchRequestPending = false;
        closePeer('서버 연결이 끊겼습니다. 재접속을 기다리는 중…');
        if (shouldWatch) setStatus('서버 재접속 후 카메라에 다시 연결합니다.');
      }
    },
  });

  stopButton.addEventListener('click', () => {
    if (signaling) signaling.send({ type: 'unwatch' });
    shouldWatch = false;
    watchRequestPending = false;
    closePeer('시청을 종료했습니다.');
    renderCameras();
  });
  document.getElementById('refresh-cameras').addEventListener('click', () => {
    fetch('/api/cameras')
      .then((response) => response.json())
      .then((result) => {
        if (Array.isArray(result.cameras)) {
          cameras.clear();
          result.cameras.forEach((camera) => cameras.set(camera.cameraId, camera));
          renderCameras();
        }
      })
      .catch((error) => showError(`카메라 목록을 가져오지 못했습니다: ${error.message}`));
  });
  muteButton.addEventListener('click', () => {
    remoteVideo.muted = !remoteVideo.muted;
    muteButton.textContent = remoteVideo.muted ? '음소거 해제' : '음소거';
  });
  document.getElementById('fullscreen-toggle').addEventListener('click', () => {
    const request = remoteVideo.requestFullscreen || remoteVideo.webkitEnterFullscreen;
    if (request) request.call(remoteVideo);
    else showError('이 브라우저에서 전체 화면을 사용할 수 없습니다.');
  });
  remoteVideo.addEventListener('click', () => remoteVideo.play().catch((error) => showError(`재생 오류: ${error.message}`)));
  window.addEventListener('pagehide', () => {
    signaling?.close();
    closePeer();
  });
})();
