"""Đồng cỏ 3D cho Creative Agent.

Chạy:   python server.py          (dùng Claude thật — cần đăng nhập / API key)
        python server.py --demo   (chạy thử giao diện, không gọi Claude)
        thêm --lan                (cho điện thoại cùng Wi-Fi truy cập, có mã bảo vệ)
Rồi mở http://localhost:8000
"""

import asyncio
import os
import re
import secrets
import socket
import sys
import time
from pathlib import Path

from fastapi import FastAPI, File, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from claude_agent_sdk import (
    AssistantMessage,
    ClaudeSDKClient,
    ResultMessage,
    StreamEvent,
    TextBlock,
    ToolResultBlock,
    ToolUseBlock,
    UserMessage,
)

from agent import (AGENTS, MENTION, PERSONAS, WORKSPACE, build_options, enhance_image_file, expand_mentions,
                   log_chat, resolve_name)

ROOT = Path(__file__).parent
UPLOADS = WORKSPACE / "uploads"
UPLOADS.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD = 50 * 1024 * 1024  # 50 MB
DEMO = "--demo" in sys.argv
LAN = "--lan" in sys.argv
CLOUD = "PORT" in os.environ  # các dịch vụ cloud (Render, Railway...) tự đặt biến PORT
# Khi mở ra ngoài (LAN / cloud), bắt buộc có mã truy cập — agent có quyền chạy lệnh!
TOKEN = os.environ.get("OFFICE_TOKEN") or (secrets.token_urlsafe(6) if (LAN or CLOUD) else "")

app = FastAPI()


@app.middleware("http")
async def require_key(request: Request, call_next):
    p = request.url.path
    if TOKEN and (p.startswith("/files") or p.startswith("/api")) and request.query_params.get("key") != TOKEN:
        return PlainTextResponse("Sai mã truy cập", status_code=403)
    return await call_next(request)


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
app.mount("/files", StaticFiles(directory=WORKSPACE), name="files")

TOOL_LABELS = {
    "Read": "📖 Đọc file", "Write": "📝 Viết file", "Edit": "✏️ Sửa file",
    "Bash": "⌨️ Chạy lệnh", "Glob": "🔎 Tìm file", "Grep": "🔎 Tìm trong code",
    "WebSearch": "🌐 Tra web", "WebFetch": "🌐 Đọc web",
    "mcp__notebook__save_idea": "💡 Lưu ý tưởng", "mcp__notebook__list_ideas": "📒 Xem sổ ý tưởng",
    "mcp__notebook__enhance_image": "✨ Nâng cấp ảnh",
    "mcp__notebook__read_team_messages": "📨 Đọc tin của team",
    "mcp__notebook__generate_image": "🖼️ Đang tạo ảnh AI",
}


@app.get("/")
async def index():
    return FileResponse(ROOT / "static" / "index.html")


def list_files() -> list[dict]:
    files = [p for p in WORKSPACE.rglob("*") if p.is_file() and not p.name.startswith(".")]
    files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return [{"path": p.relative_to(WORKSPACE).as_posix(), "size": p.stat().st_size} for p in files[:40]]


@app.get("/api/files")
async def api_files():
    return {"files": list_files()}


def safe_name(name: str) -> str:
    stem, dot, ext = Path(name or "file").name.rpartition(".")
    if not dot:
        stem, ext = ext, ""
    stem = re.sub(r"[^\w\-]+", "-", stem, flags=re.UNICODE).strip("-")[:60] or "file"
    ext = re.sub(r"[^\w]", "", ext)[:10]
    return f"{stem}-{int(time.time())}" + (f".{ext}" if ext else "")


@app.post("/api/upload")
async def api_upload(file: UploadFile = File(...)):
    dest = UPLOADS / safe_name(file.filename)
    size = 0
    with dest.open("wb") as f:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_UPLOAD:
                f.close()
                dest.unlink(missing_ok=True)
                return JSONResponse({"error": "File quá lớn (tối đa 50MB)"}, status_code=413)
            f.write(chunk)
    return {"path": dest.relative_to(WORKSPACE).as_posix(), "size": size}


@app.post("/api/enhance")
async def api_enhance(request: Request):
    data = await request.json()
    try:
        out = await asyncio.to_thread(enhance_image_file, data.get("path", ""), int(data.get("scale") or 2))
    except Exception as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    return {"path": out, "files": list_files()}


