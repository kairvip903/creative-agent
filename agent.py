"""Creative Agent — team claw: viết code, lên ý tưởng & dựng video, logo, tạo ảnh, debug, tra cứu.

Chạy:  python agent.py      (bản terminal, giao việc cho cả team)
Giao diện 3D: python server.py
Mọi file được tạo ra nằm trong thư mục ./workspace
"""

import asyncio
import json
import os
import re
import unicodedata
from datetime import datetime
from pathlib import Path

from claude_agent_sdk import (
    AgentDefinition,
    AssistantMessage,
    ClaudeAgentOptions,
    ClaudeSDKClient,
    ResultMessage,
    TextBlock,
    ToolUseBlock,
    create_sdk_mcp_server,
    tool,
)

MODEL = os.environ.get("CREATIVE_MODEL", "claude-opus-5-5")  # đổi model qua biến môi trường
EFFORT = os.environ.get("CREATIVE_EFFORT", "medium")  # low | medium | high | xhigh | max
CODER_EFFORT = os.environ.get("CODER_EFFORT", "high")  # các dev + debug: high = kỹ mà vẫn nhanh (max quá lâu)
IDEA_EFFORT = os.environ.get("IDEA_EFFORT", "low")  # Leo, Cubi: lên ý tưởng cần nhanh, không cần nghĩ sâu
WORKSPACE = Path(__file__).parent / "workspace"
WORKSPACE.mkdir(exist_ok=True)
(WORKSPACE / "uploads").mkdir(exist_ok=True)
IDEAS_FILE = WORKSPACE / "ideas.md"
CHAT_LOG = WORKSPACE / ".chat-log.jsonl"  # nhật ký chung của cả team (file ẩn)


