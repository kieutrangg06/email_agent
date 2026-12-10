import json
import os
import threading
import gradio as gr
from huggingface_hub import hf_hub_download
from llama_cpp import Llama

os.environ.setdefault("HF_HOME", "/tmp/huggingface")

MODEL_REPO = os.getenv("HF_GGUF_REPO", "Qwen/Qwen2.5-1.5B-Instruct-GGUF")
MODEL_FILE = os.getenv("HF_GGUF_FILE", "qwen2.5-1.5b-instruct-q4_k_m.gguf")
DISPLAY_MODEL_ID = os.getenv("HF_MODEL_ID", "Qwen/Qwen2.5-1.5B-Instruct")

print(f"Downloading GGUF model {MODEL_REPO}/{MODEL_FILE}...")
model_path = hf_hub_download(
    repo_id=MODEL_REPO,
    filename=MODEL_FILE,
    cache_dir="/tmp/models",
)

n_threads = max(2, min(4, os.cpu_count() or 2))
print(f"Loading Llama CPU model from {model_path} with {n_threads} threads...")
llm = Llama(
    model_path=model_path,
    n_ctx=4096,
    n_threads=n_threads,
    n_batch=256,
    verbose=False,
)
llm_lock = threading.Lock()


def _extract_json_block(text: str) -> str:
    clean = text.replace("```json", "").replace("```", "").strip()
    try:
        json.loads(clean)
        return clean
    except Exception:
        start = clean.find("{")
        end = clean.rfind("}")
        if start != -1 and end > start:
            candidate = clean[start : end + 1]
            try:
                json.loads(candidate)
                return candidate
            except Exception:
                return candidate
    return clean


def generate_reply(system_prompt: str, user_prompt: str, temperature: float = 0.2, json_mode: bool = False) -> str:
    messages = [
        {
            "role": "system",
            "content": system_prompt or "Bạn là Trợ lý AI Email Doanh nghiệp thông minh, trả lời chi tiết bằng tiếng Việt.",
        },
        {"role": "user", "content": user_prompt or ""},
    ]

    temp = max(0.0, min(1.0, float(temperature) if temperature is not None else 0.2))
    kwargs = {
        "messages": messages,
        "max_tokens": 512,
        "temperature": temp,
        "top_p": 0.9,
    }
    if json_mode:
        kwargs["response_format"] = {"type": "json_object"}

    with llm_lock:
        try:
            res = llm.create_chat_completion(**kwargs)
        except Exception:
            kwargs.pop("response_format", None)
            res = llm.create_chat_completion(**kwargs)

    output_text = (res["choices"][0]["message"]["content"] or "").strip()
    return _extract_json_block(output_text) if json_mode else output_text


def api_chat_handler(system_prompt: str, user_prompt: str, temperature: float, json_mode: bool) -> str:
    return generate_reply(system_prompt, user_prompt, temperature, json_mode)


def ui_analyze_email(subject: str, body: str) -> str:
    system_prompt = (
        "Bạn là AI Email Triage & RAG Assistant. Phân tích email và trả về kết quả phân loại "
        "(Technical/Sales/Finance/General, mức ưu tiên P1-P4) kèm câu trả lời chi tiết, rõ ràng bằng tiếng Việt."
    )
    user_prompt = f"Tiêu đề: {subject}\nNội dung: {body}"
    return generate_reply(system_prompt, user_prompt, temperature=0.2, json_mode=False)


with gr.Blocks(title="Email Automation — Qwen2.5 CPU Free AI") as demo:
    gr.Markdown(
        f"# 🤖 Email Automation — Self-Hosted Open-Source LLM (`{DISPLAY_MODEL_ID}` Q4_K_M GGUF)\n"
        "Vận hành trên **Hugging Face CPU Basic Free (không giới hạn lượt gọi, không hết quota ZeroGPU)**, "
        "cung cấp API `/gradio_api/call/chat` cho Render Backend."
    )

    with gr.Tab("Kiểm thử trực quan"):
        subj = gr.Textbox(
            label="Tiêu đề Email",
            value="[SỰ CỐ KHẨN CẤP] Cổng đăng ký học phần VKU bị lỗi 504",
        )
        body_box = gr.Textbox(
            label="Nội dung Email",
            lines=4,
            value="Kính gửi ban kỹ thuật, toàn bộ sinh viên không truy cập được cổng đăng ký môn học, báo lỗi 504.",
        )
        btn = gr.Button("Phân tích & Soạn trả lời (Qwen2.5 CPU)", variant="primary")
        out = gr.Textbox(label="Kết quả từ Qwen2.5-1.5B (GGUF)", lines=10)
        btn.click(fn=ui_analyze_email, inputs=[subj, body_box], outputs=out)

    # Endpoint API sạch sẽ để Backend NestJS gọi qua /gradio_api/call/chat
    with gr.Tab("API Bridge"):
        sys_in = gr.Textbox(label="system_prompt")
        usr_in = gr.Textbox(label="user_prompt")
        temp_in = gr.Number(value=0.2, label="temperature")
        json_in = gr.Checkbox(value=True, label="json_mode")
        api_out = gr.Textbox(label="output")
        api_btn = gr.Button("Run Chat API")
        api_btn.click(
            fn=api_chat_handler,
            inputs=[sys_in, usr_in, temp_in, json_in],
            outputs=api_out,
            api_name="chat",
        )

demo.queue(default_concurrency_limit=2).launch(server_name="0.0.0.0", server_port=7860)
