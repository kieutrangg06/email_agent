FROM ollama/ollama:latest

# Tạo thư mục ghi được cho non-root user (UID 1000) mặc định của Hugging Face Spaces
RUN mkdir -p /data/ollama /app && chmod -R 777 /data/ollama /app

ENV HOME=/data/ollama \
    OLLAMA_MODELS=/data/ollama \
    OLLAMA_HOST=0.0.0.0:7860 \
    OLLAMA_ORIGINS=* \
    OLLAMA_KEEP_ALIVE=24h \
    OLLAMA_NUM_PARALLEL=2 \
    DEFAULT_MODEL=qwen2.5:1.5b

# Tải sẵn model qwen2.5:1.5b vào image để khởi động tức thì (không cần tải lại khi thức dậy)
RUN ollama serve >/tmp/ollama-build.log 2>&1 & \
    PID=$!; \
    i=0; \
    while [ "$i" -lt 30 ]; do \
      if ollama list >/dev/null 2>&1; then break; fi; \
      i=$((i + 1)); \
      sleep 1; \
    done; \
    ollama pull "${DEFAULT_MODEL}"; \
    kill "$PID" 2>/dev/null || true; \
    wait "$PID" 2>/dev/null || true; \
    chmod -R 777 /data/ollama

COPY start.sh /app/start.sh
RUN chmod +x /app/start.sh

EXPOSE 7860

ENTRYPOINT ["/bin/sh", "/app/start.sh"]
