#!/usr/bin/env bash
# HomeCam 처음 설치 / IP가 바뀐 뒤 재설정 (INSTALL_KR.md 참고)
# 여러 번 실행해도 안전합니다. 기존 TURN 비밀 키는 그대로 유지합니다.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
cd "$ROOT_DIR"

step "1/6 패키지 관리자 확인 (Homebrew 또는 MacPorts)"
PM="$(pkg_manager)"
[[ -n "$PM" ]] \
  || fail "Homebrew도 MacPorts도 없습니다. 설명서(INSTALL_KR.md) 2단계를 먼저 진행해 주세요."
echo "  패키지 관리자: $PM"

step "2/6 필요한 프로그램 설치 (Node.js, mkcert, coturn)"
install_if_missing() {
  local cmd="$1" pkg="$2"
  if command -v "$cmd" >/dev/null 2>&1; then
    echo "  $pkg: 이미 설치됨"
  elif [[ "$PM" == brew ]]; then
    brew install "$pkg"
  elif [[ "$pkg" == coturn ]]; then
    fail "MacPorts에는 coturn이 없습니다. coturn을 소스에서 먼저 빌드해 주세요. (INSTALL_KR.md의 Intel Mac 안내 참고)"
  else
    sudo port install "$pkg"
  fi
}
install_if_missing node node
install_if_missing mkcert mkcert
install_if_missing turnserver coturn

# npm start가 사용하는 --env-file-if-exists는 Node.js 22.9 이상에서 지원됩니다.
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=9)?0:1)' \
  || fail "Node.js $(node -v)는 너무 오래되었습니다. 'brew upgrade node' 후 다시 실행해 주세요."
echo "  Node.js: $(node -v)"

step "3/6 Tailscale과 네트워크 주소 확인"
[[ -n "$(tailscale_cmd)" ]] \
  || fail "Tailscale이 없습니다. 설명서 3단계대로 Tailscale 앱을 설치하고 로그인해 주세요."
LAN_IP="$(lan_ip)"
TS_IP="$(tailscale_ip)"
TS_DNS="$(tailscale_dns)"
[[ -n "$LAN_IP" ]] || fail "집 Wi-Fi(LAN) 주소를 찾지 못했습니다. Wi-Fi에 연결한 뒤 다시 실행해 주세요."
[[ -n "$TS_IP" ]] || fail "Tailscale 주소를 찾지 못했습니다. Tailscale 앱에 로그인하고 연결(Connected) 상태인지 확인해 주세요."
echo "  집 Wi-Fi 주소 : $LAN_IP"
echo "  Tailscale 주소: $TS_IP"
echo "  Tailscale 이름: ${TS_DNS:-(없음)}"

step "4/6 HomeCam 패키지 설치"
npm install --no-fund --no-audit

step "5/6 HTTPS 인증서 준비"
echo "  Mac 로그인 암호를 물어보면 입력해 주세요. (mkcert 루트 인증서를 이 Mac에 등록합니다)"
# SSH로 접속한 경우 화면 승인을 받을 수 없어 이 단계가 실패합니다. iPhone 접속에는 필요 없으므로 계속 진행합니다.
mkcert -install || warn "이 Mac에 루트 인증서를 등록하지 못했습니다(SSH 접속에서는 정상). iPhone 접속에는 영향이 없습니다."
bash "$ROOT_DIR/scripts/generate-cert.sh"

step "6/6 TURN 서버(coturn) 설정"
SECRET=""
if [[ -f "$ENV_FILE" ]]; then
  SECRET="$(sed -n 's/^HOMECAM_TURN_SECRET=//p' "$ENV_FILE" | head -n1)"
fi
if [[ -z "$SECRET" ]]; then
  SECRET="$(openssl rand -hex 32)"
  echo "  새 비밀 키를 만들었습니다."
else
  echo "  기존 비밀 키를 그대로 사용합니다."
fi

TURN_CONF="$(turn_conf_path)"
if [[ -f "$TURN_CONF" ]] && ! grep -q '^realm=homecam$' "$TURN_CONF"; then
  cp -p "$TURN_CONF" "$TURN_CONF.bak.$(date +%Y%m%d%H%M%S)"
  echo "  기존 coturn 설정을 백업했습니다: $TURN_CONF.bak.*"
fi

umask 077
cat > "$TURN_CONF" <<EOF
listening-port=3478
listening-ip=$LAN_IP
listening-ip=$TS_IP
relay-ip=$LAN_IP
min-port=49160
max-port=49200
fingerprint
lt-cred-mech
use-auth-secret
static-auth-secret=$SECRET
realm=homecam
EOF
echo "  coturn 설정: $TURN_CONF"

# .env의 다른 설정은 유지하고 TURN 관련 값만 새로 씁니다.
OTHER_ENV=""
[[ -f "$ENV_FILE" ]] && OTHER_ENV="$(grep -v '^HOMECAM_TURN_' "$ENV_FILE" || true)"
{
  [[ -n "$OTHER_ENV" ]] && echo "$OTHER_ENV"
  echo "HOMECAM_TURN_URLS=turn:{host}:3478?transport=udp,turn:{host}:3478?transport=tcp"
  echo "HOMECAM_TURN_SECRET=$SECRET"
  echo "HOMECAM_TURN_TTL_SECONDS=600"
} > "$ENV_FILE"
echo "  HomeCam 설정: $ENV_FILE"

CAROOT="$(mkcert -CAROOT)"
cat <<EOF

========================================
 설치 완료!
========================================
다음 순서:
 1) iPhone마다 루트 인증서를 설치하고 신뢰를 켭니다. (설명서 5단계)
    파일: $CAROOT/rootCA.pem
    (지금 Finder 창으로 열어 드립니다. AirDrop으로 iPhone에 보내세요)
 2) 실행:  bash scripts/start-all.sh
 3) 접속 주소
    카메라 iPhone (집 Wi-Fi): https://$LAN_IP:3443/camera.html
    시청 기기 (Tailscale)   : https://$TS_IP:3443/viewer.html
EOF
[[ -n "$TS_DNS" ]] && echo "                              https://$TS_DNS:3443/viewer.html"

open "$CAROOT" 2>/dev/null || true
