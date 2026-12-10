import json
import os
import spaces
import torch
import gradio as gr
from transformers import AutoModelForCausalLM, AutoTokenizer

os.environ.setdefault("HF_HOME", "/tmp/huggingface")

MODEL_ID = os.getenv("HF_MODEL_ID", "Qwen/Qwen2.5-1.5B-Instruct")

print(f"Loading tokenizer & weights for {MODEL_ID}...")
tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
# Load lên CPU ở mức module; ZeroGPU sẽ cấp phát GPU khi chạy hàm @spaces.GPU
model = AutoModelForCausalLM.from_pretrained(
    MODEL_ID,
    torch_dtype=torch.float16,
    low_cpu_mem_usage=True,
)


@spaces.GPU(duration=60)
def generate_reply(system_prompt: str, user_prompt: str, temperature: float = 0.2, json_mode: bool = False) -> str:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model.to(device)

    messages = [
        {"role": "system", "content": system_prompt or "Bạn là Trợ lý AI Email Doanh nghiệp thông minh."},
        {"role": "user", "content": user_prompt},
    ]

    text = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    inputs = tokenizer([text], return_tensors="pt").to(device)

    do_sample = float(temperature) > 0.05
    with torch.no_grad():
        generated_ids = model.generate(
            **inputs,
            max_new_tokens=512,
            do_sample=do_sample,
            temperature=max(0.1, float(temperature)) if do_sample else None,
            top_p=0.9 if do_sample else None,
            pad_token_id=tokenizer.eos_token_id,
        )

    trimmed = [out_ids[len(in_ids):] for in_ids, out_ids in zip(inputs.input_ids, generated_ids)]
    output_text = tokenizer.batch_decode(trimmed, skip_special_tokens=True)[0].strip()

    if json_mode:
        clean = output_text.replace("```json", "").replace("```", "").strip()
        try:
            json.loads(clean)
            return clean
        except Exception:
            start = clean.find("{")
            end = clean.rfind("}")
            if start != -1 and end > start:
                return clean[start : end + 1]
    return output_text


def api_chat_handler(system_prompt: str, user_prompt: str, temperature: float, json_mode: bool) -> str:
    return generate_reply(system_prompt, user_prompt, temperature, json_mode)


def ui_analyze_email(subject: str, body: str) -> str:
    system_prompt = (
        "Bạn là AI Email Triage & RAG Assistant. Phân tích email và trả về kết quả phân loại "
        "(Technical/Sales/Finance/General, mức ưu tiên P1-P4) kèm câu trả lời chuyên nghiệp bằng tiếng Việt."
    )
    user_prompt = f"Tiêu đề: {subject}\nNội dung: {body}"
    return generate_reply(system_prompt, user_prompt, temperature=0.2, json_mode=False)


with gr.Blocks(title="Email Automation — Qwen2.5 ZeroGPU AI") as demo:
    gr.Markdown(
        "# 🤖 Email Automation — Self-Hosted Open-Source LLM (`Qwen/Qwen2.5-1.5B-Instruct`)\n"
        "Vận hành trên **Hugging Face ZeroGPU Free** (không dùng tunnel), cung cấp API `/gradio_api/call/chat` cho Render Backend."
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
        btn = gr.Button("Phân tích & Soạn trả lời (ZeroGPU)", variant="primary")
        out = gr.Textbox(label="Kết quả từ Qwen2.5-1.5B", lines=8)
        btn.click(fn=ui_analyze_email, inputs=[subj, body_box], outputs=out)

    # Endpoint API ẩn sạch sẽ để Backend NestJS gọi qua /gradio_api/call/chat
    with gr.Tab("API Bridge"):
        sys_in = gr.Textbox(label="system_prompt")
        usr_in = gr.Textbox(label="user_prompt")
        temp_in = gr.Number(value=0.2, label="temperature")
        json_in = gr.Checkbox(value=True, label="json_mode")
        api_out = gr.Textbox(label="output")
        api_btn = gr.Button("Invoke")
        api_btn.click(
            fn=api_chat_handler,
            inputs=[sys_in, usr_in, temp_in, json_in],
            outputs=api_out,
            api_name="chat",
        )

demo.queue().launch(server_name="0.0.0.0", server_port=7860)
