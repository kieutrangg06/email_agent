---
title: Email Automation Qwen2.5 AI
emoji: 🤖
colorFrom: indigo
colorTo: pink
sdk: gradio
sdk_version: 5.9.1
app_file: app.py
pinned: false
---

# Email Automation — Self-Hosted Open-Source LLM (CPU Free Unlimited)

Chạy mô hình **`Qwen/Qwen2.5-1.5B-Instruct`** (bản lượng tử hóa `Q4_K_M` GGUF qua `llama-cpp-python`) trên **Hugging Face CPU Basic Free (16GB RAM, không giới hạn lượt gọi)** — không dùng Docker trả phí, không dùng tunnel, không bị giới hạn quota ZeroGPU.

Cung cấp đồng thời:
- Giao diện Web Gradio kiểm thử trực quan
- REST API `/gradio_api/call/chat` để Render Backend (`OLLAMA_BASE_URL`) gọi từ xa.
