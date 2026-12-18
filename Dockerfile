# O4O Retail 운영 이미지: 웹 앱(SPA) + API + MCP + 공개 페이지를 한 서비스로 낸다 (ADR-0003).
# 같은 이미지로 Cloud Run Jobs(마이그레이션·구독 갱신·파일 정리)도 실행한다.
# 비밀값은 이미지에 넣지 않는다. 실행 때 Secret Manager 에서 환경변수로 받는다.

# 서명된 공용 zip을 확인하는 서비스별 Windows 첫 설치기. 빌드 도구는 운영 이미지에 넣지 않는다.
FROM golang:1.25-bookworm AS pcsetup
WORKDIR /setup
COPY tools/pc-setup/ ./
RUN gofmt -w *.go && GO111MODULE=off go test . \
  && GO111MODULE=off GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w -H=windowsgui" -o /setup/O4O-Retail-Setup.exe . \
  && GO111MODULE=off GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w -H=windowsgui -X main.service=retailtok" -o /setup/retailtok-Setup.exe .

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
COPY --from=pcsetup /setup/*.exe ./web/
# MCP 점검·응답 시간 측정(바깥 의존성 없는 한 파일). 서울 지역 작업에서 국내 응답 시간을 잴 때 쓴다:
#   gcloud run jobs execute retailtok-ops --region asia-northeast3 --wait --args tools/mcp-check.mjs,https://retailtok.co.kr/mcp,--runs,200
COPY scripts/mcp-check.mjs ./tools/mcp-check.mjs
USER node
EXPOSE 8080
# Jobs: node tools/mcp-check.mjs <MCP 주소> | node dist/db/migrate.js | node dist/scripts/billing-renew.js | node dist/scripts/storage.js purge-closed
CMD ["node", "--enable-source-maps", "dist/server.js"]
