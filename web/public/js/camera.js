(() => {
  const video = document.getElementById('camera-preview');
  const startButton = document.getElementById('start-camera');
  const stopButton = document.getElementById('stop-camera');
  const startLiveButton = document.getElementById('start-live');
  const stopLiveButton = document.getElementById('stop-live');
  const cameraSelect = document.getElementById('camera-select');
  const status = document.getElementById('camera-status');
  const statusText = document.getElementById('camera-status-text');
  const serverStatus = document.getElementById('server-status');
  const viewerCount = document.getElementById('viewer-count');
  const viewerList = document.getElementById('viewer-list');
  const errorMessage = document.getElementById('camera-error');
  const placeholder = document.getElementById('video-placeholder');
  const liveBadge = document.querySelector('.live-badge');
  const viewers = new Map();
  let stream = null;
  let isStarting = false;
  let startAttempt = 0;
  let signaling = null;
  let startingLive = false;
  let rtcConfiguration = null;

  function getCameraId() {
    const newId = () => {
      if (crypto.randomUUID) return `iphone-${crypto.randomUUID()}`;
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      return `iphone-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    };
    try {
      let id = localStorage.getItem('homecam-camera-id');
      if (!id) {
        id = newId();
        localStorage.setItem('homecam-camera-id', id);
      }
      return id;
    } catch {
      return newId();
    }
  }
  const cameraId = getCameraId();

  function setStatus(isActive, text) {
    status.classList.toggle('is-active', isActive);
    statusText.textContent = text;
    startButton.disabled = isActive || isStarting;
    stopButton.disabled = !isActive || isStarting;
    cameraSelect.disabled = isStarting;
    startLiveButton.disabled = !isActive || Boolean(signaling) || startingLive;
    stopLiveButton.disabled = !signaling;
    placeholder.hidden = isActive;
    liveBadge.classList.toggle('is-visible', isActive);
  }

  function showError(message) {
    errorMessage.textContent = message;
    errorMessage.hidden = false;
  }

  function clearError() {
    errorMessage.textContent = '';
    errorMessage.hidden = true;
  }

  function explainError(error) {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      return '카메라 기능은 HTTPS 보안 연결에서만 사용할 수 있습니다. 인증서를 신뢰할 수 있는지 확인하고 https:// 주소로 접속해 주세요.';
    }
    if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
      return '카메라 또는 마이크 접근이 거부되었습니다. Safari 웹사이트 설정에서 HomeCam 권한을 허용해 주세요.';
    }
    if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') {
      return '사용 가능한 카메라 또는 마이크를 찾지 못했습니다.';
    }
    if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') {
      return '카메라를 시작할 수 없습니다. 다른 앱이 카메라를 사용 중인지 확인해 주세요.';
    }
    return `카메라를 시작하지 못했습니다${error?.message ? `: ${error.message}` : '.'}`;
  }

  function preferredCameraId(devices) {
    return devices.find((device) => /back|rear|environment|후면/i.test(device.label))?.deviceId || '';
  }

  async function refreshCameraOptions() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter((device) => device.kind === 'videoinput');
      const activeDeviceId = stream?.getVideoTracks()[0]?.getSettings().deviceId || '';
      const preferredId = preferredCameraId(cameras);
      cameraSelect.replaceChildren();
      if (cameras.length === 0) {
        cameraSelect.add(new Option('사용 가능한 카메라 없음', ''));
        cameraSelect.disabled = true;
        return;
      }
      cameras.forEach((camera, index) => {
        cameraSelect.add(new Option(camera.label || `카메라 ${index + 1}`, camera.deviceId));
      });
      const selectedId = activeDeviceId || preferredId;
      cameraSelect.value = selectedId && cameras.some((camera) => camera.deviceId === selectedId)
        ? selectedId : cameras[0].deviceId;
      cameraSelect.disabled = isStarting;
    } catch (error) {
      console.warn('카메라 목록을 가져오지 못했습니다:', error);
    }
  }

  function renderViewers() {
    viewerCount.textContent = String(viewers.size);
    viewerList.replaceChildren();
    if (viewers.size === 0) {
      const empty = document.createElement('li');
      empty.textContent = '접속한 시청자가 없습니다.';
      viewerList.append(empty);
      return;
    }
    for (const [viewerId, state] of viewers) {
      const item = document.createElement('li');
      item.textContent = `${viewerId.slice(0, 8)} · ${state}`;
      viewerList.append(item);
    }
  }

  function closePeer(viewerId) {
    const viewer = viewers.get(viewerId);
    if (viewer?.peer) viewer.peer.close();
    viewers.delete(viewerId);
    renderViewers();
  }

  function closeAllPeers() {
    for (const viewer of viewers.values()) viewer.peer?.close();
    viewers.clear();
    renderViewers();
  }

  function createPeer(viewerId) {
    if (!stream || !signaling || viewers.has(viewerId)) return;
    const peer = new RTCPeerConnection(rtcConfiguration);
    const viewer = { peer, state: '연결 중', pendingCandidates: [] };
    viewers.set(viewerId, viewer);
    stream.getTracks().forEach((track) => peer.addTrack(track, stream));
    peer.addEventListener('icecandidate', (event) => {
      if (event.candidate) {
        signaling?.send({
          type: 'ice_candidate',
          viewerId,
          payload: event.candidate.toJSON(),
        });
      }
    });
    peer.addEventListener('connectionstatechange', () => {
      viewer.state = peer.connectionState;
      renderViewers();
    });
    peer.addEventListener('iceconnectionstatechange', () => {
      viewer.state = `ICE ${peer.iceConnectionState}`;
      renderViewers();
    });
    renderViewers();
    peer.createOffer()
      .then((offer) => peer.setLocalDescription(offer))
      .then(() => {
        signaling?.send({
          type: 'offer',
          viewerId,
          payload: { type: peer.localDescription.type, sdp: peer.localDescription.sdp },
        });
      })
      .catch((error) => {
        showError(`시청자 연결을 시작하지 못했습니다: ${error.message}`);
        closePeer(viewerId);
      });
  }

  function handleSignal(message) {
    if (message.type === 'registered') {
      signaling?.markRegistered();
      return;
    }
    if (message.type === 'viewer_joined') {
      createPeer(message.viewerId);
      return;
    }
    if (message.type === 'viewer_left') {
      closePeer(message.viewerId);
      return;
    }
    if (message.type === 'answer') {
      const viewer = viewers.get(message.viewerId);
      if (viewer?.peer && message.payload?.type === 'answer' && typeof message.payload.sdp === 'string') {
        viewer.peer.setRemoteDescription(message.payload)
          .then(async () => {
            for (const candidate of viewer.pendingCandidates.splice(0)) {
              await viewer.peer.addIceCandidate(candidate);
            }
          })
          .catch((error) => showError(`시청자 응답 오류: ${error.message}`));
      }
      return;
    }
    if (message.type === 'ice_candidate') {
      const viewer = viewers.get(message.viewerId);
      if (viewer?.peer && message.payload?.candidate) {
        if (viewer.peer.remoteDescription) {
          viewer.peer.addIceCandidate(message.payload).catch((error) => console.warn('ICE candidate 오류:', error));
        } else {
          viewer.pendingCandidates.push(message.payload);
        }
      }
      return;
    }
    if (message.type === 'error') showError(message.message || '시그널링 오류가 발생했습니다.');
  }

  async function startLive() {
    if (!stream || signaling || startingLive) return;
    clearError();
    if (!window.isSecureContext || !window.HomeCamSignaling || !window.RTCPeerConnection ||
        !window.loadHomeCamRtcConfig) {
      showError('실시간 송출에는 HTTPS와 WebRTC 지원 브라우저가 필요합니다.');
      return;
    }
    startingLive = true;
    setStatus(true, 'ICE 설정 확인 중…');
    try {
      const config = await window.loadHomeCamRtcConfig();
      if (!stream) return;
      rtcConfiguration = {
        iceServers: config.iceServers,
        iceTransportPolicy: config.iceTransportPolicy || 'all',
      };
      serverStatus.textContent = config.turnConfigured
        ? 'TURN 릴레이 설정됨 · 접속 대기'
        : 'STUN만 설정됨 · TURN 없이는 외부망 연결이 안 될 수 있습니다.';
      signaling = new window.HomeCamSignaling({
        role: 'camera',
        cameraId,
        onMessage: handleSignal,
        onState: (state, detail) => {
          serverStatus.textContent = detail || ({
            connecting: '시그널링 연결 중…',
            connected: config.turnConfigured
              ? '시그널링 연결됨 · TURN 릴레이 설정됨'
              : '시그널링 연결됨 · STUN만 설정됨',
            disconnected: '연결이 끊겼습니다.',
            reconnecting: '서버 재접속 중…',
          }[state] || state);
          if (state === 'disconnected') closeAllPeers();
        },
      });
      setStatus(true, '실시간 송출 시작 중');
    } catch (error) {
      showError(`WebRTC ICE 설정을 불러오지 못했습니다: ${error.message}`);
      serverStatus.textContent = 'ICE 설정 오류';
    } finally {
      startingLive = false;
      setStatus(Boolean(stream), stream ? '카메라 실행 중' : '대기 중');
    }
  }

  function stopLive() {
    startingLive = false;
    if (signaling) signaling.close();
    signaling = null;
    closeAllPeers();
    serverStatus.textContent = '실시간 송출 중지';
    setStatus(Boolean(stream), stream ? '카메라 실행 중' : '대기 중');
  }

  async function startCamera() {
    if (stream || isStarting) return;
    clearError();
    const attempt = ++startAttempt;
    isStarting = true;
    setStatus(false, '시작 중…');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      isStarting = false;
      setStatus(false, '대기 중');
      showError(explainError());
      return;
    }
    try {
      const selectedDeviceId = cameraSelect.value;
      const videoConstraints = selectedDeviceId
        ? { deviceId: { exact: selectedDeviceId } }
        : { facingMode: { ideal: 'environment' } };
      const acquiredStream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: true });
      if (attempt !== startAttempt) {
        acquiredStream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = acquiredStream;
      video.srcObject = stream;
      await video.play();
      isStarting = false;
      setStatus(true, '카메라 실행 중');
      startLiveButton.disabled = false;
      await refreshCameraOptions();
    } catch (error) {
      if (attempt !== startAttempt) return;
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
      isStarting = false;
      setStatus(false, '대기 중');
      showError(explainError(error));
    }
  }

  function stopCamera() {
    startAttempt += 1;
    stopLive();
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    isStarting = false;
    setStatus(false, '대기 중');
  }

  startButton.addEventListener('click', startCamera);
  stopButton.addEventListener('click', stopCamera);
  startLiveButton.addEventListener('click', startLive);
  stopLiveButton.addEventListener('click', stopLive);
  cameraSelect.addEventListener('change', async () => {
    if (!stream) return;
    stopLive();
    stopCamera();
    await startCamera();
  });
  window.addEventListener('pagehide', stopCamera);
  navigator.mediaDevices?.addEventListener?.('devicechange', refreshCameraOptions);
  window.homeCam = { getStream: () => stream, getCameraId: () => cameraId };
  renderViewers();
  setStatus(false, '대기 중');
})();
