"""Văn phòng 3D cho Creative Agent.

Chạy:   python server.py          (dùng Claude thật — cần đăng nhập / API key)
        python server.py --demo   (chạy thử giao diện, không gọi Claude)
        thêm --lan                (cho điện thoại cùng Wi-Fi truy cập, có mã bảo vệ)
Rồi mở http://localhost:8000
"""

import asyncio
import os
import secrets
import socket
import sys
from pathlib import Path

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from claude_agent_sdk import (
    AssistantMessage,
    ClaudeSDKClient,
    ResultMessage,
    TextBlock,
    ToolResultBlock,
    ToolUseBlock,
    UserMessage,
)

from agent import AGENTS, OPTIONS, WORKSPACE

ROOT = Path(__file__).parent
DEMO = "--demo" in sys.argv
LAN = "--lan" in sys.argv
CLOUD = "PORT" in os.environ  # các dịch vụ cloud (Render, Railway...) tự đặt biến PORT
# Khi mở ra ngoài (LAN / cloud), bắt buộc có mã truy cập — agent có quyền chạy lệnh!
TOKEN = os.environ.get("OFFICE_TOKEN") or (secrets.token_urlsafe(6) if (LAN or CLOUD) else "")

app = FastAPI()


@app.middleware("http")
async def require_key(request: Request, call_next):
    if TOKEN and request.url.path.startswith("/files") and request.query_params.get("key") != TOKEN:
        return PlainTextResponse("Sai mã truy cập", status_code=403)
    return await call_next(request)


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
app.mount("/files", StaticFiles(directory=WORKSPACE), name="files")

TOOL_LABELS = {
    "Read": "📖 Đọc file", "Write": "📝 Viết file", "Edit": "✏️ Sửa file",
    "Bash": "⌨️ Chạy lệnh", "Glob": "🔎 Tìm file", "Grep": "🔎 Tìm trong code",
    "WebSearch": "🌐 Tra web", "WebFetch": "🌐 Đọc web",
    "mcp__notebook__save_idea": "💡 Lưu ý tưởng", "mcp__notebook__list_ideas": "📒 Xem sổ ý tưởng",
}


@app.get("/")
async def index():
    return FileResponse(ROOT / "static" / "index.html")


def list_files() -> list[dict]:
    files = [p for p in WORKSPACE.rglob("*") if p.is_file() and not p.name.startswith(".")]
    files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return [{"path": p.relative_to(WORKSPACE).as_posix(), "size": p.stat().st_size} for p in files[:40]]


async def run_claude(ws: WebSocket, client: ClaudeSDKClient, prompt: str) -> None:
    send = ws.send_json
    owner: dict[str, str] = {}  # id của lệnh giao việc (Agent tool) -> tên nhân viên

    await send({"type": "status", "agent": "manager", "state": "thinking"})
    await client.query(prompt)
    async for msg in client.receive_response():
        if isinstance(msg, AssistantMessage):
            who = owner.get(msg.parent_tool_use_id or "", "manager")
            for b in msg.content:
                if isinstance(b, TextBlock) and b.text.strip():
                    await send({"type": "say", "agent": who, "text": b.text})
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
                    await send({"type": "handoff", "from": agent, "to": "manager", "task": "Báo cáo kết quả"})
                    await send({"type": "status", "agent": agent, "state": "idle"})
                    await send({"type": "status", "agent": "manager", "state": "thinking"})
        elif isinstance(msg, ResultMessage):
            await send({"type": "done", "ok": not msg.is_error, "cost": msg.total_cost_usd,
                        "turns": msg.num_turns, "detail": msg.subtype})
    await send({"type": "files", "files": list_files()})


