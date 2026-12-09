#!/usr/bin/env bash
# Cài "Đồng cỏ làm việc" lên VPS (Ubuntu/Debian). Chạy với quyền root:
#   sudo bash deploy/install.sh                 → truy cập bằng http://IP-VPS:8000
#   sudo bash deploy/install.sh ten-mien.com    → có HTTPS tự động qua Caddy
set -euo pipefail
# Đăng nhập Claude lại:        sudo bash deploy/install.sh --relogin ten-mien
# Nhập key Cloudflare tạo ảnh:  sudo bash deploy/install.sh --image-key ten-mien
RELOGIN=0; IMAGEKEY=0
while [ -n "${1:-}" ]; do
  case "$1" in --relogin) RELOGIN=1; shift ;; --image-key) IMAGEKEY=1; shift ;; *) break ;; esac
done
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
apt-get install -y -qq python3 python3-venv python3-pip ffmpeg fonts-dejavu-core curl unzip >/dev/null

echo "==> Cài công cụ kiểm tra code Luau (luau, luau-compile, luau-analyze) cho dev Roblox"
if ! command -v luau-compile >/dev/null; then
  LTMP=$(mktemp -d)
  if curl -fsSL -m 120 -o "$LTMP/luau.zip" https://github.com/luau-lang/luau/releases/latest/download/luau-ubuntu.zip \
     && unzip -q -o "$LTMP/luau.zip" -d "$LTMP/bin"; then
    install -m 755 "$LTMP"/bin/luau* /usr/local/bin/ && echo "    ✔ Đã cài Luau"
  else
    echo "    ⚠️  Không tải được Luau (bỏ qua — agent vẫn viết code bình thường, chỉ không tự kiểm tra cú pháp)"
  fi
fi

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
  TOKEN=$(head -c 9 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 10)
  umask 077
  printf 'OFFICE_TOKEN=%s\nPORT=8000\n' "$TOKEN" > "$ENV"
