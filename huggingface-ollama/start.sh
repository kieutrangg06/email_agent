#!/bin/sh
set -e

MODEL="${DEFAULT_MODEL:-qwen2.5:1.5b}"

# Đảm bảo Ollama bind 0.0.0.0:7860 theo chuẩn Hugging Face Spaces
export OLLAMA_HOST="0.0.0.0:7860"
export OLLAMA_ORIGINS="*"

ollama serve &
SERVER_PID=$!

# Đợi server sẵn sàng rồi đảm bảo model đã có sẵn
i=0
while [ "$i" -lt 30 ]; do
  if ollama list >/dev/null 2>&1; then
    break
  fi
  i=$((i + 1))
  sleep 1
done

if ! ollama list | grep -q "$MODEL"; then
  echo "Pulling $MODEL..."
  ollama pull "$MODEL" || true
fi

wait "$SERVER_PID"