@app.get("/api/code")
async def api_code(path: str = ""):
    """Trả nội dung file text (luau, lua, py, js, html, css, md, json, txt...) để hiện trong code viewer."""
    root = WORKSPACE.resolve()
    target = (root / path).resolve()
    if root not in target.parents or not target.is_file():
        return PlainTextResponse("Không thấy file", status_code=404)
    ext = target.suffix.lower()
    TEXT_EXTS = {".luau", ".lua", ".py", ".js", ".ts", ".tsx", ".jsx", ".html", ".css", ".md", ".json", ".txt",
                 ".toml", ".yaml", ".yml", ".cfg", ".ini", ".sh", ".bat", ".xml", ".svg"}
    if ext not in TEXT_EXTS and target.stat().st_size > 500_000:
        return PlainTextResponse("File quá lớn hoặc không phải text", status_code=400)
    try:
        text = target.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        return PlainTextResponse("Không đọc được file", status_code=400)
    return PlainTextResponse(text)


async def run_claude(ws: WebSocket, client: ClaudeSDKClient, prompt: str, me: str = "manager") -> None:
    """me='manager' → cả team; me='<agent>' → chỉ con đó trả lời trực tiếp."""
    send = ws.send_json
    owner: dict[str, str] = {}  # id của lệnh giao việc (Agent tool) -> tên nhân viên

    await send({"type": "status", "agent": me, "state": "thinking"})
    await client.query(prompt)
    async for msg in client.receive_response():
        if isinstance(msg, StreamEvent):  # chữ đang được gõ ra → hiện dần trên giao diện
            ev = msg.event
            if ev.get("type") == "content_block_delta" and ev.get("delta", {}).get("type") == "text_delta":
                who = owner.get(msg.parent_tool_use_id or "", me)
                await send({"type": "stream", "agent": who, "text": ev["delta"].get("text", "")})
        elif isinstance(msg, AssistantMessage):
            who = owner.get(msg.parent_tool_use_id or "", me)
            for b in msg.content:
                if isinstance(b, TextBlock) and b.text.strip():
                    log_chat(who, b.text)
                    await send({"type": "say", "agent": who, "text": b.text})
                elif isinstance(b, ToolUseBlock) and b.name.endswith("read_team_messages"):
                    src = resolve_name(b.input.get("name") or "")  # tờ giấy bay từ con được đọc sang con đang đọc
                    if src and src != who:
                        await send({"type": "handoff", "from": src, "to": who, "task": "📨 Cho đọc tin nhắn"})
                    await send({"type": "status", "agent": who, "state": "working", "tool": TOOL_LABELS[b.name]})
                elif isinstance(b, ToolUseBlock):
                    target = b.input.get("subagent_type") if b.name in ("Agent", "Task") else None
                    if target in AGENTS:
                        owner[b.id] = target
                        await send({"type": "handoff", "from": who, "to": target,
                                    "task": b.input.get("description") or b.input.get("prompt", "")[:120]})
                        await send({"type": "status", "agent": target, "state": "working", "tool": "📥 Nhận việc"})
                        await send({"type": "status", "agent": who, "state": "waiting"})
                    else:
                        await send({"type": "status", "agent": who, "state": "working",
                                    "tool": TOOL_LABELS.get(b.name, f"🔧 {b.name}")})
        elif isinstance(msg, UserMessage) and isinstance(msg.content, list):
            for b in msg.content:
                if isinstance(b, ToolResultBlock) and b.tool_use_id in owner:
                    agent = owner[b.tool_use_id]
                    await send({"type": "handoff", "from": agent, "to": me, "task": "Báo cáo kết quả"})
                    await send({"type": "status", "agent": agent, "state": "idle"})
                    await send({"type": "status", "agent": me, "state": "thinking"})
        elif isinstance(msg, ResultMessage):
            await send({"type": "status", "agent": me, "state": "idle"})
            await send({"type": "done", "ok": not msg.is_error, "cost": msg.total_cost_usd,
                        "turns": msg.num_turns, "detail": msg.subtype})
    await send({"type": "files", "files": list_files()})


