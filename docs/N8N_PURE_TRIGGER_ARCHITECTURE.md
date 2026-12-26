# Kiến Trúc 9 Luồng n8n Thuần Trigger → Backend

Toàn bộ 9 workflow trên `https://n8n.kieutrang.me` có `emailSend = 0` và `aiAgent = 0`:

- **AI Endpoints (`/api/v1/ai/n8n/*`):** `spam-check`, `triage`, `extract-ticket`, `optimize-query`, `draft-reply`, `executive-digest`, `crm-extract`, `crm-categorize`, `invoice-ocr`.
- **Mail Dispatch (`/api/v1/mail/dispatch`):** Nhận `template_type` (`TICKET_ALERT`, `TICKET_ACK`, `TICKET_REPLY`, `EXEC_DIGEST`, `SALES_LEAD`, `INVOICE_ALERT`) + `template_vars`, bọc mẫu DB cố định và chạy Guardrail trước khi gửi.
- **Luồng 8 (`flow08_automated_followup.json`):** Rút gọn còn 5 nodes thuần Trigger (`Webhook` + `Daily 09:00 Schedule`) gọi `/api/v1/marketing/n8n-trigger`.
