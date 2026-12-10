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

# Email Automation — Self-Hosted Open-Source LLM (ZeroGPU Free)

Chạy mô hình **`Qwen/Qwen2.5-1.5B-Instruct`** trực tiếp trên hạ tầng **Hugging Face ZeroGPU Free** (không dùng Docker trả phí, không dùng tunnel), cung cấp đồng thời:
- Giao diện Web Gradio kiểm thử trực tiếp
- REST API `/gradio_api/call/chat` để Render Backend (`OLLAMA_BASE_URL`) gọi từ xa.