DEMO_KEYWORDS = {
    "idea-davinci": ["logo", "ý tưởng", "concept", "video"],
    "idea-picasso": ["logo", "ý tưởng", "độc", "lạ"],
    "video-editor": ["video", "clip", "tiktok", "reel", "dựng"],
    "image-maker": ["ảnh", "hình", "thumbnail", "poster", "banner", "nâng cấp"],
    "researcher": ["tham khảo", "tra", "xu hướng", "trend", "đẹp"],
    "luau-logic": ["roblox", "luau", "game", "datastore", "remote", "hệ thống"],
    "luau-gui": ["gui", "giao diện", "menu", "hud", "shop", "nút"],
    "web-dev": ["web", "html", "css", "react", "api", "landing"],
    "debugger": ["lỗi", "bug", "debug", "error", "sửa"],
}
DEMO_LINES = {
    "idea-davinci": [("📝 Viết file", "Phác logo theo tỉ lệ vàng: vòng tròn + xoắn ốc, mực nâu trên giấy cũ 📜"),
                     ("💡 Lưu ý tưởng", "Video: mở bằng cận cảnh bản phác, nét vẽ tự hiện ra rồi thành sản phẩm thật.")],
    "idea-picasso": [("📝 Viết file", "3 phương án logo lập thể: mặt nhìn nghiêng + nhìn thẳng trong cùng 1 hình 🔷"),
                     ("💡 Lưu ý tưởng", "Video: cắt dựng ghép mảnh, mỗi cảnh một góc máy bất ngờ.")],
    "video-editor": [("💡 Lưu ý tưởng", "Hook 3s đầu: cận cảnh ly cà phê rót chậm, chữ to 'Bạn đã thử chưa?'"),
                     ("⌨️ Chạy lệnh", "ffmpeg -i input.mp4 -vf scale=1080:1920 ... xong bản 9:16!")],
    "image-maker": [("📝 Viết file", "Đang vẽ thumbnail 1280x720, nền gradient cam-tím, chữ trắng viền đen."),
                    ("✨ Nâng cấp ảnh", "Đã xuất thumbnail.svg + bản HD vào workspace 🎨")],
    "researcher": [("🌐 Tra web", "Đang lướt Behance, Dribbble, Reddit r/logodesign tìm xu hướng 2026…"),
                   ("📝 Viết file", "Báo cáo tham khảo: 6 link nguồn, bảng màu #1B1F3B #F4C542 #FF5D8F.")],
    "luau-logic": [("📝 Viết file", "Viết ShopService.server.luau: kiểm tra tiền trên server, rate limit RemoteEvent 🛡️"),
                   ("⌨️ Chạy lệnh", "luau-compile ok ✅ — đặt file vào ServerScriptService, tạo RemoteEvent 'BuyItem'.")],
    "luau-gui": [("📝 Viết file", "Dựng ShopGui bằng Scale + UICorner + UIStroke, nút to cho điện thoại 📱"),
                 ("⌨️ Chạy lệnh", "Thêm Tween mở/đóng menu 0.25s, gọi BuyItem:FireServer() khi bấm mua ✨")],
    "web-dev": [("📝 Viết file", "Landing page HTML/CSS thuần, mobile-first, ảnh nén WebP 🌐"),
                ("⌨️ Chạy lệnh", "python3 -m http.server → mở thử ổn trên màn hình 390px ✅")],
    "debugger": [("⌨️ Chạy lệnh", "Tái hiện lỗi: attempt to index nil with 'Humanoid' ở dòng 42."),
                 ("✏️ Sửa file", "Nguyên nhân: nhân vật chưa load xong. Thêm WaitForChild + CharacterAdded: hết lỗi 🐞✅")],
}


def demo_svg() -> None:
    (WORKSPACE / "demo-thumbnail.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><defs><linearGradient id="g" x1="0" x2="1">'
        '<stop offset="0" stop-color="#ff8a3d"/><stop offset="1" stop-color="#7b3dff"/></linearGradient></defs>'
        '<rect width="1280" height="720" fill="url(#g)"/><text x="640" y="380" font-size="96" font-family="sans-serif" '
        'font-weight="bold" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle">DEMO THUMBNAIL</text></svg>',
        encoding="utf-8")


async def demo_stream(ws: WebSocket, agent: str, text: str) -> None:
    """Giả lập chữ hiện dần như khi Claude đang gõ."""
    for i in range(0, len(text), 6):
        await ws.send_json({"type": "stream", "agent": agent, "text": text[i:i + 6]})
        await asyncio.sleep(0.04)
    log_chat(agent, text)
    await ws.send_json({"type": "say", "agent": agent, "text": text})


