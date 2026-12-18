#!/usr/bin/env bash
# 다른 Mac으로 옮길 HomeCam 압축 파일을 바탕화면에 만듭니다.
# 인증서, 키, 비밀 키(.env), 녹화 파일, node_modules는 넣지 않습니다.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

NAME="$(basename "$ROOT_DIR")"
OUT="$HOME/Desktop/homecam-$(date +%Y%m%d).zip"
rm -f "$OUT"

cd "$(dirname "$ROOT_DIR")"
zip -rq "$OUT" "$NAME" \
  -x "$NAME/.git/*" "$NAME/.idea/*" "$NAME/node_modules/*" \
     "$NAME/.env" "$NAME/server/certs/*.pem" "$NAME/server/certs/backup/*" \
     "$NAME/storage/*" "*.DS_Store"

echo "만들었습니다: $OUT"
echo "이 파일을 AirDrop이나 USB로 새 Mac에 옮기세요. (INSTALL_KR.md 1단계)"
