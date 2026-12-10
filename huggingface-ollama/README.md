---
title: Email Automation Ollama AI
emoji: 🤖
colorFrom: indigo
colorTo: pink
sdk: docker
app_port: 7860
pinned: false
---

# Email Automation — Self-Hosted Ollama LLM (Hugging Face Spaces)

Container chạy **Ollama** mở API công khai trực tiếp qua HTTPS cổng `7860` của Hugging Face Spaces (**không dùng tunnel**), phục vụ cho Backend NestJS (`OLLAMA_BASE_URL`) trên Render Cloud.

- **Model mặc định:** `qwen2.5:1.5b`
- **Kiểm tra trạng thái:** `GET /api/tags`
- **Chat JSON:** `POST /api/chat`
