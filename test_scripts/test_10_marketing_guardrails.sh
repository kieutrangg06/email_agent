#!/usr/bin/env bash
set -euo pipefail
BASE_URL="${BASE_URL:-https://kieutrang.me}"

echo "1. Checking public dynamic fields & guardrail rules..."
curl -sf "$BASE_URL/api/v1/marketing/dynamic-fields" | head -c 300; echo ""
curl -sf "$BASE_URL/api/v1/marketing/guardrail-rules" | head -c 300; echo ""

echo "2. Checking health endpoint..."
curl -sf "$BASE_URL/api/v1/health"; echo ""
