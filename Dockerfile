# syntax=docker/dockerfile:1

# ---------- build ----------
FROM node:24-alpine AS build
WORKDIR /app
ENV CI=true
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
RUN npm run build

# ---------- runtime ----------
FROM node:24-alpine AS runtime
RUN echo "os-refresh 2026-12-08" && apk upgrade --no-cache
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000
COPY --from=build /app/dist ./dist
COPY server.js ./server.js
RUN addgroup -S voz && adduser -S voz -G voz && chown -R voz:voz /app
USER voz
EXPOSE 3000
CMD ["node", "server.js"]