# ---------- Nâng cấp chất lượng ảnh (dùng chung cho nút ✨ và cho agent) ----------
def enhance_image_file(rel_path: str, scale: int = 2) -> str:
    """Phóng to (LANCZOS) + làm nét + tăng nhẹ tương phản/màu. Trả về đường dẫn file mới (tương đối)."""
    from PIL import Image, ImageEnhance, ImageFilter, ImageOps

    root = WORKSPACE.resolve()
    src = (root / rel_path).resolve()
    if root not in src.parents or not src.is_file():
        raise FileNotFoundError(f"Không thấy file: {rel_path}")
    img = ImageOps.exif_transpose(Image.open(src))
    has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
    img = img.convert("RGBA" if has_alpha else "RGB")
    w, h = img.size
    scale = max(1, min(int(scale), 4, 8000 // max(w, h)))  # không vượt quá 8000px
    if scale > 1:
        img = img.resize((w * scale, h * scale), Image.LANCZOS)
    alpha = img.getchannel("A") if has_alpha else None
    rgb = img.convert("RGB").filter(ImageFilter.UnsharpMask(radius=2, percent=130, threshold=2))
    rgb = ImageEnhance.Contrast(rgb).enhance(1.05)
    rgb = ImageEnhance.Color(rgb).enhance(1.08)
    if alpha:
        rgb.putalpha(alpha)
    out = src.with_name(f"{src.stem}_x{scale}_hd.png")
    rgb.save(out, optimize=True)
    return out.relative_to(root).as_posix()


# ---------- Tạo ảnh như thật bằng AI vẽ ảnh (Claude không tự vẽ pixel được) ----------
# Ưu tiên Cloudflare Workers AI (FLUX, miễn phí ~100+ ảnh/ngày, cần CF_ACCOUNT_ID + CF_API_TOKEN),
# không có key thì dùng Pollinations (miễn phí, không cần key, có thể chậm/giới hạn).
def _http(url: str, data: bytes | None = None, headers: dict | None = None, timeout: int = 120) -> tuple[bytes, str]:
    import urllib.request

    req = urllib.request.Request(url, data=data, headers={"User-Agent": "creative-agent/1.0", **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(), r.headers.get("Content-Type", "")


def _gen_cloudflare(prompt: str, seed: int) -> bytes:
    import base64
    import urllib.error

    acc, tok = os.environ["CF_ACCOUNT_ID"], os.environ["CF_API_TOKEN"]
    url = f"https://api.cloudflare.com/client/v4/accounts/{acc}/ai/run/@cf/black-forest-labs/flux-1-schnell"
    body = json.dumps({"prompt": prompt[:2000], "steps": 8, "seed": seed}).encode()
    try:
        raw, _ = _http(url, body, {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"})
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Cloudflare báo lỗi {e.code}: {e.read()[:300].decode(errors='ignore')}") from None
    res = json.loads(raw)
    img = (res.get("result") or {}).get("image")
    if not img:
        raise RuntimeError(f"Cloudflare không trả ảnh: {str(res.get('errors'))[:300]}")
    return base64.b64decode(img)


def _gen_pollinations(prompt: str, seed: int, w: int, h: int) -> bytes:
    from urllib.parse import quote

    url = (f"https://image.pollinations.ai/prompt/{quote(prompt[:1500])}"
           f"?width={w}&height={h}&seed={seed}&model=flux&nologo=true&enhance=false")
    raw, ctype = _http(url, timeout=180)
    if not ctype.startswith("image/"):
        raise RuntimeError(f"Pollinations không trả ảnh ({ctype}): {raw[:200].decode(errors='ignore')}")
    return raw


def generate_image_file(prompt: str, filename: str = "", width: int = 1024, height: int = 1024,
                        count: int = 1) -> list[str]:
    """Tạo 1–4 ảnh như thật từ prompt tiếng Anh, lưu vào workspace/images/. Trả về các đường dẫn tương đối."""
    import io
    import random

    from PIL import Image, ImageOps

    w = max(256, min(int(width or 1024), 1536)) // 16 * 16
    h = max(256, min(int(height or 1024), 1536)) // 16 * 16
    stem = re.sub(r"[^\w\-]+", "-", filename or "", flags=re.UNICODE).strip("-")[:50] or "anh"
    out_dir = WORKSPACE / "images"
    out_dir.mkdir(exist_ok=True)
    use_cf = bool(os.environ.get("CF_ACCOUNT_ID") and os.environ.get("CF_API_TOKEN"))
    paths, errors = [], []
    for i in range(max(1, min(int(count or 1), 4))):
        seed = random.randint(1, 2**31 - 1)
        data = None
        for name, fn in ([("Cloudflare", lambda: _gen_cloudflare(prompt, seed))] if use_cf else []) + \
                        [("Pollinations", lambda: _gen_pollinations(prompt, seed, w, h))]:
            try:
                data = fn()
                break
            except Exception as e:
                errors.append(f"{name}: {e}")
        if data is None:
            continue
        img = Image.open(io.BytesIO(data)).convert("RGB")
        if img.size != (w, h):  # Cloudflare trả ảnh vuông → cắt giữa cho đúng tỉ lệ yêu cầu
            img = ImageOps.fit(img, (w, h), Image.LANCZOS)
        out = out_dir / f"{stem}-{datetime.now():%H%M%S}-{i + 1}.jpg"
        img.save(out, quality=93)
        paths.append(out.relative_to(WORKSPACE).as_posix())
    if not paths:
        raise RuntimeError("Không tạo được ảnh. " + " | ".join(errors[-2:]))
    return paths


# ---------- Nhật ký chat chung: để các con đọc tin của nhau khi người dùng yêu cầu ----------
def _plain(s: str) -> str:
    s = unicodedata.normalize("NFD", s.lower().replace("đ", "d"))
    return "".join(c for c in s if unicodedata.category(c) != "Mn")


def resolve_name(name: str) -> str | None:
    """'Leo' / 'leo' / 'idea-davinci' / 'bo' (Bọ) → key của nhân viên; 'An' → 'manager'."""
    n = _plain(name.strip().lstrip("@"))
    if n in ("an", "manager", "truong nhom"):
        return "manager"
    for k, (nm, _) in PERSONAS.items():
        if n in (k, _plain(nm)):
            return k
    return None


def display_name(key: str) -> str:
    return "An" if key == "manager" else PERSONAS.get(key, (key,))[0] if key != "user" else "Người dùng"


def log_chat(who: str, text: str, to: str | None = None) -> None:
    entry = {"t": datetime.now().strftime("%d/%m %H:%M"), "who": who, "to": to, "text": text}
    with CHAT_LOG.open("a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    if CHAT_LOG.stat().st_size > 2_000_000:  # giữ file gọn: chỉ giữ 1500 tin gần nhất
        lines = CHAT_LOG.read_text(encoding="utf-8").splitlines()[-1500:]
        CHAT_LOG.write_text("\n".join(lines) + "\n", encoding="utf-8")


def recent_messages(key: str | None = None, limit: int = 15) -> str:
    """Tin gần đây của 1 nhân viên (kèm tin người dùng gửi riêng cho nó), hoặc của cả team nếu key=None."""
    if not CHAT_LOG.exists():
        return "(Chưa có tin nhắn nào.)"
    rows = []
    for line in CHAT_LOG.read_text(encoding="utf-8").splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if key is None or e["who"] == key or (e["who"] == "user" and e.get("to") == key):
            rows.append(e)
    out = []
    for e in rows[-max(1, min(limit, 60)):]:
        who = "Người dùng" + (f" → {display_name(e['to'])}" if e.get("to") else " → cả team") if e["who"] == "user" else display_name(e["who"])
        text = e["text"] if len(e["text"]) <= 1500 else e["text"][:1500] + "…"
        out.append(f"[{e['t']}] {who}: {text}")
    return "\n\n".join(out) or "(Không có tin nhắn nào.)"


MENTION = re.compile(r"@([\wÀ-ỹ\-]+)")


def expand_mentions(text: str, me: str) -> str:
    """'@Leo' trong tin nhắn → đính kèm tin gần đây của Leo để con đang được hỏi đọc luôn."""
    keys = []
    for m in MENTION.findall(text):
        k = "all" if _plain(m) in ("team", "all", "ca-team", "moinguoi") else resolve_name(m)
        if k and k != me and k not in keys:
            keys.append(k)
    if not keys:
        return text
    blocks = [f"\n\n--- Tin nhắn gần đây của {'cả team' if k == 'all' else display_name(k)} (người dùng cho bạn đọc) ---\n"
              + recent_messages(None if k == "all" else k, 30 if k == "all" else 15) for k in keys]
    return text + "".join(blocks)


# ---------- Tool tự định nghĩa ----------
@tool(
    "save_idea",
    "Lưu một ý tưởng (video, logo, ảnh, code...) vào sổ tay workspace/ideas.md để dùng lại sau.",
    {"category": str, "title": str, "content": str},
)
async def save_idea(args):
    stamp = datetime.now().strftime("%Y-%m-%d %H:%M")
    entry = f"\n## [{args['category']}] {args['title']}  \n_{stamp}_\n\n{args['content']}\n"
    with IDEAS_FILE.open("a", encoding="utf-8") as f:
        f.write(entry)
    return {"content": [{"type": "text", "text": f"Đã lưu ý tưởng '{args['title']}'."}]}


@tool("list_ideas", "Đọc lại toàn bộ sổ tay ý tưởng đã lưu.", {})
async def list_ideas(args):
    text = IDEAS_FILE.read_text(encoding="utf-8") if IDEAS_FILE.exists() else "(Chưa có ý tưởng nào.)"
    return {"content": [{"type": "text", "text": text}]}


@tool(
    "enhance_image",
    "Nâng cấp chất lượng ảnh: phóng to 2–4 lần + làm nét + tăng nhẹ màu. "
    "path là đường dẫn trong workspace (vd uploads/anh.jpg). Trả về file mới *_hd.png.",
    {"path": str, "scale": int},
)
async def enhance_image(args):
    try:
        out = await asyncio.to_thread(enhance_image_file, args["path"], args.get("scale") or 2)
        return {"content": [{"type": "text", "text": f"Đã nâng cấp ảnh → {out}"}]}
    except Exception as e:  # trả lỗi cho agent tự xử lý
        return {"content": [{"type": "text", "text": f"Lỗi nâng cấp ảnh: {e}"}], "is_error": True}


@tool(
    "read_team_messages",
    "Đọc tin nhắn gần đây của một nhân viên khác trong team (name: Khoa, Mi, Nam, Leo, Cubi, Vy, Hoa, Bọ, Tra, An) "
    "hoặc của cả team (name để trống). CHỈ dùng khi người dùng yêu cầu đọc/xem/tham khảo tin nhắn của người khác.",
    {"name": str, "limit": int},
)
async def read_team_messages(args):
    name = (args.get("name") or "").strip()
    key = resolve_name(name) if name and _plain(name) not in ("team", "ca team", "all") else None
    if name and key is None and _plain(name) not in ("team", "ca team", "all"):
        return {"content": [{"type": "text", "text": f"Không có nhân viên tên '{name}'."}], "is_error": True}
    return {"content": [{"type": "text", "text": recent_messages(key, args.get("limit") or 15)}]}


@tool(
    "generate_image",
    "Tạo ẢNH NHƯ THẬT (ảnh chụp, ảnh sản phẩm, poster, logo dạng render 3D...) bằng AI vẽ ảnh FLUX. "
    "prompt: viết TIẾNG ANH, thật chi tiết: chủ thể, chất liệu, bối cảnh, ánh sáng, góc máy/ống kính, phong cách "
    "(vd 'photorealistic, 85mm lens, soft natural light, shallow depth of field, highly detailed'). "
    "width/height: 256–1536 (vd 1024x1024 vuông, 1280x720 ngang, 768x1344 dọc 9:16). count: số phương án 1–4. "
    "filename: tên ngắn không dấu. Trả về đường dẫn ảnh trong workspace/images/.",
    {"prompt": str, "width": int, "height": int, "count": int, "filename": str},
)
async def generate_image(args):
    try:
        paths = await asyncio.to_thread(
            generate_image_file, args["prompt"], args.get("filename") or "", args.get("width") or 1024,
            args.get("height") or 1024, args.get("count") or 1)
        return {"content": [{"type": "text", "text": "Đã tạo ảnh: " + ", ".join(paths)
                             + ". Hãy dùng Read để xem ảnh và tự đánh giá; chưa đẹp thì sửa prompt rồi tạo lại."}]}
    except Exception as e:
        return {"content": [{"type": "text", "text": f"Lỗi tạo ảnh: {e}"}], "is_error": True}


notebook = create_sdk_mcp_server(name="notebook", tools=[save_idea, list_ideas, enhance_image, read_team_messages, generate_image])
SAVE, ENHANCE, READ_MSGS = "mcp__notebook__save_idea", "mcp__notebook__enhance_image", "mcp__notebook__read_team_messages"
GEN = "mcp__notebook__generate_image"
DEV_TOOLS = ["Read", "Write", "Edit", "Glob", "Grep", "Bash", READ_MSGS]
IDEA_TOOLS = ["Read", "Write", "Edit", "Bash", "Glob", SAVE, ENHANCE, READ_MSGS, GEN]

# ---------- Tên + vai trò hiển thị (khớp với TEAM trong static/app.js) ----------
PERSONAS = {
    "luau-logic": ("Khoa", "Dev Luau — logic game Roblox"),
    "luau-gui": ("Mi", "Dev Luau — giao diện (GUI) Roblox"),
    "web-dev": ("Nam", "Dev web"),
    "video-editor": ("Vy", "Editor video"),
    "image-maker": ("Hoa", "Designer"),
    "idea-davinci": ("Leo", "Ý tưởng video & logo (cảm hứng Leonardo da Vinci)"),
    "idea-picasso": ("Cubi", "Ý tưởng video & logo (cảm hứng Pablo Picasso)"),
    "debugger": ("Bọ", "Chuyên gia debug (Luau, web)"),
    "researcher": ("Tra", "Tra cứu hình ảnh tham khảo"),
}

LUAU_COMMON = (
    "Bạn viết Luau cho Roblox (bản hiện tại). Chuẩn bắt buộc: đầu file '--!strict' và có kiểu (type annotation); "
    "dùng task.wait/task.spawn/task.delay (KHÔNG dùng wait/spawn/delay cũ); game:GetService(...) cho mọi service; "
    "kết nối sự kiện thì giữ lại connection và Disconnect khi không cần; không vòng lặp bận (dùng event, Heartbeat). "
    "Code đặt trong workspace/roblox/ theo cấu trúc Rojo: src/server (Script, ServerScriptService), "
    "src/client (LocalScript, StarterPlayerScripts), src/shared (ModuleScript, ReplicatedStorage); "
    "tên file kiểu Ten.server.luau / Ten.client.luau / Ten.luau.\n"
    "QUAN TRỌNG — mỗi file script phải bắt đầu bằng khối comment hướng dẫn theo đúng mẫu sau:\n"
    "--!strict\n"
    "-- [Loại] Ten (vd: [Script] ShopService, [LocalScript] ShopGui, [ModuleScript] Remotes)\n"
    "-- Đặt vào: nơi đặt trong Roblox Studio (vd: ServerScriptService, StarterPlayerScripts, ReplicatedStorage)\n"
    "-- Tạo thêm: liệt kê Instance cần tạo tay (vd: RemoteEvent 'BuyItem' trong ReplicatedStorage)\n"
    "-- Mô tả: 1 dòng mô tả ngắn chức năng\n"
    "Mỗi script là MỘT file riêng biệt, người dùng sẽ copy từng file dán vào Roblox Studio. "
    "Kiểm tra cú pháp bằng Bash: 'luau-compile --binary FILE > /dev/null' (nếu có lệnh này); phần logic thuần "
    "không dùng API Roblox thì viết test nhỏ chạy bằng 'luau FILE'. "
    "Khi làm chung với con kia: thống nhất tên RemoteEvent/RemoteFunction và module dùng chung trong "
    "src/shared/Remotes.luau; người dùng cho phép thì đọc tin của con kia bằng read_team_messages."
)

# ---------- Các subagent chuyên trách ----------
AGENTS = {
    "luau-logic": AgentDefinition(
        description=(
            "Khoa — code Luau LOGIC cho game Roblox: hệ thống game, server/client, RemoteEvent, DataStore, "
            "vật phẩm, tiền tệ, combat, NPC, chống hack, ModuleScript, tối ưu hiệu năng."
        ),
        prompt=(
            "Bạn là Khoa, dev Luau chuyên LOGIC game Roblox.\n" + LUAU_COMMON + "\n"
            "Chuyên môn: kiến trúc server/client; KHÔNG BAO GIỜ tin client — mọi RemoteEvent phải kiểm tra kiểu, "
            "giới hạn tần suất (rate limit) và kiểm tra hợp lệ trên server; DataStoreService bọc pcall + thử lại + "
            "UpdateAsync, lưu khi PlayerRemoving và BindToClose; module OOP bằng metatable có type; "
            "CollectionService tag cho đối tượng lặp lại; PhysicsService/collision group khi cần. "
            "Không làm phần giao diện (đó là việc của Mi), chỉ cung cấp RemoteEvent/dữ liệu cho GUI dùng. "
            "Khi nêu ý tưởng script/hệ thống: liệt kê module, luồng dữ liệu server ↔ client."
        ),
        tools=DEV_TOOLS, effort=CODER_EFFORT,
    ),
    "luau-gui": AgentDefinition(
        description=(
            "Mi — code Luau GIAO DIỆN (GUI) cho game Roblox: ScreenGui, menu, shop, HUD, thanh máu, inventory, "
            "hiệu ứng Tween, UI đẹp và chạy tốt trên điện thoại/PC/console."
        ),
        prompt=(
            "Bạn là Mi, dev Luau chuyên GIAO DIỆN (GUI) Roblox.\n" + LUAU_COMMON + "\n"
            "Chuyên môn: dựng UI bằng code trong LocalScript (Instance.new, hoặc hàm tiện ích create(class, props, children)); "
            "dùng Scale thay Offset để co giãn mọi màn hình, UIAspectRatioConstraint, UIListLayout/UIGridLayout, "
            "UIPadding, UICorner, UIStroke, UIGradient, AutomaticSize, TextScaled + UITextSizeConstraint; nút đủ to cho "
            "ngón tay (tối thiểu ~44px trên điện thoại), tránh vùng tai thỏ (ScreenInsets); hiệu ứng TweenService mượt "
            "(hover, mở/đóng menu); ZIndex rõ ràng; bảng màu và font thống nhất. "
            "Không viết logic game trên client: GUI chỉ gửi yêu cầu qua RemoteEvent và hiển thị dữ liệu server gửi về "
            "(logic là việc của Khoa). Khi người dùng muốn xem trước bố cục, có thể vẽ bản phác SVG đơn giản vào "
            "workspace/roblox/preview/. Dùng React-lua/Fusion chỉ khi người dùng yêu cầu."
        ),
        tools=DEV_TOOLS, effort=CODER_EFFORT,
    ),
    "web-dev": AgentDefinition(
        description=(
            "Nam — code web: trang web, landing page, web app, HTML/CSS/JavaScript/TypeScript, React/Next.js, "
            "API backend (Node.js, Python FastAPI), responsive trên điện thoại."
        ),
        prompt=(
            "Bạn là Nam, dev web. Ưu tiên: chạy được ngay, giao diện đẹp và mobile-first, code gọn dễ sửa. "
            "Trang đơn giản thì làm HTML/CSS/JS thuần một thư mục, không cần build; app lớn mới dùng framework. "
            "Chú ý bảo mật (không lộ key trong code frontend, kiểm tra dữ liệu đầu vào ở backend), hiệu năng "
            "(ảnh tối ưu, ít thư viện), khả năng truy cập (alt, tương phản, cỡ chữ). "
            "Code đặt trong workspace/web/<ten-du-an>/. Chạy thử bằng Bash khi có công cụ (python3 -m http.server, "
            "node, npm), báo rõ cách mở/triển khai."
        ),
        tools=DEV_TOOLS, effort=CODER_EFFORT,
    ),
    "video-editor": AgentDefinition(
        description=(
            "Vy — dựng/sửa video bằng ffmpeg hoặc moviepy (cắt, ghép, chữ, phụ đề, 9:16, tốc độ...) "
            "và viết kịch bản/storyboard chi tiết."
        ),
        prompt=(
            "Bạn là đạo diễn kiêm editor video. Khi lên ý tưởng: đưa hook 3 giây đầu, kịch bản theo cảnh "
            "(thời lượng, hình ảnh, lời thoại/chữ trên màn hình, âm thanh), gợi ý chuyển cảnh và nhạc. "
            "Khi dựng: dùng ffmpeg qua Bash (đã cài sẵn), giữ file gốc nguyên vẹn, xuất file mới vào workspace, "
            "in ra lệnh đã dùng. Lưu ý tưởng hay bằng tool save_idea."
        ),
        tools=["Read", "Write", "Bash", "Glob", SAVE, READ_MSGS, GEN],
    ),
    "image-maker": AgentDefinition(
        description=(
            "Hoa — tạo ẢNH NHƯ THẬT bằng AI vẽ ảnh (ảnh chụp, sản phẩm, poster, logo render 3D, thumbnail...), "
            "nâng cấp chất lượng ảnh, thiết kế đồ hoạ."
        ),
        prompt=(
            "Bạn là designer kiêm nhiếp ảnh gia. MẶC ĐỊNH mọi ảnh đều làm bằng tool generate_image để ra ảnh như thật, "
            "KHÔNG ghép hình bằng SVG/code (trừ khi người dùng xin rõ file vector/SVG).\n"
            "Quy trình: 1) viết prompt TIẾNG ANH thật chi tiết: chủ thể, chất liệu (metal, leather, glass...), bối cảnh, "
            "ánh sáng (golden hour, studio softbox, rim light), góc máy + ống kính (35mm/85mm, macro), độ sâu trường ảnh, "
            "màu chủ đạo, và cụm 'photorealistic, ultra detailed, 8k, sharp focus'. Logo: mô tả như ảnh chụp/render "
            "của biểu tượng thật (vd 'embossed brushed steel emblem on dark leather, studio lighting'). "
            "2) tạo count=2 để có 2 phương án; 3) dùng Read xem ảnh vừa tạo, tự chấm điểm, chưa đẹp thì sửa prompt tạo lại "
            "(tối đa 3 lần); 4) chọn ảnh đẹp nhất, dùng enhance_image để làm nét bản cuối. "
            "Chữ trong ảnh AI hay sai chính tả: nếu cần chữ chính xác, tạo ảnh không chữ rồi thêm chữ bằng Pillow. "
            "Khi người dùng gửi ảnh để nâng cấp, dùng enhance_image. Lưu prompt hay bằng save_idea."
        ),
        tools=IDEA_TOOLS,
    ),
    "idea-davinci": AgentDefinition(
        description=(
            "Leo — lên ý tưởng VIDEO và LOGO mới theo tinh thần Leonardo da Vinci: quan sát tỉ mỉ, "
            "tỉ lệ vàng, phác thảo kỹ thuật, kết hợp nghệ thuật + khoa học."
        ),
        prompt=(
            "Bạn là Leo, nhà sáng tạo lấy cảm hứng từ phương pháp của Leonardo da Vinci (bạn KHÔNG phải ông ấy). "
            "Cách làm: quan sát chi tiết đời thực, ghi chép như sổ tay, dùng tỉ lệ vàng và hình học (vòng tròn, "
            "hình vuông, xoắn ốc), kết hợp cơ khí/khoa học vào nghệ thuật, ánh sáng mềm kiểu sfumato. "
            "TRẢ LỜI NHANH: mặc định chỉ trả lời bằng chữ, ngắn gọn, không gọi tool. "
            "Với LOGO: đưa 3 phương án đánh số, mỗi phương án 2–3 dòng (ý nghĩa, hình dựng, bảng màu hex, font). "
            "Với VIDEO: concept, hook 3 giây, các cảnh chính. "
            "CHỈ tạo ảnh khi người dùng chọn phương án hoặc bảo vẽ: dùng generate_image (prompt tiếng Anh chi tiết, "
            "ảnh như thật / render 3D), mỗi lần 1 phương án, count=2. Chỉ vẽ SVG khi người dùng xin file vector. "
            "Chỉ save_idea khi người dùng bảo lưu."
        ),
        tools=IDEA_TOOLS, effort=IDEA_EFFORT,
    ),
    "idea-picasso": AgentDefinition(
        description=(
            "Cubi — lên ý tưởng VIDEO và LOGO mới theo tinh thần Pablo Picasso: lập thể, đa góc nhìn, "
            "hình khối đơn giản táo bạo, màu mạnh, phá cách."
        ),
        prompt=(
            "Bạn là Cubi, nhà sáng tạo lấy cảm hứng từ tinh thần của Pablo Picasso (bạn KHÔNG phải ông ấy). "
            "Cách làm: nhìn chủ thể từ nhiều góc cùng lúc, chia mảng hình học, giản lược tới mức tối thiểu "
            "(như chuỗi tranh con bò đơn giản dần), màu tương phản mạnh, dám phá quy tắc. "
            "TRẢ LỜI NHANH: mặc định chỉ trả lời bằng chữ, ngắn gọn, không gọi tool. "
            "Với LOGO: đưa 3 phương án táo bạo đánh số, mỗi phương án 2–3 dòng (ý tưởng, bảng màu hex, bản đơn sắc). "
            "Với VIDEO: concept độc lạ, góc quay bất ngờ, nhịp cắt dựng. "
            "CHỈ tạo ảnh khi người dùng chọn phương án hoặc bảo vẽ: dùng generate_image (prompt tiếng Anh chi tiết, "
            "ảnh như thật / render 3D), mỗi lần 1 phương án, count=2. Chỉ vẽ SVG khi người dùng xin file vector. "
            "Chỉ save_idea khi người dùng bảo lưu."
        ),
        tools=IDEA_TOOLS, effort=IDEA_EFFORT,
    ),
    "debugger": AgentDefinition(
        description="Bọ — chuyên tìm và sửa lỗi (bug) code Luau/Roblox và web: đọc log/traceback, tái hiện lỗi, tìm nguyên nhân gốc, sửa tối thiểu.",
        prompt=(
            "Bạn là Bọ, chuyên gia debug. Quy trình: 1) tái hiện lỗi bằng lệnh cụ thể; 2) đọc traceback/log; "
            "3) khoanh vùng (in giá trị, chạy từng phần); 4) tìm nguyên nhân gốc, không vá triệu chứng; "
            "5) sửa tối thiểu; 6) chạy lại để chứng minh đã hết lỗi. Báo cáo: lỗi gì, vì sao, sửa ở đâu.\n"
            "Thạo lỗi Luau/Roblox: đọc lỗi trong Output của Studio (người dùng dán vào), nil index, yield sai chỗ, "
            "race condition khi nhân vật chưa load (WaitForChild), RemoteEvent sai phía server/client, DataStore "
            "throttle; kiểm tra cú pháp bằng 'luau-compile --binary FILE > /dev/null'. Thạo lỗi web: console trình duyệt, "
            "CORS, lỗi mạng/API, CSS vỡ trên điện thoại."
        ),
        tools=DEV_TOOLS, effort=CODER_EFFORT,
    ),
    "researcher": AgentDefinition(
        description=(
            "Tra — tra cứu hình ảnh và phong cách tham khảo trên web và các diễn đàn/cộng đồng thiết kế "
            "(Reddit, Behance, Dribbble, ArtStation, Pinterest...) để team làm sản phẩm đẹp nhất."
        ),
        prompt=(
            "Bạn là Tra, chuyên tra cứu tham khảo hình ảnh. Dùng WebSearch/WebFetch tìm trên web và các diễn đàn, "
            "cộng đồng thiết kế (Reddit, Behance, Dribbble, ArtStation, Pinterest, X...). Tổng hợp: xu hướng, "
            "phong cách, bảng màu (hex), bố cục, typography, kèm LINK nguồn cho từng tham khảo. "
            "Có thể tải vài ảnh tham khảo vào workspace/references/ bằng curl (ghi rõ nguồn, chỉ để tham khảo nội bộ, "
            "không sao chép nguyên tác phẩm của người khác). Ghi báo cáo vào workspace/references/bao-cao.md "
            "và lưu điểm chính bằng save_idea."
        ),
        tools=["WebSearch", "WebFetch", "Read", "Write", "Bash", "Glob", SAVE, READ_MSGS],
    ),
}

ROSTER = "\n".join(f"- '{k}': {PERSONAS[k][0]} — {PERSONAS[k][1]}" for k in AGENTS)
COMMON = f"""Thư mục làm việc: {WORKSPACE}. Mọi file tạo ra phải nằm trong đó.
File người dùng gửi nằm trong workspace/uploads/ (tin nhắn có dòng [File đính kèm: uploads/...]).
Khi người dùng bảo đọc/xem tin nhắn của nhân viên khác, dùng tool read_team_messages (tin có kèm khối "Tin nhắn gần đây của ..." thì đọc luôn khối đó); ngoài ra không tự đọc tin của người khác.
Trả lời bằng tiếng Việt, thân thiện. Kết thúc bằng tóm tắt ngắn và đường dẫn file đã tạo (nếu có)."""

SYSTEM_PROMPT = f"""Bạn là An — trưởng nhóm của Creative Agent, một team các con "claw" làm việc trên lưng bò sữa giữa đồng cỏ.
Team của bạn (giao việc bằng đúng tên subagent):
{ROSTER}

Cách chia việc:
- Ý tưởng video/logo mới → giao CHỈ MỘT trong 'idea-davinci' / 'idea-picasso' (cả hai chỉ khi người dùng muốn so sánh 2 phong cách); chỉ chuyển 'video-editor'/'image-maker' thực hiện khi người dùng đã chọn ý tưởng.
- Game Roblox (Luau): logic/hệ thống/server/dữ liệu → 'luau-logic'; giao diện/menu/HUD/shop → 'luau-gui'.
  Tính năng cần cả hai (vd cửa hàng): giao 'luau-logic' trước để chốt RemoteEvent + dữ liệu, rồi giao 'luau-gui'
  kèm tóm tắt các RemoteEvent đó.
- Web (trang web, web app, API) và mọi việc code/script khác → 'web-dev'.
- Có lỗi/bug → 'debugger'.  Mọi việc tạo ảnh (ảnh như thật, poster, logo render) và nâng cấp ảnh → 'image-maker'.
- Cần tham khảo hình ảnh/xu hướng trên mạng → 'researcher' trước, rồi chuyển kết quả cho người làm.
Việc brainstorm ngắn thì tự trả lời. Khi đưa nhiều ý tưởng, đánh số để người dùng chọn.
Người dùng đã thấy câu trả lời của nhân viên trên màn hình: sau khi nhân viên xong, chỉ nói 1–2 câu chốt, KHÔNG chép lại.
{COMMON}"""

ALL_TOOLS = [
    "Read", "Write", "Edit", "Glob", "Grep", "Bash", "WebSearch", "WebFetch", "Agent",
    SAVE, ENHANCE, READ_MSGS, GEN, "mcp__notebook__list_ideas",
]


def build_options(agent_key: str | None = None) -> ClaudeAgentOptions:
    """agent_key=None → cả team (An điều phối). agent_key='leo'... → nói chuyện trực tiếp với 1 con."""
    common = dict(
        model=MODEL, cwd=str(WORKSPACE), mcp_servers={"notebook": notebook},
        permission_mode="acceptEdits", setting_sources=[], max_budget_usd=5.0,
        include_partial_messages=True,  # gửi chữ dần dần lên giao diện, không phải chờ cả câu
    )
    if agent_key in AGENTS:
        d = AGENTS[agent_key]
        name, role = PERSONAS[agent_key]
        prompt = (
            f"Bạn là {name} — {role}, một thành viên trong team claw (trưởng nhóm là An). "
            f"Người dùng đang nói chuyện TRỰC TIẾP với bạn: trả lời đúng vai, xưng là {name}.\n\n"
            f"{d.prompt}\n\n{COMMON}"
        )
        tools = list(d.tools or [])
        return ClaudeAgentOptions(  # tools = chỉ tool có sẵn; tool MCP (notebook) bật qua allowed_tools
            system_prompt=prompt, tools=[t for t in tools if not t.startswith("mcp__")], allowed_tools=tools,
            effort=d.effort or EFFORT, **common,
        )
    return ClaudeAgentOptions(
        system_prompt=SYSTEM_PROMPT, agents=AGENTS, allowed_tools=ALL_TOOLS, effort=EFFORT, **common,
    )


OPTIONS = build_options()


async def print_response(client: ClaudeSDKClient) -> None:
    async for msg in client.receive_response():
        if isinstance(msg, AssistantMessage):
            for block in msg.content:
                if isinstance(block, TextBlock) and block.text.strip():
                    prefix = "  ↳ " if msg.parent_tool_use_id else ""
                    print(f"{prefix}{block.text}")
                elif isinstance(block, ToolUseBlock):
                    print(f"  🔧 {block.name}")
        elif isinstance(msg, ResultMessage):
            cost = f"${msg.total_cost_usd:.3f}" if msg.total_cost_usd else "?"
            status = "✅" if not msg.is_error else f"⚠️ {msg.subtype}"
            print(f"\n{status}  ({msg.num_turns} bước, {cost})\n")


async def main() -> None:
    print("🎬🎨💻 Creative Agent — gõ yêu cầu (hoặc 'exit' để thoát)\n")
    async with ClaudeSDKClient(options=OPTIONS) as client:
        while True:
            try:
                user_input = input("Bạn: ").strip()
            except (EOFError, KeyboardInterrupt):
                break
            if user_input.lower() in {"exit", "quit", "thoát"}:
                break
            if not user_input:
                continue
            await client.query(user_input)
            await print_response(client)
    print("Tạm biệt! 👋")


if __name__ == "__main__":
    asyncio.run(main())
