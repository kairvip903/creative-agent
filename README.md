# Creative Agent 🎬🎨💻

Agent dùng **Claude Agent SDK** (Python) để viết code, lên ý tưởng & dựng video, tạo ảnh.

## Cấu trúc
- `agent.py`: An, trưởng nhóm (agent chính), điều phối 10 subagent:
  - **coder**: viết, sửa và chạy thử code
  - **video-editor**: viết kịch bản, storyboard, dựng video bằng ffmpeg/moviepy
  - **image-maker**: tạo ảnh bằng code (SVG/Pillow), nâng cấp ảnh, viết prompt cho AI vẽ ảnh
  - **idea-davinci**, **idea-picasso**: lên ý tưởng video và logo mới theo hai phong cách
  - **dev-unix**, **dev-linux**, **dev-algo**: viết script và nêu ý tưởng script
  - **debugger**: tái hiện lỗi, tìm nguyên nhân gốc, sửa và chạy lại để kiểm chứng
  - **researcher**: tra cứu ảnh tham khảo trên web và các diễn đàn thiết kế, kèm link nguồn
- Tool riêng `save_idea` / `list_ideas`: lưu ý tưởng vào `workspace/ideas.md`; `enhance_image`: phóng to và làm nét ảnh
- `workspace/`: nơi chứa mọi file agent tạo ra

## 🐄 Đồng cỏ làm việc 3D
Mỗi agent là một con "claw" (sinh vật khối vuông có càng), làm việc trên lưng bò sữa giữa đồng cỏ mênh mông:

| Nhân viên | Vai trò | Hình dạng |
|---|---|---|
| **An** | Trưởng nhóm (agent chính) | Claw cam cổ điển, đội vương miện vàng, thắt cà vạt |
| **Bảo** | Lập trình viên (`coder`) | Thân đen, mắt xanh lá, càng hình `< >`, màn hình terminal chạy code trên bụng, ký hiệu `</>` `{ }` bay quanh khi làm việc |
| **Vy** | Editor video (`video-editor`) | Thân hồng, đầu là nắp clapperboard đập "cạch" khi làm việc, mắt ống kính, càng cầm cuộn phim quay tròn, dải phim bay vòng |
| **Hoa** | Designer (`image-maker`) | Thân là bức tranh xoáy chuyển động theo phong cách *Đêm đầy sao* của Van Gogh, vương miện hoa hướng dương, cầm cọ vẽ lên giá tranh, bắn hạt màu |
| **Leo** | Ý tưởng video & logo (`idea-davinci`), cảm hứng Leonardo da Vinci | Thân giấy da có phác thảo và chữ viết ngược như gương, mũ nồi đỏ, râu dài, bút lông ngỗng, bánh răng quay, máy bay vỗ cánh bay vòng, sổ tay tự vẽ dần xoắn ốc vàng |
| **Cubi** | Ý tưởng video & logo (`idea-picasso`), cảm hứng Pablo Picasso | Thân ghép mảng màu lập thể + áo sọc Breton, hai mắt lệch nhau, mũi tam giác, các mảnh trên thân tách ra khi làm việc, khối hình học bay quanh |
| **Rich** | Dev script C/Unix (`dev-unix`), cảm hứng Dennis Ritchie | Thân xanh navy, mắt vàng hổ phách kiểu terminal cũ, bảng chữ **C** + `#include`, đường ống pipe có gói dữ liệu chạy qua |
| **Linh** | Dev Linux & git (`dev-linux`), cảm hứng Linus Torvalds | Dáng chim cánh cụt: bụng trắng, mỏ và chân cam, cây git có nhánh rẽ ra rồi merge, commit sáng lần lượt |
| **Knut** | Dev thuật toán (`dev-algo`), cảm hứng Donald Knuth | Thân tím, kính tròn gọng vàng, sách công thức tự lật trang, ký hiệu Σ π O(n) bay quanh |
| **Bọ** | Debug lỗi (`debugger`) | Bọ rùa đỏ chấm đen, vỏ tách đôi lộ cánh khi làm việc, râu, kính lúp, bắt dần những con bọ lỗi bò quanh yên |
| **Tra** | Tra cứu hình ảnh (`researcher`) | Thân xanh ngọc, mắt ống nhòm, chảo vệ tinh quét phát sóng, thẻ ảnh tham khảo bay vòng |

- Đồng cỏ có gió thổi làm cỏ đung đưa, hoa dại, mây trôi, đồi xa và một đàn bò sữa đi lang thang gặm cỏ
- Giao việc: tờ giấy bay từ An sang nhân viên, nhân viên nhảy lên nhận việc
- **Bấm vào con claw nào (hoặc tên trên thanh trên cùng) là nói chuyện riêng với con đó**: camera bay tới, chỉ con đó trả lời
  (mỗi con giữ phiên chat riêng). Bấm **✕ về cả team** hoặc bấm An để giao việc cho cả nhóm như cũ
- 📎 **Gửi file**: bấm 📎 (hoặc kéo thả file vào khung chat). File lưu ở `workspace/uploads/`, đường dẫn tự gắn vào tin nhắn
- ✨ **Nâng cấp ảnh**: trong tab **Sản phẩm**, bấm **✨ HD** cạnh ảnh để phóng to x2 + làm nét (chạy ngay trên server,
  không tốn lượt Claude). Nút 📎 cạnh mỗi file để đính kèm file đó vào tin nhắn tiếp theo

```bash
python server.py --demo   # xem thử giao diện, KHÔNG gọi Claude (miễn phí)
python server.py          # chạy thật với Claude
```
Mở http://localhost:8000

![Đồng cỏ làm việc](office-screenshot.png)

## 🖼️ Tạo ảnh như thật
Claude không tự vẽ được ảnh pixel, nên Hoa (và Leo, Cubi, Vy khi cần) gọi AI vẽ ảnh **FLUX** qua tool `generate_image`:
- **Cloudflare Workers AI** (miễn phí ~100+ ảnh/ngày, ổn định): chạy `sudo bash deploy/install.sh --image-key ten-mien`
  rồi dán Account ID + API Token lấy ở dash.cloudflare.com → Workers AI → Use REST API
- Chưa nhập key thì dùng **Pollinations** (miễn phí, không cần key, có lúc chậm)

Ảnh lưu ở `workspace/images/`. Hoa viết prompt tiếng Anh chi tiết, tạo 2 phương án, tự xem lại rồi sửa prompt nếu chưa đẹp,
cuối cùng làm nét bằng `enhance_image`. Cần file vector (SVG) thì nói rõ "làm file SVG".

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
- Effort: `CREATIVE_EFFORT` (mặc định `medium`) cho cả team; `CODER_EFFORT` (mặc định `max`) cho Bảo, Rich, Linh, Knut, Bọ.
  Gói Pro có giới hạn lượt dùng: nếu hay bị hết lượt, đặt `CODER_EFFORT=high` trong `/etc/creative-agent.env`
- Thêm nhân viên mới: thêm vào `AGENTS` và `PERSONAS` (agent.py), thêm vào `TEAM` trong `static/app.js` (tên, màu; vị trí con bò tự xếp),
  thêm màu thân trong `LOOK` và phần phụ kiện trong hàm `makeClaw`.
