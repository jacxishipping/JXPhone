#!/system/bin/sh
set -eu

# 1. Enforce strict container egress isolation (block host metadata & lateral scans)
/usr/local/bin/iptables-isolation.sh

# 2. Configure per-device SOCKS5/HTTP transparent proxy via tun2socks or redsocks if provided
if [ -n "${PROXY_SOCKS5_URL:-}" ]; then
  echo "[droidgrid] Configuring transparent egress proxy: ${PROXY_SOCKS5_URL}"
  if command -v tun2socks >/dev/null 2>&1; then
    ip tuntap add mode tun dev tun0 || true
    ip addr add 198.18.0.1/15 dev tun0 || true
    ip link set dev tun0 up
    tun2socks -device tun0 -proxy "${PROXY_SOCKS5_URL}" -loglevel warning &
    ip route replace default via 198.18.0.1 dev tun0 metric 50 || true
  fi
fi

# 3. Boot Android init with per-tenant hardware properties
exec /init \
  qemu=1 \
  androidboot.hardware=redroid \
  androidboot.redroid_width="${ANDROID_WIDTH:-1080}" \
  androidboot.redroid_height="${ANDROID_HEIGHT:-2400}" \
  androidboot.redroid_dpi="${ANDROID_DPI:-420}" \
  androidboot.redroid_gpu_mode="${ANDROID_GPU_MODE:-guest}" \
  androidboot.serialno="${DEVICE_ANDROID_ID:-droidgrid0001}" \
  ro.ril.oem.imei="${DEVICE_IMEI:-358240051111110}"