async def run_demo(ws: WebSocket, prompt: str) -> None:
    """Kịch bản giả lập để xem giao diện mà không tốn tiền gọi Claude."""
    send, p = ws.send_json, prompt.lower()
    wait = asyncio.sleep
    picks = [a for a, kws in {
        "video-editor": ["video", "clip", "tiktok", "reel", "dựng"],
        "image-maker": ["ảnh", "hình", "thumbnail", "logo", "poster", "banner"],
        "coder": ["code", "script", "web", "app", "python", "lập trình"],
    }.items() if any(k in p for k in kws)] or ["video-editor", "image-maker", "coder"]

    await send({"type": "status", "agent": "manager", "state": "thinking"}); await wait(1.5)
    await send({"type": "say", "agent": "manager", "text": f"Ok sếp! Mình chia việc cho {len(picks)} bạn nhé."})
    for a in picks:
        await wait(0.8)
        await send({"type": "handoff", "from": "manager", "to": a, "task": prompt[:80]})
        await send({"type": "status", "agent": a, "state": "working", "tool": "📥 Nhận việc"})
    await send({"type": "status", "agent": "manager", "state": "waiting"})

    lines = {
        "video-editor": [("💡 Lưu ý tưởng", "Hook 3s đầu: cận cảnh ly cà phê rót chậm, chữ to 'Bạn đã thử chưa?'"),
                         ("⌨️ Chạy lệnh", "ffmpeg -i input.mp4 -vf scale=1080:1920 ... xong bản 9:16!")],
        "image-maker": [("📝 Viết file", "Đang vẽ thumbnail 1280x720, nền gradient cam-tím, chữ trắng viền đen."),
                        ("⌨️ Chạy lệnh", "Đã xuất thumbnail.svg vào workspace 🎨")],
        "coder": [("📝 Viết file", "Viết script xử lý xong, thêm chú thích cho dễ đọc."),
                  ("⌨️ Chạy lệnh", "Chạy thử: 3/3 test pass ✅")],
    }
    for step in range(2):
        for a in picks:
            tool, text = lines[a][step]
            await send({"type": "status", "agent": a, "state": "working", "tool": tool}); await wait(1.6)
            await send({"type": "say", "agent": a, "text": text}); await wait(0.6)
    if "image-maker" in picks:
        (WORKSPACE / "demo-thumbnail.svg").write_text(
            '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><defs><linearGradient id="g" x1="0" x2="1">'
            '<stop offset="0" stop-color="#ff8a3d"/><stop offset="1" stop-color="#7b3dff"/></linearGradient></defs>'
            '<rect width="1280" height="720" fill="url(#g)"/><text x="640" y="380" font-size="96" font-family="sans-serif" '
            'font-weight="bold" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle">DEMO THUMBNAIL</text></svg>',
            encoding="utf-8")
    for a in picks:
        await wait(0.7)
        await send({"type": "handoff", "from": a, "to": "manager", "task": "Báo cáo kết quả"})
        await send({"type": "status", "agent": a, "state": "idle"})
    await send({"type": "status", "agent": "manager", "state": "thinking"}); await wait(1.2)
    await send({"type": "say", "agent": "manager", "text": "Xong hết rồi sếp ơi! File nằm ở mục Sản phẩm bên phải 👉"})
    await send({"type": "done", "ok": True, "cost": 0, "turns": 0, "detail": "demo"})
    await send({"type": "files", "files": list_files()})


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    if TOKEN and ws.query_params.get("key") != TOKEN:
        await ws.close(code=4403)  # sai mã → giao diện báo lỗi
        return
    await ws.send_json({"type": "hello", "demo": DEMO, "files": list_files()})
    try:
        if DEMO:
            while True:
                data = await ws.receive_json()
                await run_demo(ws, data.get("text", ""))
        else:
            async with ClaudeSDKClient(options=OPTIONS) as client:
                while True:
                    data = await ws.receive_json()
                    try:
                        await run_claude(ws, client, data.get("text", ""))
                    except Exception as e:  # báo lỗi lên giao diện, giữ kết nối
                        await ws.send_json({"type": "error", "text": str(e)})
    except WebSocketDisconnect:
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
