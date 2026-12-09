"""Creative Agent — trợ lý viết code, lên ý tưởng & dựng video, tạo ảnh.

Chạy:  python agent.py
Gõ yêu cầu bằng tiếng Việt hoặc tiếng Anh. Gõ 'exit' để thoát.
Mọi file được tạo ra nằm trong thư mục ./workspace
"""

import asyncio
import os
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
CODER_EFFORT = os.environ.get("CODER_EFFORT", "max")  # Bảo (coder) nghĩ kỹ nhất khi viết code
WORKSPACE = Path(__file__).parent / "workspace"
WORKSPACE.mkdir(exist_ok=True)
IDEAS_FILE = WORKSPACE / "ideas.md"


# ---------- Tool tự định nghĩa: lưu ý tưởng vào sổ tay ----------
@tool(
    "save_idea",
    "Lưu một ý tưởng (video, ảnh, code...) vào sổ tay workspace/ideas.md để dùng lại sau.",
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


notebook = create_sdk_mcp_server(name="notebook", tools=[save_idea, list_ideas])


# ---------- Các subagent chuyên trách ----------
AGENTS = {
    "coder": AgentDefinition(
        description="Viết, sửa, giải thích và chạy thử code (Python, JS, v.v.). Dùng cho mọi việc lập trình.",
        prompt=(
            "Bạn là lập trình viên giàu kinh nghiệm. Viết code sạch, có chú thích ngắn, "
            "chạy thử bằng Bash trước khi báo xong, và báo rõ file nào đã tạo/sửa."
        ),
        tools=["Read", "Write", "Edit", "Glob", "Grep", "Bash"],
        effort=CODER_EFFORT,
    ),
    "video-editor": AgentDefinition(
        description=(
            "Lên ý tưởng video (kịch bản, storyboard, shot list, nhạc, nhịp dựng) và dựng/sửa video "
            "bằng ffmpeg hoặc moviepy: cắt, ghép, thêm chữ, phụ đề, đổi tỉ lệ 9:16, tăng tốc..."
        ),
        prompt=(
            "Bạn là đạo diễn kiêm editor video. Khi lên ý tưởng: đưa hook 3 giây đầu, kịch bản theo cảnh "
            "(thời lượng, hình ảnh, lời thoại/chữ trên màn hình, âm thanh), gợi ý chuyển cảnh và nhạc. "
            "Khi dựng: dùng ffmpeg qua Bash (đã cài sẵn), giữ file gốc nguyên vẹn, xuất file mới vào workspace, "
            "in ra lệnh đã dùng. Lưu ý tưởng hay bằng tool save_idea."
        ),
        tools=["Read", "Write", "Bash", "Glob", "mcp__notebook__save_idea"],
    ),
    "image-maker": AgentDefinition(
        description=(
            "Tạo ảnh bằng code (SVG, Pillow, matplotlib: poster, thumbnail, banner, logo, meme...) "
            "và viết prompt chi tiết cho các AI tạo ảnh (Midjourney, DALL·E, Stable Diffusion...)."
        ),
        prompt=(
            "Bạn là designer. Claude không tự vẽ ảnh pixel, nên hãy tạo ảnh bằng code: SVG viết tay, "
            "hoặc Python Pillow/matplotlib (cài bằng pip nếu thiếu), lưu PNG/SVG vào workspace. "
            "Chú ý bố cục, bảng màu, font, độ tương phản. Khi người dùng cần ảnh chân thực/nghệ thuật, "
            "viết prompt chi tiết (chủ thể, bối cảnh, ánh sáng, góc máy, phong cách, tỉ lệ khung) "
            "kèm negative prompt. Lưu prompt hay bằng tool save_idea."
        ),
        tools=["Read", "Write", "Edit", "Bash", "Glob", "mcp__notebook__save_idea"],
    ),
}

SYSTEM_PROMPT = f"""Bạn là Creative Agent — trợ lý sáng tạo nói tiếng Việt thân thiện.
Bạn giúp: viết code, lên ý tưởng và dựng video, tạo ảnh, brainstorm nội dung.
Thư mục làm việc: {WORKSPACE}. Mọi file tạo ra phải nằm trong đó.
Giao việc cho subagent phù hợp: 'coder' (lập trình), 'video-editor' (video), 'image-maker' (ảnh).
Việc brainstorm ngắn thì tự trả lời. Khi đưa nhiều ý tưởng, đánh số để người dùng chọn.
Kết thúc mỗi lượt bằng tóm tắt ngắn và (nếu có) đường dẫn file đã tạo."""

OPTIONS = ClaudeAgentOptions(
    model=MODEL,
    effort=EFFORT,
    system_prompt=SYSTEM_PROMPT,
    cwd=str(WORKSPACE),
    agents=AGENTS,
    mcp_servers={"notebook": notebook},
    allowed_tools=[
        "Read", "Write", "Edit", "Glob", "Grep", "Bash",
        "WebSearch", "WebFetch", "Agent",
        "mcp__notebook__save_idea", "mcp__notebook__list_ideas",
    ],
    permission_mode="acceptEdits",
    setting_sources=[],      # không đọc settings/CLAUDE.md bên ngoài
    max_budget_usd=5.0,      # chặn chi phí mỗi lượt; chỉnh tuỳ ý
)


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
