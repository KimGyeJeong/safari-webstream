#!/usr/bin/env bash
# coturn과 HomeCam 서버를 함께 실행합니다. Ctrl+C로 둘 다 종료됩니다.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
cd "$ROOT_DIR"

TURN_CONF="$(turn_conf_path)"
[[ -f "$TURN_CONF" && -f "$ENV_FILE" && -f "$CERT_FILE" ]] \
  || fail "아직 설정이 안 되어 있습니다. 먼저 'bash scripts/setup.sh'를 실행해 주세요."

LAN_IP="$(lan_ip)"
TS_IP="$(tailscale_ip)"
if [[ -n "$LAN_IP" ]] && ! grep -q "^relay-ip=$LAN_IP$" "$TURN_CONF"; then
  fail "집 Wi-Fi 주소가 바뀌었습니다($LAN_IP). 'bash scripts/setup.sh'를 다시 실행한 뒤 시작해 주세요."
fi
if [[ -n "$TS_IP" ]] && ! grep -q "^listening-ip=$TS_IP$" "$TURN_CONF"; then
  fail "Tailscale 주소가 바뀌었습니다($TS_IP). 'bash scripts/setup.sh'를 다시 실행한 뒤 시작해 주세요."
fi

TURN_PID=""
if pgrep -x turnserver >/dev/null 2>&1; then
  echo "coturn이 이미 실행 중이라 그대로 사용합니다."
else
  TURN_LOG="${TMPDIR:-/tmp}/homecam-turnserver.log"
  turnserver -c "$TURN_CONF" -v > "$TURN_LOG" 2>&1 &
  TURN_PID=$!
  trap '[[ -n "$TURN_PID" ]] && kill "$TURN_PID" 2>/dev/null; echo; echo "HomeCam과 coturn을 종료했습니다."' EXIT
  sleep 1
  kill -0 "$TURN_PID" 2>/dev/null || fail "coturn을 시작하지 못했습니다. 로그: $TURN_LOG"
  echo "coturn 실행됨 (로그: $TURN_LOG)"
fi

echo "HomeCam을 시작합니다. 종료하려면 이 창에서 Ctrl+C를 누르세요."
# 실행 중에는 Mac이 유휴 잠자기에 들어가지 않게 합니다. (덮개를 닫으면 잠들 수 있습니다)
caffeinate -i node --env-file-if-exists=.env server/src/server.js
