#!/usr/bin/env bash
# Cài "Đồng cỏ làm việc" lên VPS (Ubuntu/Debian). Chạy với quyền root:
#   sudo bash deploy/install.sh                 → truy cập bằng http://IP-VPS:8000
#   sudo bash deploy/install.sh ten-mien.com    → có HTTPS tự động qua Caddy
set -euo pipefail
DOMAIN="${1:-}"
APP=/opt/creative-agent
SRC="$(cd "$(dirname "$0")/.." && pwd)"

[ "$(id -u)" = 0 ] || { echo "Hãy chạy bằng sudo"; exit 1; }
# Không hiện hộp thoại hỏi han khi cài gói (Ubuntu needrestart)
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a NEEDRESTART_SUSPEND=1

echo "==> Cài gói hệ thống"
apt-get update -qq
apt-get install -y -qq python3 python3-venv python3-pip ffmpeg fonts-dejavu-core curl >/dev/null

echo "==> Tạo user 'agent' (agent chạy lệnh dưới user này, không phải root)"
id agent &>/dev/null || useradd -m -s /bin/bash agent

echo "==> Chép code vào $APP"
mkdir -p "$APP/workspace"
cp -r "$SRC"/agent.py "$SRC"/server.py "$SRC"/requirements.txt "$SRC"/static "$APP"/
python3 -m venv "$APP/.venv"
"$APP/.venv/bin/pip" install -q --upgrade pip
"$APP/.venv/bin/pip" install -q -r "$APP/requirements.txt"
chown -R agent:agent "$APP"

ENV=/etc/creative-agent.env
if [ ! -f "$ENV" ]; then
  echo "==> Cấu hình"
  read -rsp "Dán ANTHROPIC_API_KEY (lấy ở console.anthropic.com, gõ sẽ không hiện): " KEY; echo
  TOKEN=$(head -c 9 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 10)
  umask 077
  printf 'ANTHROPIC_API_KEY=%s\nOFFICE_TOKEN=%s\nPORT=8000\n' "$KEY" "$TOKEN" > "$ENV"
fi
TOKEN=$(grep ^OFFICE_TOKEN= "$ENV" | cut -d= -f2)
# Có tên miền → app chỉ nghe trong VPS, ra ngoài phải qua HTTPS (Caddy)
sed -i '/^HOST=/d' "$ENV"
if [ -n "$DOMAIN" ]; then echo "HOST=127.0.0.1" >> "$ENV"; fi

echo "==> Tạo dịch vụ tự chạy (kể cả khi VPS khởi động lại)"
cat > /etc/systemd/system/creative-agent.service <<UNIT
[Unit]
Description=Dong co lam viec - Creative Agent
After=network-online.target

[Service]
User=agent
WorkingDirectory=$APP
EnvironmentFile=$ENV
ExecStart=$APP/.venv/bin/python server.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now creative-agent
systemctl restart creative-agent

if [ -n "$DOMAIN" ]; then
  echo "==> Cài Caddy để có HTTPS cho $DOMAIN"
  if ! command -v caddy >/dev/null; then
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https gnupg >/dev/null
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq && apt-get install -y -qq caddy >/dev/null
  fi
  printf '%s {\n  reverse_proxy 127.0.0.1:8000\n}\n' "$DOMAIN" > /etc/caddy/Caddyfile
  systemctl reload caddy || systemctl restart caddy
  command -v ufw >/dev/null && ufw allow 80,443/tcp >/dev/null || true
  URL="https://$DOMAIN/?key=$TOKEN"
else
  command -v ufw >/dev/null && ufw allow 8000/tcp >/dev/null || true
  IP=$(curl -s -4 ifconfig.me || hostname -I | awk '{print $1}')
  URL="http://$IP:8000/?key=$TOKEN"
fi

sleep 2
systemctl is-active --quiet creative-agent && echo -e "\n✅ Xong! Mở trên điện thoại:\n   $URL\n" \
  || { echo "❌ Dịch vụ chưa chạy, xem lỗi: journalctl -u creative-agent -n 50"; exit 1; }
