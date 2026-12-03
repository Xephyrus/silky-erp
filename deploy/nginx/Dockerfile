# Pin a patched stable nginx — do NOT use nginx:latest / floating "stable".
# nginx 1.30.8 includes fixes through CVE-2026-132779 (TLS 1.3 ssl_early_data DoS)
# and earlier 1.30.7+ advisories. Prefer alpine for smaller attack surface.
# Docs: https://nginx.org/en/security_advisories.html
# Image: https://hub.docker.com/_/nginx
FROM nginx:1.30.8-alpine

LABEL org.opencontainers.image.title="silky-erp-nginx" \
      org.opencontainers.image.description="Silky ERP reverse proxy (nginx 1.30.8-alpine secure pin)" \
      silky.nginx.version="1.30.8" \
      silky.nginx.channel="stable"

# Drop default site; ship our reverse-proxy config.
RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/nginx.conf

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/api/v1/health >/dev/null || exit 1
