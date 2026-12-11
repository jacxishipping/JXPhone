# Hardened Redroid Android 14 Container with Proxy Routing & Metadata Isolation
ARG REDROID_TAG=14.0.0-latest
FROM redroid/redroid:${REDROID_TAG}

LABEL maintainer="DroidGrid Platform Engineering" \
      description="Isolated virtual Android 14 runtime with per-device SOCKS5/HTTP proxy injection and dynamic hardware identity"

# Install minimal network isolation utilities (tun2socks / redsocks / iptables)
# Note: Production bare-metal images copy statically linked binaries for minimal attack surface.
COPY entrypoint.sh /usr/local/bin/droidgrid-entrypoint.sh
COPY iptables-isolation.sh /usr/local/bin/iptables-isolation.sh
RUN chmod +x /usr/local/bin/droidgrid-entrypoint.sh /usr/local/bin/iptables-isolation.sh

ENV ANDROID_WIDTH=1080 \
    ANDROID_HEIGHT=2400 \
    ANDROID_DPI=420 \
    ANDROID_GPU_MODE=guest \
    PROXY_SOCKS5_URL="" \
    BLOCK_METADATA_CIDR="169.254.169.254/32"

VOLUME ["/data"]
EXPOSE 5555

ENTRYPOINT ["/usr/local/bin/droidgrid-entrypoint.sh"]
