(() => {
  const startButton = document.getElementById('start-recording');
  const stopButton = document.getElementById('stop-recording');
  const timer = document.getElementById('recording-time');
  const status = document.getElementById('recording-status');
  const uploadStatus = document.getElementById('recording-upload-status');
  const error = document.getElementById('recording-error');

  if (!startButton || !stopButton) return;

  let source = null;
  let starting = false;
  let recorder = null;
  let recordingId = null;
  let recordingViewerId = null;
  let startedAt = 0;
  let timerHandle = null;
  let uploadQueue = Promise.resolve();
  let nextChunk = 0;
  let uploadFailed = false;
  let interrupted = false;
  let interruptRequest = null;

  function showError(message) {
    error.textContent = message;
    error.hidden = false;
  }

  function setButtons() {
    startButton.disabled = !source || starting || Boolean(recorder);
    stopButton.disabled = !recorder || recorder.state === 'inactive';
  }

  function formatTime(seconds) {
    const total = Math.floor(seconds);
    return `${String(Math.floor(total / 3600)).padStart(2, '0')}:${String(Math.floor(total / 60) % 60).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  function preferredMimeType() {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    return candidates.find((mimeType) => MediaRecorder.isTypeSupported(mimeType)) || '';
  }

  async function sendChunk(blob, index) {
    const url = `/api/recordings/${encodeURIComponent(recordingId)}/chunk?index=${index}`;
    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-HomeCam-Viewer-Id': recordingViewerId,
          },
          body: blob,
        });
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.error || `청크 전송 실패 (${response.status})`);
        }
        uploadStatus.textContent = `업로드 완료 · ${index + 1}개 청크`;
        return;
      } catch (requestError) {
        lastError = requestError;
        if (attempt < 2) await new Promise((resolve) => window.setTimeout(resolve, 500 * (attempt + 1)));
      }
    }
    throw lastError;
  }

  async function createSession(mimeType, currentSource) {
    const response = await fetch('/api/recordings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cameraId: currentSource.cameraId,
        viewerId: currentSource.viewerId,
        mimeType,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '녹화 세션을 만들지 못했습니다.');
    return result.recordingId;
  }

  function queueChunk(blob) {
    if (!blob || blob.size === 0 || uploadFailed || interrupted) return;
    const index = nextChunk;
    nextChunk += 1;
    uploadQueue = uploadQueue.then(() => sendChunk(blob, index)).catch((uploadError) => {
      uploadFailed = true;
      status.textContent = '업로드 실패 · 미완료 녹화로 보존 중';
      uploadStatus.textContent = '업로드 실패';
      showError(`녹화 데이터 전송에 실패했습니다: ${uploadError.message}`);
      interrupt('upload-failed');
    });
  }

  function resetRecorder() {
    window.clearInterval(timerHandle);
    recorder = null;
    recordingId = null;
    recordingViewerId = null;
    starting = false;
    interruptRequest = null;
    interrupted = false;
    uploadFailed = false;
    setButtons();
  }

  async function finishNormally() {
    status.textContent = '업로드 완료 대기 중…';
    try {
      await uploadQueue;
      if (uploadFailed || interrupted || !recordingId || !source) return;
      const response = await fetch(`/api/recordings/${encodeURIComponent(recordingId)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          duration: (Date.now() - startedAt) / 1000,
          viewerId: recordingViewerId,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '녹화를 완료하지 못했습니다.');
      status.textContent = '녹화 완료 · 서버에 저장됨';
      uploadStatus.textContent = '완료';
    } catch (completeError) {
      status.textContent = '완료 요청 실패 · 미완료 파일을 보존했습니다.';
      uploadStatus.textContent = '완료 처리 실패';
      showError(`녹화 완료 처리 실패: ${completeError.message}`);
      interrupt('completion-failed');
    } finally {
      if (!interrupted) resetRecorder();
    }
  }

  async function finishInterrupted() {
    status.textContent = '미완료 녹화 저장 중…';
    try {
      await uploadQueue;
      const result = await interruptRequest;
      if (result?.status === 'completed') {
        status.textContent = '녹화 완료 · 서버에 저장됨';
        uploadStatus.textContent = '완료';
      } else {
        status.textContent = '미완료 녹화 · 전송된 데이터 보존됨';
        uploadStatus.textContent = uploadFailed ? '일부 업로드 실패' : '미완료 상태 저장됨';
      }
    } catch (interruptError) {
      status.textContent = '미완료 녹화 · 서버 상태 확인 필요';
      uploadStatus.textContent = '중단 상태 전송 실패';
      showError(`녹화 중단 상태를 서버에 알리지 못했습니다: ${interruptError.message}`);
    } finally {
      resetRecorder();
    }
  }

  async function start() {
    if (!source || starting || recorder) return;
    starting = true;
    setButtons();
    error.hidden = true;
    if (typeof MediaRecorder === 'undefined') {
      starting = false;
      setButtons();
      showError('이 브라우저는 MediaRecorder 녹화를 지원하지 않습니다.');
      return;
    }

    const currentSource = source;
    let currentRecorder = null;
    try {
      const requestedMimeType = preferredMimeType();
      currentRecorder = requestedMimeType
        ? new MediaRecorder(currentSource.stream, { mimeType: requestedMimeType })
        : new MediaRecorder(currentSource.stream);
      const mimeType = currentRecorder.mimeType || requestedMimeType;
      if (!mimeType || !/^video\/(mp4|webm)(;|$)/i.test(mimeType)) {
        throw new Error(`서버 저장을 지원하지 않는 녹화 형식입니다: ${mimeType || '알 수 없음'}`);
      }

      recordingId = await createSession(mimeType, currentSource);
      recordingViewerId = currentSource.viewerId;
      if (source !== currentSource) {
        await fetch(`/api/recordings/${encodeURIComponent(recordingId)}/interrupt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ viewerId: currentSource.viewerId }),
          keepalive: true,
        });
        recordingId = null;
        recordingViewerId = null;
        starting = false;
        setButtons();
        return;
      }

      recorder = currentRecorder;
      startedAt = Date.now();
      nextChunk = 0;
      uploadQueue = Promise.resolve();
      uploadFailed = false;
      interrupted = false;
      interruptRequest = null;
      currentRecorder.addEventListener('dataavailable', (event) => queueChunk(event.data));
      currentRecorder.addEventListener('error', (event) => {
        showError(`녹화 오류: ${event.error?.message || '브라우저 오류'}`);
        interrupt('recorder-error');
      });
      currentRecorder.addEventListener('stop', () => {
        window.clearInterval(timerHandle);
        if (interrupted) finishInterrupted();
        else finishNormally();
      }, { once: true });
      currentRecorder.start(2000);
      status.textContent = '녹화 중';
      uploadStatus.textContent = '업로드 대기';
      timer.textContent = '00:00:00';
      timerHandle = window.setInterval(() => {
        timer.textContent = formatTime((Date.now() - startedAt) / 1000);
      }, 500);
    } catch (startError) {
      if (currentRecorder && currentRecorder.state !== 'inactive') currentRecorder.stop();
      if (recordingId && recordingViewerId) {
        fetch(`/api/recordings/${encodeURIComponent(recordingId)}/interrupt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ viewerId: recordingViewerId }),
          keepalive: true,
        }).catch((interruptError) => showError(`미완료 세션 저장 실패: ${interruptError.message}`));
      }
      recorder = null;
      recordingId = null;
      recordingViewerId = null;
      starting = false;
      status.textContent = '녹화 시작 실패';
      showError(`녹화를 시작하지 못했습니다: ${startError.message}`);
    }
    setButtons();
  }

  function stop() {
    if (!recorder || recorder.state === 'inactive') return;
    status.textContent = '녹화 종료 중…';
    stopButton.disabled = true;
    recorder.stop();
  }

  function interrupt(reason) {
    if (!recordingId || interrupted) return;
    interrupted = true;
    const id = recordingId;
    const viewerId = source?.viewerId;
    status.textContent = reason === 'upload-failed'
      ? '업로드 실패 · 미완료 상태 저장 중…'
      : '연결 중단 · 미완료 상태 저장 중…';
    interruptRequest = fetch(`/api/recordings/${encodeURIComponent(id)}/interrupt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ viewerId }),
      keepalive: true,
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
      return result;
    });
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    else void finishInterrupted();
  }

  function setSource(stream, cameraId, viewerId) {
    if (source && (source.stream !== stream || source.cameraId !== cameraId || source.viewerId !== viewerId)) {
      interrupt('source-changed');
    }
    source = stream && cameraId && viewerId ? { stream, cameraId, viewerId } : null;
    if (!source && recordingId) interrupt('source-lost');
    if (source && !recorder) status.textContent = '시청 연결 후 녹화할 수 있습니다.';
    setButtons();
  }

  startButton.addEventListener('click', start);
  stopButton.addEventListener('click', stop);
  window.addEventListener('pagehide', () => interrupt('page-hidden'));
  window.HomeCamRecording = { setSource, interrupt };
})();
