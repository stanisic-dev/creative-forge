# API + worker. The studio is a static site (GitHub Pages) and is not part of this image.
FROM node:25-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/schema/package.json packages/schema/
COPY packages/render/package.json packages/render/
COPY packages/pipeline/package.json packages/pipeline/
COPY apps/api/package.json apps/api/
COPY apps/studio/package.json apps/studio/
RUN npm ci --workspace @creative-forge/api --include-workspace-root --ignore-scripts --no-audit --no-fund

FROM node:25-bookworm-slim
ENV NODE_ENV=production DATA_DIR=/data PORT=8787
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages/pipeline packages/pipeline
COPY apps/api apps/api
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8787
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "apps/api/src/main.ts"]
