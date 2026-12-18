# HomeCam 스크립트 공용 함수. 다른 스크립트에서 source 해서 사용합니다.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERT_DIR="$ROOT_DIR/server/certs"
CERT_FILE="$CERT_DIR/homecam-cert.pem"
KEY_FILE="$CERT_DIR/homecam-key.pem"
ENV_FILE="$ROOT_DIR/.env"

step() { printf '\n==> %s\n' "$1"; }
warn() { printf '경고: %s\n' "$1" >&2; }
fail() { printf '\n[중단] %s\n' "$1" >&2; exit 1; }

# Homebrew로 설치한 CLI가 PATH에 없을 때(Apple Silicon 기본 경로)도 찾습니다.
if ! command -v brew >/dev/null 2>&1; then
  for brew_bin in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    if [[ -x "$brew_bin" ]]; then
      eval "$("$brew_bin" shellenv)"
      break
    fi
  done
fi

# MacPorts(Intel Mac용 대안)가 설치되어 있으면 PATH에 추가합니다.
if ! command -v brew >/dev/null 2>&1 && [[ -x /opt/local/bin/port ]]; then
  export PATH="/opt/local/bin:/opt/local/sbin:$PATH"
fi

# 패키지 관리자: brew 또는 port(MacPorts)
pkg_manager() {
  if command -v brew >/dev/null 2>&1; then echo brew
  elif command -v port >/dev/null 2>&1; then echo port
  fi
}

turn_conf_path() {
  if [[ "$(pkg_manager)" == brew ]]; then
    echo "$(brew --prefix)/etc/turnserver.conf"
  else
    # MacPorts는 /opt/local/etc에 쓰려면 sudo가 필요하므로 홈 폴더에 둡니다.
    mkdir -p "$HOME/.homecam"
    echo "$HOME/.homecam/turnserver.conf"
  fi
}

# Tailscale 앱(App Store/공식 다운로드)은 CLI를 PATH에 넣지 않으므로 앱 내부 실행 파일도 찾습니다.
tailscale_cmd() {
  if command -v tailscale >/dev/null 2>&1; then
    command -v tailscale
  elif [[ -x /Applications/Tailscale.app/Contents/MacOS/Tailscale ]]; then
    echo /Applications/Tailscale.app/Contents/MacOS/Tailscale
  fi
}

# Wi-Fi 인터페이스가 en0이 아닌 Mac도 있어 en0, en1 순서로 찾습니다.
lan_ip() {
  ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true
}

tailscale_ip() {
  local ts
  ts="$(tailscale_cmd)"
  [[ -n "$ts" ]] && "$ts" ip -4 2>/dev/null | head -n1 || true
}

tailscale_dns() {
  local ts name
  ts="$(tailscale_cmd)"
  [[ -n "$ts" ]] || return 0
  name="$("$ts" status --json 2>/dev/null \
    | sed -n 's/.*"DNSName": *"\([^"]*\)".*/\1/p' | head -n1 || true)"
  echo "${name%.}"
}
