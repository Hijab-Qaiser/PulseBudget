#!/usr/bin/env bash
# Boots the QNX guest under QEMU, waits for its SSH, then starts the backend
# (which also serves the frontend) on port 7860.
#
# Needs in $PB_ASSETS_DIR, either mounted or fetched from the private dataset
# repo named by $PB_ASSETS_REPO using $HF_TOKEN:
#   disk-qemu            QNX disk image (mkqnximage --type=qemu --arch=x86_64)
#   ifs.bin              its boot image
#   pulsebudget_engine   native engine built for QNX x86_64
#   pulsebudget_qnx      private SSH key authorised for root on the guest
#   seed.tar.gz          optional: stored experiments to start with
set -euo pipefail

ASSETS="${PB_ASSETS_DIR:-/home/user/assets}"
RUN_DIR="${PB_RUN_DIR:-/home/user/run}"
DATA="${PB_DATA_DIR:-/home/user/data}"
SSH_PORT=2222
mkdir -p "$ASSETS" "$RUN_DIR" "$DATA"

if [ ! -f "$ASSETS/disk-qemu" ] && [ -n "${PB_ASSETS_REPO:-}" ]; then
  echo "[start] fetching guest assets from $PB_ASSETS_REPO"
  python - <<PY
import os
from huggingface_hub import snapshot_download
snapshot_download(repo_id=os.environ["PB_ASSETS_REPO"], repo_type="dataset",
                  token=os.environ.get("HF_TOKEN"), local_dir="$ASSETS")
PY
fi

guest_ready=0
if [ -f "$ASSETS/disk-qemu" ] && [ -f "$ASSETS/ifs.bin" ]; then
  # The guest writes to its disk, so it runs on a private copy.
  cp "$ASSETS/disk-qemu" "$RUN_DIR/disk-qemu"
  install -m 600 "$ASSETS/pulsebudget_qnx" "$RUN_DIR/pulsebudget_qnx"

  if [ -w /dev/kvm ]; then accel=(-enable-kvm -cpu host); echo "[start] QEMU with KVM"
  else accel=(-accel tcg,thread=multi -cpu max); echo "[start] QEMU without KVM: the guest CPU is emulated"; fi

  qemu-system-x86_64 "${accel[@]}" -smp "${PB_GUEST_CPUS:-2}" -m "${PB_GUEST_RAM:-1G}" \
    -kernel "$ASSETS/ifs.bin" \
    -drive "file=$RUN_DIR/disk-qemu,format=raw,if=ide,id=drv0" \
    -netdev "user,id=net0,hostfwd=tcp:127.0.0.1:${SSH_PORT}-:22" -device virtio-net-pci,netdev=net0 \
    -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 \
    -display none -monitor none -serial "file:$RUN_DIR/guest-console.log" &

  # The guest was started by this script and is reached over loopback only, so
  # its host key is recorded on first contact; the backend then verifies it.
  echo "[start] waiting for the guest's SSH"
  for _ in $(seq 1 "${PB_GUEST_BOOT_TIMEOUT_S:-240}"); do
    if ssh-keyscan -T 2 -p "$SSH_PORT" 127.0.0.1 2>/dev/null > "$RUN_DIR/known_hosts.tmp" && [ -s "$RUN_DIR/known_hosts.tmp" ]; then
      mv "$RUN_DIR/known_hosts.tmp" "$RUN_DIR/known_hosts"; guest_ready=1; break
    fi
    sleep 1
  done
  [ "$guest_ready" = 1 ] && echo "[start] guest is up" || echo "[start] guest did not answer in time; starting the backend anyway"

  export PB_QNX_HOST=127.0.0.1 PB_QNX_PORT="$SSH_PORT" PB_QNX_USER="${PB_QNX_USER:-root}"
  export PB_SSH_KEY_PATH="$RUN_DIR/pulsebudget_qnx" PB_SSH_KNOWN_HOSTS="$RUN_DIR/known_hosts"
  export PB_LOCAL_ENGINE_PATH="$ASSETS/pulsebudget_engine"
else
  echo "[start] no guest image found: starting without a QNX guest"
fi

if [ -f "$ASSETS/seed.tar.gz" ] && [ -z "$(ls -A "$DATA" 2>/dev/null)" ]; then
  echo "[start] restoring stored experiments"
  tar -xzf "$ASSETS/seed.tar.gz" -C "$DATA"
fi

# Unless stored experiments were restored, measure a baseline set on this guest.
if [ "${PB_SEED_ON_BOOT:-1}" = 1 ] && [ "$guest_ready" = 1 ]; then
  python /home/user/app/seed.py "http://127.0.0.1:${PORT:-7860}" &
fi

cd /home/user/app/backend
exec python -m uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-7860}"