async def run_demo(ws: WebSocket, prompt: str, me: str = "manager") -> None:
    """Kịch bản giả lập để xem giao diện mà không tốn tiền gọi Claude."""
    send, p = ws.send_json, prompt.lower()
    wait = asyncio.sleep

    if me != "manager":  # nói chuyện trực tiếp với 1 con
        name = PERSONAS[me][0]
        await send({"type": "status", "agent": me, "state": "thinking"}); await wait(1.2)
        read = [k for k in dict.fromkeys(resolve_name(m) for m in MENTION.findall(prompt)) if k and k != me]
        if read:
            names = ", ".join("An" if k == "manager" else PERSONAS[k][0] for k in read)
            await demo_stream(ws, me, f"📨 Đã đọc tin nhắn của {names}. Mình góp ý tiếp theo hướng đó nhé!")
            await send({"type": "status", "agent": me, "state": "idle"})
            await send({"type": "done", "ok": True, "cost": 0, "turns": 0, "detail": "demo"})
            return
        await demo_stream(ws, me, f"{name} đây! Sếp gọi riêng mình à? Để mình lo việc này 💪")
        for tool, text in DEMO_LINES[me]:
            await send({"type": "status", "agent": me, "state": "working", "tool": tool}); await wait(1.5)
            await demo_stream(ws, me, text); await wait(0.5)
        if me == "image-maker":
            demo_svg()
        await send({"type": "status", "agent": me, "state": "idle"})
        await send({"type": "done", "ok": True, "cost": 0, "turns": 0, "detail": "demo"})
        await send({"type": "files", "files": list_files()})
        return

    picks = [a for a, kws in DEMO_KEYWORDS.items() if any(k in p for k in kws)][:4] \
        or ["idea-davinci", "idea-picasso", "image-maker"]

    await send({"type": "status", "agent": "manager", "state": "thinking"}); await wait(1.5)
    names = ", ".join(PERSONAS[a][0] for a in picks)
    await demo_stream(ws, "manager", f"Ok sếp! Mình chia việc cho {names} nhé.")
    for a in picks:
        await wait(0.8)
        await send({"type": "handoff", "from": "manager", "to": a, "task": prompt[:80]})
        await send({"type": "status", "agent": a, "state": "working", "tool": "📥 Nhận việc"})
    await send({"type": "status", "agent": "manager", "state": "waiting"})

    for step in range(2):
        for a in picks:
            tool, text = DEMO_LINES[a][step]
            await send({"type": "status", "agent": a, "state": "working", "tool": tool}); await wait(1.4)
            log_chat(a, text); await send({"type": "say", "agent": a, "text": text}); await wait(0.5)
    if "image-maker" in picks:
        demo_svg()
    for a in picks:
        await wait(0.7)
        await send({"type": "handoff", "from": a, "to": "manager", "task": "Báo cáo kết quả"})
        await send({"type": "status", "agent": a, "state": "idle"})
    await send({"type": "status", "agent": "manager", "state": "thinking"}); await wait(1.2)
    await demo_stream(ws, "manager", "Xong hết rồi sếp ơi! File nằm ở mục Sản phẩm bên phải 👉")
    await send({"type": "status", "agent": "manager", "state": "idle"})
    await send({"type": "done", "ok": True, "cost": 0, "turns": 0, "detail": "demo"})
    await send({"type": "files", "files": list_files()})


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    if TOKEN and ws.query_params.get("key") != TOKEN:
        await ws.close(code=4403)  # sai mã → giao diện báo lỗi
        return
    await ws.send_json({"type": "hello", "demo": DEMO, "files": list_files()})
    clients: dict[str, ClaudeSDKClient] = {}  # mỗi con claw một phiên chat riêng, mở khi cần
    try:
        while True:
            data = await ws.receive_json()
            text = data.get("text", "")
            me = data.get("to") if data.get("to") in AGENTS else "manager"
            log_chat("user", text, None if me == "manager" else me)
            for m in dict.fromkeys(MENTION.findall(text)):  # @Leo → giấy bay từ Leo sang con đang được hỏi
                src = resolve_name(m)
                if src and src != me:
                    await ws.send_json({"type": "handoff", "from": src, "to": me, "task": "📨 Cho đọc tin nhắn"})
            text = expand_mentions(text, me)
            if DEMO:
                await run_demo(ws, text, me)
                continue
            try:
                if me not in clients:
                    c = ClaudeSDKClient(options=build_options(None if me == "manager" else me))
                    await c.connect()
                    clients[me] = c
                await run_claude(ws, clients[me], text, me)
            except Exception as e:  # báo lỗi lên giao diện, giữ kết nối
                await ws.send_json({"type": "status", "agent": me, "state": "idle"})
                await ws.send_json({"type": "error", "text": str(e)})
    except WebSocketDisconnect:
        pass
    finally:
        for c in clients.values():
            try:
                await c.disconnect()
            except Exception:
                pass


if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("HOST") or ("0.0.0.0" if (LAN or CLOUD) else "127.0.0.1")
    port = int(os.environ.get("PORT", 8000))
    if CLOUD:
        print(f"\n☁️  Chạy trên cloud. Mở: https://<tên-app-của-bạn>/?key={TOKEN}\n", flush=True)
    if LAN:
        try:  # tìm IP của máy trong mạng Wi-Fi
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(("10.255.255.255", 1)); ip = s.getsockname()[0]; s.close()
        except OSError:
            ip = "<IP-máy-tính>"
        print("\n📱 Mở trên điện thoại (cùng Wi-Fi):")
        print(f"   http://{ip}:8000/?key={TOKEN}\n")
    uvicorn.run(app, host=host, port=port)
