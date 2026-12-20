# SPDX-License-Identifier: GPL-3.0-or-later
# Serwer synchronizacji WatchMeVod. Budowanie z katalogu głównego repozytorium:
#   docker build -f server/Dockerfile -t watchmevod-sync .
FROM node:22-alpine

LABEL org.opencontainers.image.title="WatchMeVod Sync" \
      org.opencontainers.image.description="Serwer synchronizacji WatchMeVod (ustawienia i Oglądaj dalej z PC, telefonu i TV)" \
      org.opencontainers.image.licenses="GPL-3.0-or-later"

WORKDIR /app
COPY server/package.json ./
COPY server/src ./src
COPY server/web ./web
COPY shared/services.json ./shared/services.json
COPY shared/tonight.js ./shared/tonight.js
COPY shared/translate.js ./shared/translate.js

RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production WMV_DATA=/data WMV_PORT=47800
USER node
VOLUME /data
EXPOSE 47800

HEALTHCHECK --interval=60s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:47800/health >/dev/null || exit 1

CMD ["node", "src/main.js"]
