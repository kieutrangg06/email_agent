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

# Email Automation — Self-Hosted Open-Source LLM (Gradio Free Space)

Chạy mô hình **`Qwen2.5-1.5B-Instruct` (GGUF Q4_K_M)** hoàn toàn miễn phí trên **Hugging Face Gradio Space** (không dùng Docker trả phí, không dùng tunnel), cung cấp đồng thời:
- Giao diện Web Gradio để kiểm thử trực tiếp
- REST API tương thích chuẩn Ollama (`GET /api/tags`, `POST /api/chat`) để Render Backend (`OLLAMA_BASE_URL`) gọi về trực tiếp qua HTTPS.
