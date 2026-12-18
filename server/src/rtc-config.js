const crypto = require('node:crypto');

const DEFAULT_STUN_URLS = ['stun:stun.l.google.com:19302'];
const TURN_URL_PATTERN = /^turns?:[^\s,]+$/i;
const HOST_PLACEHOLDER = '{host}';
const SAFE_HOST_PATTERN = /^(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*|\[[0-9a-f:.]+\])$/i;

// HOMECAM_TURN_URLS의 {host}를 클라이언트가 접속한 호스트로 바꿉니다.
// 집 LAN의 카메라는 LAN IP로, 외부 시청 기기는 Tailscale IP/MagicDNS 이름으로 TURN에 접근할 수 있습니다.
function resolveTurnHost(url, requestHost) {
  if (!url.includes(HOST_PLACEHOLDER)) return url;
  const host = String(requestHost || '').replace(/\.$/, '');
  if (!SAFE_HOST_PATTERN.test(host)) {
    throw new Error('HOMECAM_TURN_URLS의 {host}를 치환할 수 있는 올바른 접속 호스트가 없습니다.');
  }
  return url.split(HOST_PLACEHOLDER).join(host);
}

function createRtcConfigProvider(options = {}) {
  const env = options.env || process.env;

  return function getRtcConfig(requestContext = {}) {
    const iceTransportPolicy = env.HOMECAM_ICE_TRANSPORT_POLICY || 'all';
    if (!['all', 'relay'].includes(iceTransportPolicy)) {
      throw new Error('HOMECAM_ICE_TRANSPORT_POLICY는 all 또는 relay여야 합니다.');
    }

    const stunUrls = (env.HOMECAM_STUN_URLS || DEFAULT_STUN_URLS.join(','))
      .split(',')
      .map((url) => url.trim())
      .filter(Boolean);
    const turnUrls = (env.HOMECAM_TURN_URLS || '')
      .split(',')
      .map((url) => url.trim())
      .filter(Boolean)
      .map((url) => resolveTurnHost(url, requestContext.host));
    const iceServers = stunUrls.length ? [{ urls: stunUrls }] : [];

    if (turnUrls.length === 0) {
      if (iceTransportPolicy === 'relay') {
        throw new Error('relay 전용 ICE 정책을 사용하려면 HOMECAM_TURN_URLS를 설정해야 합니다.');
      }
      return { iceServers, turnConfigured: false, expiresAt: null, iceTransportPolicy };
    }

    if (!turnUrls.every((url) => TURN_URL_PATTERN.test(url))) {
      throw new Error('HOMECAM_TURN_URLS에는 turn: 또는 turns: URL만 지정할 수 있습니다.');
    }

    const secret = env.HOMECAM_TURN_SECRET;
    if (!secret) {
      throw new Error('TURN URL을 설정했다면 HOMECAM_TURN_SECRET도 설정해야 합니다.');
    }

    const configuredTtl = Number.parseInt(env.HOMECAM_TURN_TTL_SECONDS || '', 10);
    const ttlSeconds = Number.isSafeInteger(configuredTtl)
      ? Math.min(Math.max(configuredTtl, 60), 86400)
      : 600;
    const expiresAtSeconds = Math.floor(Date.now() / 1000) + ttlSeconds;
    const username = `${expiresAtSeconds}:${crypto.randomUUID()}`;
    const credential = crypto
      .createHmac('sha1', secret)
      .update(username)
      .digest('base64');

    iceServers.push({ urls: turnUrls, username, credential });
    return {
      iceServers,
      turnConfigured: true,
      expiresAt: new Date(expiresAtSeconds * 1000).toISOString(),
      iceTransportPolicy,
    };
  };
}

module.exports = { createRtcConfigProvider };
