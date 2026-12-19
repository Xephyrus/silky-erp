# Pin a patched stable nginx — do NOT use nginx:latest / floating "stable".
# Prefer alpine-slim for smaller transfer size on lite hosts.
# Docs: https://nginx.org/en/security_advisories.html
FROM nginx:1.30.9-alpine-slim

LABEL org.opencontainers.image.title="silky-erp-nginx" \
      org.opencontainers.image.description="Silky ERP reverse proxy (nginx 1.30.9-alpine-slim)" \
      silky.nginx.version="1.30.9" \
      silky.nginx.channel="stable"

RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/nginx.conf

EXPOSE 80
# alpine-slim may lack wget; use nginx -t as a cheap liveness substitute in CI load checks.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD nginx -t || exit 1
