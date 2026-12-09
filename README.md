# Creative Agent 🎬🎨💻

Agent dùng **Claude Agent SDK** (Python) để viết code, lên ý tưởng & dựng video, tạo ảnh.

## Cấu trúc
- `agent.py`: agent chính (chat liên tục trong terminal), gồm 3 subagent:
  - **coder**: viết, sửa và chạy thử code
  - **video-editor**: viết kịch bản, storyboard, dựng video bằng ffmpeg/moviepy
  - **image-maker**: tạo ảnh bằng code (SVG/Pillow) và viết prompt cho Midjourney/DALL·E/SD
- Tool riêng `save_idea` / `list_ideas`: lưu ý tưởng vào `workspace/ideas.md`
- `workspace/`: nơi chứa mọi file agent tạo ra

## 🐄 Đồng cỏ làm việc 3D
Mỗi agent là một con "claw" (sinh vật khối vuông có càng), làm việc trên lưng bò sữa giữa đồng cỏ mênh mông:

| Nhân viên | Vai trò | Hình dạng |
|---|---|---|
| **An** | Trưởng nhóm (agent chính) | Claw cam cổ điển, đội vương miện vàng, thắt cà vạt |
| **Bảo** | Lập trình viên (`coder`) | Thân đen, mắt xanh lá, càng hình `< >`, màn hình terminal chạy code trên bụng, ký hiệu `</>` `{ }` bay quanh khi làm việc |
| **Vy** | Editor video (`video-editor`) | Thân hồng, đầu là nắp clapperboard đập "cạch" khi làm việc, mắt ống kính, càng cầm cuộn phim quay tròn, dải phim bay vòng |
| **Hoa** | Designer (`image-maker`) | Thân là bức tranh xoáy chuyển động theo phong cách *Đêm đầy sao* của Van Gogh, vương miện hoa hướng dương, cầm cọ vẽ lên giá tranh, bắn hạt màu |

- Đồng cỏ có gió thổi làm cỏ đung đưa, hoa dại, mây trôi, đồi xa và một đàn bò sữa đi lang thang gặm cỏ
- Giao việc: tờ giấy bay từ An sang nhân viên, nhân viên nhảy lên nhận việc
- Bấm vào nhân viên (hoặc con bò của họ) để xem nhật ký riêng; tab **Sản phẩm** xem ảnh/video đã tạo

```bash
python server.py --demo   # xem thử giao diện, KHÔNG gọi Claude (miễn phí)
python server.py          # chạy thật với Claude
```
Mở http://localhost:8000

![Đồng cỏ làm việc](office-screenshot.png)

## 📱 Chạy trên điện thoại
Server chạy trên máy tính, điện thoại mở bằng trình duyệt (Safari/Chrome):
1. Máy tính và điện thoại **cùng một mạng Wi-Fi**
2. Trên máy tính chạy: `python server.py --lan` (hoặc `python server.py --demo --lan` để thử)
3. Server in ra link kiểu `http://192.168.1.23:8000/?key=AbC123xy`, mở link đó trên điện thoại
   - `key` là mã bảo vệ, đổi mỗi lần khởi động. Đặt cố định bằng `OFFICE_TOKEN=matkhau python server.py --lan`
   - Không có key đúng thì không điều khiển được agent và không xem được file
4. Mẹo: trong Safari bấm **Chia sẻ → Thêm vào MH chính** để có icon như app

Không vào được? Kiểm tra tường lửa máy tính cho phép cổng 8000 (Windows sẽ hỏi lần đầu, chọn *Allow*).
⚠️ Đừng mở cổng ra Internet công cộng: agent có quyền chạy lệnh trên máy tính của bạn.

## ☁️ Chạy trên VPS (không cần máy tính, chỉ cần điện thoại)
1. Trên điện thoại cài app SSH (**Termius**, có cả iOS và Android), đăng nhập vào VPS
2. Đưa code lên VPS (ví dụ `git clone <link-repo>`), rồi chạy:
   ```bash
   cd creative-agent
   sudo bash deploy/install.sh              # dùng http://IP-VPS:8000
   sudo bash deploy/install.sh ten-mien.com # nếu có tên miền: tự có HTTPS
   ```
3. Script hỏi `ANTHROPIC_API_KEY` (tạo ở console.anthropic.com → API Keys), cài đặt xong sẽ in link kèm `?key=...`
4. Mở link đó trên điện thoại. Agent chạy 24/7 trên VPS, tự bật lại khi VPS khởi động lại

Quản lý: `systemctl status creative-agent` · xem log: `journalctl -u creative-agent -f`
· đổi key/mật khẩu: sửa `/etc/creative-agent.env` rồi `systemctl restart creative-agent`
· cập nhật code: `git pull` rồi chạy lại `sudo bash deploy/install.sh`

## Cài đặt
```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt   # gồm cả fastapi, uvicorn
# cần cài ffmpeg (macOS: brew install ffmpeg | Ubuntu: sudo apt install ffmpeg)
```

Đăng nhập: `ant auth login`, hoặc `export ANTHROPIC_API_KEY=sk-ant-...`

## Chạy bản terminal (không 3D)
```bash
python agent.py
```
Ví dụ:
- `Lên 5 ý tưởng video TikTok 30s về quán cà phê`
- `Cắt video input.mp4 từ giây 5 đến 20, chuyển sang 9:16, thêm chữ "Sale 50%"`
- `Tạo thumbnail YouTube 1280x720 chủ đề "Học Python trong 10 phút"`
- `Viết script Python đổi tên hàng loạt ảnh theo ngày chụp`

## Tuỳ chỉnh
- Đổi model: biến `MODEL` (mặc định `claude-opus-5-5`)
- Giới hạn chi phí mỗi lượt: `max_budget_usd`
- `permission_mode="acceptEdits"` + `Bash` trong `allowed_tools` cho phép agent tự chạy lệnh
  không cần hỏi. Muốn được hỏi trước mỗi lệnh thì bỏ `"Bash"` khỏi `allowed_tools`.
- Thêm nhân viên mới: thêm vào `AGENTS` (agent.py), thêm vào `TEAM` trong `static/app.js` (tên, màu, vị trí con bò), rồi thêm phần hình dạng trong hàm `makeClaw`.
