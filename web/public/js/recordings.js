(() => {
  const list = document.getElementById('recordings-list');
  const errorMessage = document.getElementById('recordings-error');
  const playerPanel = document.getElementById('recording-player');
  const player = document.getElementById('recording-video');
  const playerName = document.getElementById('recording-name');

  function showError(message) {
    errorMessage.textContent = message;
    errorMessage.hidden = false;
  }

  function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '크기 알 수 없음';
    if (bytes < 1024) return `${bytes} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let value = bytes;
    let index = -1;
    do {
      value /= 1024;
      index += 1;
    } while (value >= 1024 && index < units.length - 1);
    return `${value.toFixed(1)} ${units[index]}`;
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '시간 정보 없음' : date.toLocaleString();
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds)) return '시간 정보 없음';
    const total = Math.floor(seconds);
    return `${Math.floor(total / 3600)}:${String(Math.floor(total / 60) % 60).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }

  async function loadRecordings() {
    errorMessage.hidden = true;
    try {
      const response = await fetch('/api/recordings');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
      list.replaceChildren();
      if (!Array.isArray(result.recordings) || result.recordings.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'empty-state';
        empty.textContent = '저장된 녹화가 없습니다.';
        list.append(empty);
        return;
      }
      for (const recording of result.recordings) {
        const row = document.createElement('div');
        row.className = 'recording-row';
        const details = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = formatDate(recording.startTime);
        const end = document.createElement('small');
        end.textContent = `종료 ${formatDate(recording.endTime)} · ${formatDuration(recording.duration)} · ${formatSize(recording.fileSize)}`;
        const camera = document.createElement('small');
        camera.textContent = `카메라 ${recording.cameraId} · Viewer ${recording.viewerId || '이전 녹화'}`;
        const state = document.createElement('small');
        state.className = recording.status === 'completed' ? 'online-label' : 'offline-label';
        state.textContent = recording.status === 'completed' ? '완료' : '미완료 · 업로드된 데이터 보존';
        details.append(title, end, camera, state);
        row.append(details);
        if (recording.status === 'completed') {
          const play = document.createElement('button');
          play.className = 'button-link';
          play.type = 'button';
          play.textContent = '재생';
          play.addEventListener('click', () => {
            player.src = `/api/recordings/${encodeURIComponent(recording.recordingId)}/play`;
            playerName.textContent = `${recording.cameraId} · ${formatDate(recording.startTime)}`;
            playerPanel.hidden = false;
            player.load();
            player.play().catch(() => {});
            playerPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
          row.append(play);
        }
        list.append(row);
      }
    } catch (error) {
      showError(`녹화 목록을 불러오지 못했습니다: ${error.message}`);
    }
  }

  document.getElementById('refresh-recordings').addEventListener('click', loadRecordings);
  window.addEventListener('pagehide', () => {
    player.pause();
    player.removeAttribute('src');
  });
  loadRecordings();
})();
