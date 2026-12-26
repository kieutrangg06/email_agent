# Vận Hành Azure VPS & CI/CD

- **Domain:** `https://kieutrang.me` (Frontend `:3000` + Backend `:4000` qua Nginx) và `https://n8n.kieutrang.me` (n8n `:5678`).
- **Containers:** `email_frontend_prod`, `email_backend_prod`, `email_n8n_prod`.
- **CI/CD:** `.github/workflows/ci-cd.yml` build multi-stage Docker images, đẩy lên Docker Hub và SSH deploy vào Azure VPS qua `pull_and_run_prod.sh`.
- **Keep-Alive:** `.github/workflows/keep-alive.yml` ping `/api/v1/health` hằng ngày giữ Supabase không ngủ.
