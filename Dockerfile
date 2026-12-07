# O4O Retail 운영 이미지: 웹 앱(SPA) + API + MCP + 공개 페이지를 한 서비스로 낸다 (ADR-0003).
# 같은 이미지로 Cloud Run Jobs(마이그레이션·구독 갱신·파일 정리)도 실행한다.
# 비밀값은 이미지에 넣지 않는다. 실행 때 Secret Manager 에서 환경변수로 받는다.

FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .nvmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter @o4o-retail/api... --filter @o4o-retail/web...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web apps/web
RUN pnpm --filter @o4o-retail/web build && pnpm --filter @o4o-retail/api build
# 실행에 필요한 npm 의존성만 따로 모은다(워크스페이스 패키지는 번들에 포함됨)
RUN pnpm --filter @o4o-retail/api deploy --prod --legacy /out \
  && rm -rf /out/src /out/test /out/scripts /out/drizzle.config.* /out/tsconfig*.json /out/vitest.config.*

FROM node:22-bookworm-slim
ENV NODE_ENV=production TZ=UTC PORT=8080 WEB_DIST_DIR=/app/web
WORKDIR /app
COPY --from=build /out/package.json ./package.json
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /src/apps/api/dist ./dist
COPY --from=build /src/apps/api/drizzle ./drizzle
COPY --from=build /src/apps/web/dist ./web
USER node
EXPOSE 8080
# Jobs: node dist/db/migrate.js | node dist/scripts/billing-renew.js | node dist/scripts/storage.js purge-closed
CMD ["node", "--enable-source-maps", "dist/server.js"]
