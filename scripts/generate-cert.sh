#!/usr/bin/env bash
# HomeCam HTTPS 인증서 발급 (web/public/guide.html 4단계)
# LAN IP, Tailscale IP, MagicDNS 이름을 자동으로 찾아 mkcert로 발급합니다.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

command -v mkcert >/dev/null 2>&1 || fail "mkcert가 없습니다. 먼저 설치해 주세요: brew install mkcert (Intel Mac은 sudo port install mkcert)"

names=(localhost 127.0.0.1 ::1)

lan="$(lan_ip)"
if [[ -n "$lan" ]]; then
  names+=("$lan")
else
  warn "LAN IP를 찾지 못했습니다. 집 Wi-Fi 연결을 확인하세요."
fi

ts_ip="$(tailscale_ip)"
ts_dns="$(tailscale_dns)"
[[ -n "$ts_ip" ]] && names+=("$ts_ip")
[[ -n "$ts_dns" ]] && names+=("$ts_dns")
if [[ -z "$ts_ip" || -z "$ts_dns" ]]; then
  warn "Tailscale 주소를 찾지 못했습니다. 외부망 접속은 인증서 오류가 날 수 있습니다."
fi

mkdir -p "$CERT_DIR"

if [[ -f "$CERT_FILE" || -f "$KEY_FILE" ]]; then
  mkdir -p "$CERT_DIR/backup"
  [[ -f "$CERT_FILE" ]] && cp -p "$CERT_FILE" "$CERT_DIR/backup/"
  [[ -f "$KEY_FILE" ]] && cp -p "$KEY_FILE" "$CERT_DIR/backup/"
  echo "기존 인증서를 server/certs/backup/ 에 백업했습니다."
fi

echo "인증서에 넣을 이름: ${names[*]}"
mkcert -cert-file "$CERT_FILE" -key-file "$KEY_FILE" "${names[@]}"
chmod 600 "$KEY_FILE"

cat <<EOF

발급 완료:
  $CERT_FILE
  $KEY_FILE

iPhone에 아직 루트 인증서를 설치하지 않았다면:
  1) 이 파일을 AirDrop 등으로 iPhone에 보내 설치: $(mkcert -CAROOT)/rootCA.pem
  2) 설정 → 일반 → 정보 → 인증서 신뢰 설정에서 신뢰를 켭니다.
루트 인증서는 처음 한 번만 설치하면 되고, 다시 발급해도 그대로 쓸 수 있습니다.
HomeCam 서버(npm start)를 재시작해야 새 인증서가 적용됩니다.
EOF
