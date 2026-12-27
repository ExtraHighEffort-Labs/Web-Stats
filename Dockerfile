FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base
FROM base AS dependencies
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund

FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS runtime
LABEL org.opencontainers.image.title="Web-Stats" org.opencontainers.image.version="0.2.0" org.opencontainers.image.licenses="Apache-2.0"
RUN apk add --no-cache 'libstdc++>=15.2.0-r9' 'libgcc>=15.2.0-r9' \
    'busybox>=1.38.0-r13' 'busybox-binsh>=1.38.0-r13' 'ssl_client>=1.38.0-r13' \
    && addgroup -g 1000 node && adduser -D -u 1000 -G node node
COPY --from=base /usr/local/bin/node /usr/local/bin/node
COPY --from=base /usr/local/LICENSE /usr/local/share/doc/node/LICENSE
ENV NODE_ENV=production WS_DATA=/data WS_LOG_DIR=/logs WS_BIND=0.0.0.0 WS_CONTAINER=1
WORKDIR /srv/web-stats
RUN mkdir -p /data /logs && chown node:node /data && chmod 700 /data
COPY --from=dependencies /build/node_modules/web-vitals/dist/web-vitals.iife.js ./node_modules/web-vitals/dist/web-vitals.iife.js
COPY --from=dependencies /build/node_modules/web-vitals/package.json /build/node_modules/web-vitals/LICENSE ./node_modules/web-vitals/
COPY package.json package-lock.json LICENSE NOTICE THIRD-PARTY-NOTICES.md ./
COPY src/geo.mjs src/insights.mjs src/core.mjs src/collect.mjs src/costs.mjs src/demo.mjs src/monitor.mjs src/notifications.mjs src/reports.mjs src/reader.mjs src/check.mjs src/jobs.mjs src/nginx.mjs src/server.mjs src/store.mjs src/cli.mjs ./src/
COPY web/index.html web/ui.js web/style.css web/tracker.js ./web/
COPY src/releases.mjs src/delivery.mjs src/downloads.mjs src/download-demo.mjs ./src/
COPY web/downloads.js web/downloads.css ./web/
COPY distribution.example.json ./
USER node
EXPOSE 4317
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD ["node","src/check.mjs"]
CMD ["node","src/cli.mjs","serve"]
