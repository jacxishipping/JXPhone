#!/system/bin/sh
set -eu

# Block access to Cloud Provider Metadata Services (AWS/GCP/Azure IMDS)
if command -v iptables >/dev/null 2>&1; then
  iptables -A OUTPUT -d 169.254.169.254/32 -j REJECT --reject-with icmp-net-unreachable || true
  iptables -A OUTPUT -d 169.254.170.2/32 -j REJECT --reject-with icmp-net-unreachable || true
  iptables -A OUTPUT -d metadata.google.internal -j REJECT || true

  # Block RFC1918 lateral container-to-container scanning on Android isolated bridge
  # Allow only gateway DNS and ADB port 5555 inbound from orchestrator/vision-streamer
  iptables -A OUTPUT -d 172.29.0.0/16 -p tcp --dport 5555 -j DROP || true
  iptables -A OUTPUT -d 172.28.0.0/24 -j DROP || true
fi
