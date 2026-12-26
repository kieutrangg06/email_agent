# Backend REST API Reference (`/api/v1`)

## Marketing & Guardrails (`/api/v1/marketing`)
- `GET /templates`, `POST /templates`, `PATCH /templates/:id/review` (`AdminGuard`)
- `POST /templates/:id/score`, `POST /templates/suggest-ai`
- `GET/POST/DELETE /dynamic-fields`
- `GET/POST/PATCH/DELETE /guardrail-rules`
- `GET/POST /campaigns`, `POST /campaigns/:id/score`, `POST /campaigns/:id/preview`, `POST /campaigns/:id/trigger-via-n8n`, `POST /n8n-trigger`

## Mail & AI
- `POST /api/v1/mail/dispatch`
- `POST /api/v1/ai/n8n/*` & `POST /api/v1/ai/process-inbound`

## Helpdesk, Drafts, CRM & Finance
- `/api/v1/tickets/*`, `/api/v1/drafts/*`, `/api/v1/crm/*`, `/api/v1/finance/*`, `/api/v1/audit/*`
