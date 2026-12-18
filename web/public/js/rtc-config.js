(() => {
  let cachedConfig = null;
  let cachedUntil = 0;

  window.loadHomeCamRtcConfig = async () => {
    if (cachedConfig && Date.now() < cachedUntil) return cachedConfig;

    const response = await fetch('/api/rtc-config', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `ICE 설정을 가져오지 못했습니다 (${response.status}).`);
    if (!Array.isArray(result.iceServers)) throw new Error('서버 ICE 설정 형식이 올바르지 않습니다.');

    cachedConfig = result;
    cachedUntil = result.expiresAt ? Date.parse(result.expiresAt) - 30000 : Date.now() + 300000;
    return cachedConfig;
  };
})();
