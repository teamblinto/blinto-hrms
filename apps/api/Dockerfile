FROM node:24-alpine AS builder

WORKDIR /workspace
RUN corepack enable

COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @repo/api... build
RUN pnpm --filter @repo/api deploy --prod /output/api

FROM node:24-alpine AS runner

ENV NODE_ENV=production
WORKDIR /app

RUN addgroup -S app && adduser -S app -G app
COPY --from=builder --chown=app:app /output/api ./

USER app
EXPOSE 3000

CMD ["node", "dist/main.js"]