fi
# Đăng nhập Claude: API key (trả theo lượt dùng) HOẶC tài khoản Claude Pro/Max có sẵn
if [ "$RELOGIN" = 1 ]; then sed -i '/^ANTHROPIC_API_KEY=/d; /^CLAUDE_CODE_OAUTH_TOKEN=/d' "$ENV"; fi
has_auth() { grep -qE '^(ANTHROPIC_API_KEY|CLAUDE_CODE_OAUTH_TOKEN)=sk-ant-' "$ENV"; }
while ! has_auth; do
  echo
  echo "Agent đăng nhập Claude bằng cách nào?"
  echo "  1) Tài khoản Claude Pro/Max đang có (không tốn thêm tiền, tính vào giới hạn của gói)"
  echo "  2) API key (nạp tiền ở platform.claude.com)"
  read -rp "Chọn 1 hoặc 2: " CHOICE </dev/tty
  sed -i '/^ANTHROPIC_API_KEY=/d; /^CLAUDE_CODE_OAUTH_TOKEN=/d; /^CREATIVE_MODEL=/d' "$ENV"
  if [ "$CHOICE" = "1" ]; then
    CLAUDE_BIN=$(ls "$APP"/.venv/lib/python3*/site-packages/claude_agent_sdk/_bundled/claude | head -1)
    echo
    echo "→ Sắp hiện một đường link claude.ai/oauth/... : copy HẾT link (kể cả phần xuống dòng),"
    echo "  mở bằng Safari, đăng nhập tài khoản Claude Pro, bấm Authorize."
    echo "→ Trang web hiện một mã → copy mã → dán vào dòng 'Paste code here' → bấm Nhập."
    echo "→ Token sẽ được tự động lưu, bạn KHÔNG cần copy token."
    echo
    LOG=/root/.creative-agent-setup.log
    script -q -e -c "sudo -u agent -H '$CLAUDE_BIN' setup-token" "$LOG" </dev/tty || true
    # Lấy token từ log (bỏ mã màu; nối các dòng bị xuống dòng chỉ gồm ký tự token)
    KEY=$(sed 's/\x1b\[[0-9;?]*[a-zA-Z]//g; s/\r//g' "$LOG" | awk '
tok == "" && match($0, /sk-ant-oat[A-Za-z0-9_-]+/) {
  tok = substr($0, RSTART, RLENGTH); rest = substr($0, RSTART + RLENGTH)
  cont = (rest ~ /^[ \t]*$/); next
}
tok != "" && cont {
  line = $0; gsub(/^[ \t]+|[ \t]+$/, "", line)
  if (line ~ /^[A-Za-z0-9_-]+$/) tok = tok line; else cont = 0
}
END { print tok }
')
    : > "$LOG"   # làm rỗng log, không để token nằm lại trong file
    if [ -n "$KEY" ]; then
      echo "    ✔ Đã tự lấy được token (${#KEY} ký tự)"
    else
      read -rsp "Không tự lấy được token. Dán token sk-ant-oat... (sẽ không hiện): " KEY </dev/tty; echo
      KEY=$(echo "$KEY" | tr -d '[:space:]')
    fi
    echo "CLAUDE_CODE_OAUTH_TOKEN=$KEY" >> "$ENV"
  else
    read -rsp "Dán ANTHROPIC_API_KEY (bắt đầu bằng sk-ant-, sẽ không hiện): " KEY </dev/tty; echo
    KEY=$(echo "$KEY" | tr -d '[:space:]')
    echo "ANTHROPIC_API_KEY=$KEY" >> "$ENV"
  fi
  has_auth || echo "❌ Token/key không hợp lệ (phải bắt đầu bằng sk-ant-). Thử lại."
done
echo "    ✔ Đã có thông tin đăng nhập Claude"

# Tạo ảnh như thật: Cloudflare Workers AI (FLUX) — miễn phí, cần Account ID + API Token
if [ "$IMAGEKEY" = 1 ]; then
  sed -i '/^CF_ACCOUNT_ID=/d; /^CF_API_TOKEN=/d' "$ENV"
  echo
  echo "Lấy key Cloudflare (miễn phí) bằng Safari:"
  echo "  1) Vào dash.cloudflare.com → bấm vào tài khoản → menu 'Workers AI' (hoặc 'AI')"
  echo "     → 'Use REST API' → copy 'Account ID'"
  echo "  2) Cùng trang đó bấm 'Create a Workers AI API Token' → 'Create API Token' → copy token"
  read -rp "Dán Account ID: " CFA </dev/tty
  read -rsp "Dán API Token (sẽ không hiện): " CFT </dev/tty; echo
  CFA=$(echo "$CFA" | tr -d '[:space:]'); CFT=$(echo "$CFT" | tr -d '[:space:]')
  if [ -n "$CFA" ] && [ -n "$CFT" ]; then
    printf 'CF_ACCOUNT_ID=%s\nCF_API_TOKEN=%s\n' "$CFA" "$CFT" >> "$ENV"
    if curl -s -m 20 -H "Authorization: Bearer $CFT" https://api.cloudflare.com/client/v4/user/tokens/verify | grep -q '"active"' \
      || curl -s -m 20 -H "Authorization: Bearer $CFT" "https://api.cloudflare.com/client/v4/accounts/$CFA/tokens/verify" | grep -q '"active"'; then
      echo "    ✔ Token Cloudflare hợp lệ"
    else
      echo "    ⚠️  Chưa kiểm tra được token (có thể copy thiếu). Nếu tạo ảnh lỗi, chạy lại với --image-key"
    fi
  else
    echo "    Bỏ qua (thiếu Account ID hoặc token)"
  fi
fi
if grep -q '^CF_API_TOKEN=' "$ENV"; then
  echo "    ✔ Tạo ảnh như thật: Cloudflare Workers AI"
else
  echo "    ℹ️  Tạo ảnh như thật: dùng Pollinations (miễn phí, không cần key, có lúc chậm)."
  echo "       Muốn ổn định hơn: chạy lại script kèm --image-key để nhập key Cloudflare miễn phí."
fi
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
