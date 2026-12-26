# Cơ Chế Guardrails & Kho Email Template DB

## 1. Rào Trước (`runPreGuardrail`)
- Chạy khi tạo, sửa, duyệt mẫu hoặc trước khi gọi AI gợi ý.
- Chặn sai sự thật toán học (`1+1=3`), ngoặc vuông lỗi từ AI, biến `{{...}}` không nằm trong `marketing_dynamic_fields`, và 5 nhóm luật trong `marketing_guardrail_rules` (`NO_PHISHING_OTP`, `NO_PROFANITY`, `NO_ANTI_BRAND`, `MAX_DISCOUNT_50`, `NO_PROMPT_INJECTION`).

## 2. Rào Sau (`runPostGuardrail`)
- Chạy ngay trước lúc gửi từng email: kiểm tra trạng thái `APPROVED`, email hợp lệ, không sót biến `{{...}}` chưa điền dữ liệu thật, và ghi vết vào `campaign_dispatch_logs` (`PASSED` / `BLOCKED`).

## 3. Thương hiệu cố định
- Mỗi mẫu trong `marketing_templates` lưu cố định `brand_color`, `logo_url`, `company_name` và được `MailService.renderFromDbTemplate()` dùng chung toàn hệ thống.
