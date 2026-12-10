import os
import threading
from typing import Any, Dict, List, Optional

import gradio as gr
import uvicorn
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from huggingface_hub import hf_hub_download
from llama_cpp import Llama

MODEL_NAME = os.getenv("OLLAMA_MODEL", "qwen2.5:1.5b")
HF_REPO_ID = os.getenv("HF_REPO_ID", "Qwen/Qwen2.5-1.5B-Instruct-GGUF")
HF_FILENAME = os.getenv("HF_FILENAME", "qwen2.5-1.5b-instruct-q4_k_m.gguf")

_llm_lock = threading.Lock()
_llm: Optional[Llama] = None


def get_llm() -> Llama:
    global _llm
    if _llm is None:
        with _llm_lock:
            if _llm is None:
                model_path = hf_hub_download(repo_id=HF_REPO_ID, filename=HF_FILENAME)
                _llm = Llama(
                    model_path=model_path,
                    n_ctx=4096,
                    n_threads=max(1, (os.cpu_count() or 2)),
                    chat_format="chatml",
                    verbose=False,
                )
    return _llm


def run_chat_completion(
    messages: List[Dict[str, str]],
    temperature: float = 0.2,
    json_mode: bool = False,
) -> str:
    llm = get_llm()
    kwargs: Dict[str, Any] = {
        "messages": messages,
        "temperature": temperature,
        "max_tokens": 768,
    }
    if json_mode:
        kwargs["response_format"] = {"type": "json_object"}

    with _llm_lock:
        result = llm.create_chat_completion(**kwargs)
    return result["choices"][0]["message"]["content"]


app = FastAPI(title="Email Automation Self-Hosted Qwen2.5 API")


@app.get("/health")
async def health():
    return {"status": "ok", "model": MODEL_NAME, "loaded": _llm is not None}


@app.get("/api/tags")
async def api_tags():
    # Tương thích chuẩn Ollama /api/tags để Render Backend tự nhận diện
    return {
        "models": [
            {
                "name": MODEL_NAME,
                "model": MODEL_NAME,
                "details": {"family": "qwen2", "parameter_size": "1.5B", "quantization_level": "Q4_K_M"},
            }
        ]
    }


@app.post("/api/chat")
async def api_chat(request: Request):
    # Tương thích chuẩn Ollama /api/chat
    body = await request.json()
    messages = body.get("messages") or []
    json_mode = body.get("format") == "json"
    options = body.get("options") or {}
    temperature = float(options.get("temperature", 0.2))

    try:
        content = run_chat_completion(messages, temperature=temperature, json_mode=json_mode)
        return JSONResponse(
            {
                "model": MODEL_NAME,
                "message": {"role": "assistant", "content": content},
                "done": True,
            }
        )
    except Exception as exc:
        return JSONResponse(status_code=500, content={"error": str(exc)})


def gradio_test_email(subject: str, body: str) -> str:
    prompt = (
        "Phân loại email sau vào phòng ban (Technical/Sales/Finance/General), mức ưu tiên (P1..P4) "
        "và viết câu trả lời ngắn gọn bằng tiếng Việt.\n"
        f"Tiêu đề: {subject}\nNội dung: {body}"
    )
    return run_chat_completion(
        [
            {"role": "system", "content": "Bạn là Trợ lý AI Email Doanh nghiệp thông minh."},
            {"role": "user", "content": prompt},
        ],
        temperature=0.2,
    )


with gr.Blocks(title="Email Automation — Self-Hosted Qwen2.5 AI") as demo:
    gr.Markdown(
        "# 🤖 Email Automation — Self-Hosted Open-Source LLM (`Qwen2.5-1.5B-Instruct`)\n"
        "Chạy trực tiếp trên **Hugging Face Gradio Space** (không tunnel), cung cấp API `/api/tags` & `/api/chat` cho Render Backend."
    )
    with gr.Row():
        subj = gr.Textbox(
            label="Tiêu đề Email",
            value="[SỰ CỐ KHẨN CẤP] Cổng đăng ký học phần VKU bị lỗi 504",
        )
    body_box = gr.Textbox(
        label="Nội dung Email",
        lines=4,
        value="Kính gửi ban kỹ thuật, sinh viên không truy cập được cổng đăng ký môn học, báo lỗi 504.",
    )
    btn = gr.Button("Phân tích & Soạn trả lời (Qwen2.5 Self-Hosted)", variant="primary")
    out = gr.Textbox(label="Kết quả từ Qwen2.5-1.5B", lines=8)
    btn.click(fn=gradio_test_email, inputs=[subj, body_box], outputs=out)


app = gr.mount_gradio_app(app, demo, path="/")

if __name__ == "__main__":
    # Nạp sẵn model ở luồng nền để cổng 7860 mở tức thì tránh timeout khởi động của HF Spaces
    threading.Thread(target=lambda: get_llm(), daemon=True).start()
    uvicorn.run(app, host="0.0.0.0", port=7860)
