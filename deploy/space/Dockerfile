# PulseBudget in one container: QNX guest (QEMU) + backend + built frontend.
# Built for a Hugging Face Docker Space (runs as uid 1000, serves on 7860), but
# works anywhere Docker does. Build from the repository root:
#   docker build -f deploy/space/Dockerfile -t pulsebudget-space .
#
# The QNX disk image, the engine binary and the SSH key are NOT in this image.
# start.sh fetches them at boot from a private Hugging Face dataset repo, or
# reads them from a mounted directory (see deploy/space/README.md).

FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM python:3.11-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends qemu-system-x86 openssh-client \
 && rm -rf /var/lib/apt/lists/* \
 && useradd -m -u 1000 user
WORKDIR /home/user/app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt huggingface_hub
COPY backend/app backend/app
COPY --from=web /web/dist frontend/dist
COPY deploy/space/start.sh deploy/space/seed.py ./
RUN mkdir -p /home/user/assets /home/user/data /home/user/run && chown -R user:user /home/user
USER user
ENV HOME=/home/user \
    PYTHONUNBUFFERED=1 \
    PB_ASSETS_DIR=/home/user/assets \
    PB_DATA_DIR=/home/user/data \
    PB_FRONTEND_DIST=/home/user/app/frontend/dist \
    PB_STARTUP_STATUS_FILE=/home/user/run/startup-status
EXPOSE 7860
CMD ["bash", "start.sh"]
