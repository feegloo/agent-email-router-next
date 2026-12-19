# syntax=docker/dockerfile:1
# A previous full release may supply the exact deployed weights.
ARG SOURCE=ollama/ollama:0.32.2
FROM ${SOURCE} AS source
ENV OLLAMA_MODEL=qwen3.5:0.8b
RUN set -eu; \
    if [ ! -f /root/.ollama/models/manifests/registry.ollama.ai/library/qwen3.5/0.8b ]; then \
      ollama serve >/tmp/build.log 2>&1 & pid=$!; \
      trap 'kill "$pid" || true' EXIT; \
      timeout 60 sh -c 'until ollama list >/dev/null 2>&1; do sleep 1; done'; \
      ollama pull "$OLLAMA_MODEL"; \
    fi
RUN set -eu; cd /usr/lib/ollama; du -sh *; \
    test -d cuda_v12; rm -rf cuda_v13 vulkan mlx_cuda_v13; du -sh *

FROM python:3.12-slim AS weights
RUN --mount=from=source,source=/root/.ollama/models,target=/input python - <<'PY'
import json, shutil, hashlib
from pathlib import Path
src, dst = Path('/input'), Path('/models')
manifest = Path('manifests/registry.ollama.ai/library/qwen3.5/0.8b')
data = json.loads((src / manifest).read_text())
data['layers'] = [l for l in data['layers'] if l['mediaType'] != 'application/vnd.ollama.image.projector']
assert any(l['mediaType'] == 'application/vnd.ollama.image.model' for l in data['layers'])
(dst / manifest).parent.mkdir(parents=True)
(dst / 'blobs').mkdir()
for layer in [data['config'], *data['layers']]:
    digest = layer['digest']
    path = Path('blobs') / digest.replace(':', '-')
    with (src / path).open('rb') as f:
        assert 'sha256:' + hashlib.file_digest(f, 'sha256').hexdigest() == digest
    shutil.copyfile(src / path, dst / path)
(dst / manifest).write_text(json.dumps(data))
PY

FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libopenblas0 && rm -rf /var/lib/apt/lists/*
COPY --from=source /usr/bin/ollama /usr/bin/ollama
COPY --from=source /usr/lib/ollama/ /usr/lib/ollama/
COPY --from=weights /models /root/.ollama/models
ENV OLLAMA_MODEL=qwen3.5:0.8b OLLAMA_HOST=0.0.0.0:11434 \
    NVIDIA_DRIVER_CAPABILITIES=compute,utility NVIDIA_VISIBLE_DEVICES=all \
    LD_LIBRARY_PATH=/usr/local/nvidia/lib:/usr/local/nvidia/lib64
COPY docker/ollama-entrypoint.sh /opt/ollama-entrypoint.sh
EXPOSE 11434
ENTRYPOINT ["/bin/sh", "/opt/ollama-entrypoint.sh"]
