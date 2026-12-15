# One-container deployment

Runs a QNX guest (QEMU), the backend and the built frontend in one container on port 7860. Built for a Hugging Face
Docker Space, but it runs anywhere Docker does.

```
docker build -f deploy/space/Dockerfile -t pulsebudget-space .
docker run --rm -p 7860:7860 -v /path/to/assets:/home/user/assets:ro pulsebudget-space
```

Add `--device /dev/kvm` for hardware virtualisation. Without it the guest CPU is emulated: runs still work, but
latencies are higher and noisier.

## Guest assets

Not in this repository and not in the image. `start.sh` reads them from `/home/user/assets`, or downloads them from the
private Hugging Face dataset repo named by `PB_ASSETS_REPO` using `HF_TOKEN`.

| File | What it is |
|---|---|
| `disk-qemu`, `ifs.bin` | QNX image from `mkqnximage --type=qemu --arch=x86_64 --sshd-pregen=yes --ssh-ident=<key>.pub` |
| `pulsebudget_engine` | `native/build/x86_64/pulsebudget_engine` (`make` in `native/` with the QNX SDP environment) |
| `pulsebudget_qnx` | Private SSH key matching the `--ssh-ident` public key (root login on the guest) |
| `seed.tar.gz` | Optional: a stored `data/` directory to start with |

Check your QNX licence before hosting the image on a third-party service, and keep the assets repo private.

## Settings

| Variable | Default | Purpose |
|---|---|---|
| `PB_ASSETS_REPO`, `HF_TOKEN` | unset | Where to download the guest assets from |
| `PB_SEED_ON_BOOT` | `1` | Measure a baseline set of real runs at startup when no experiments are stored |
| `PB_ENVIRONMENT_NOTE` | unset | One line shown at the top of the dashboard about this instance |
| `PB_ACCESS_PASSWORD` | unset | Require HTTP Basic credentials with this password. The API has no other authentication |
| `PB_GUEST_CPUS`, `PB_GUEST_RAM` | `2`, `1G` | Guest size |

The guest's SSH host key is recorded on first contact over loopback inside the container; the backend then verifies it
on every connection.
