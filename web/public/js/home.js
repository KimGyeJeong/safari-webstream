(() => {
  const status = document.getElementById('health-status');
  const dot = document.getElementById('health-dot');
  fetch('/api/health')
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then((result) => {
      status.textContent = result.status === 'ok' ? '서버 온라인' : '서버 상태 확인 필요';
      dot.classList.toggle('is-offline', result.status !== 'ok');
    })
    .catch((error) => {
      status.textContent = '서버 연결 실패';
      dot.classList.add('is-offline');
      console.error('서버 상태를 확인하지 못했습니다:', error);
    });
})();
