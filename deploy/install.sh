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
# Dọn nguồn Caddy hỏng từ lần cài dở trước (nếu Caddy chưa được cài thật)
command -v caddy >/dev/null || rm -f /etc/apt/sources.list.d/caddy-stable.list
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
  read -rsp "Dán ANTHROPIC_API_KEY (lấy ở platform.claude.com, gõ sẽ không hiện): " KEY </dev/tty; echo
  TOKEN=$(head -c 9 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 10)
  umask 077
  printf 'ANTHROPIC_API_KEY=%s\nOFFICE_TOKEN=%s\nPORT=8000\n' "$KEY" "$TOKEN" > "$ENV"
fi
# Key bị trống (vd lỡ bấm Enter) → hỏi lại cho tới khi có key hợp lệ
while ! grep -q '^ANTHROPIC_API_KEY=sk-ant-' "$ENV"; do
  read -rsp "API key trống hoặc sai. Dán ANTHROPIC_API_KEY (bắt đầu bằng sk-ant-): " KEY </dev/tty; echo
  KEY=$(echo "$KEY" | tr -d '[:space:]')
  sed -i '/^ANTHROPIC_API_KEY=/d' "$ENV"; echo "ANTHROPIC_API_KEY=$KEY" >> "$ENV"
done
echo "    ✔ Đã có API key"
TOKEN=$(grep ^OFFICE_TOKEN= "$ENV" | cut -d= -f2)

# Chọn cổng trống (VPS có thể đang chạy app khác ở 8000)
systemctl stop creative-agent 2>/dev/null || true
PORT=$(grep ^PORT= "$ENV" | cut -d= -f2); PORT=${PORT:-8000}
while ss -ltnH "( sport = :$PORT )" | grep -q .; do PORT=$((PORT + 1)); done
sed -i '/^PORT=/d' "$ENV"; echo "PORT=$PORT" >> "$ENV"
echo "    App dùng cổng $PORT"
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

if [ -n "$DOMAIN" ] && systemctl is-active --quiet nginx; then
  echo "==> VPS đã có nginx: thêm cấu hình riêng cho $DOMAIN (không đụng các trang khác)"
  systemctl disable --now caddy 2>/dev/null || true
  cat > /etc/nginx/sites-available/creative-agent <<NGX
server {
    listen 80;
    server_name $DOMAIN;
    client_max_body_size 50m;
    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_read_timeout 3600s;
    }
}
NGX
  ln -sf /etc/nginx/sites-available/creative-agent /etc/nginx/sites-enabled/creative-agent
  nginx -t && systemctl reload nginx
  echo "==> Xin chứng chỉ HTTPS miễn phí (Let's Encrypt)"
  apt-get install -y -qq certbot python3-certbot-nginx >/dev/null
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect \
    || echo "⚠️  Chưa lấy được HTTPS — kiểm tra DNS của $DOMAIN đã trỏ về IP VPS chưa, rồi chạy lại script"
  command -v ufw >/dev/null && ufw allow 80,443/tcp >/dev/null || true
  URL="https://$DOMAIN/?key=$TOKEN"
elif [ -n "$DOMAIN" ]; then
  echo "==> Cài Caddy để có HTTPS cho $DOMAIN"
  if ! command -v caddy >/dev/null; then
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https gnupg >/dev/null
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq && apt-get install -y -qq caddy >/dev/null
  fi
  printf '%s {\n  reverse_proxy 127.0.0.1:%s\n}\n' "$DOMAIN" "$PORT" > /etc/caddy/Caddyfile
  systemctl reload caddy || systemctl restart caddy
  command -v ufw >/dev/null && ufw allow 80,443/tcp >/dev/null || true
  URL="https://$DOMAIN/?key=$TOKEN"
else
  command -v ufw >/dev/null && ufw allow "$PORT"/tcp >/dev/null || true
  IP=$(curl -s -4 ifconfig.me || hostname -I | awk '{print $1}')
  URL="http://$IP:$PORT/?key=$TOKEN"
fi

sleep 3
systemctl is-active --quiet creative-agent && echo -e "\n✅ Xong! Mở trên điện thoại:\n   $URL\n" \
  || { echo "❌ Dịch vụ chưa chạy, xem lỗi: journalctl -u creative-agent -n 50"; exit 1; }
