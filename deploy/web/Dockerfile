# syntax=docker/dockerfile:1
# o4o-화장품 웹 — 화면 네 개(대표 · 매장 · 공급자 · 운영자)를 한 이미지(Cloud Run 서비스 하나)로 서빙한다.
# 들어온 주소(Host)로 화면을 고른다(deploy/web/default.conf.template).
# 빌드: 저장소 루트에서 `docker build -f deploy/web/Dockerfile .`

FROM node:22.23.4-alpine AS builder
WORKDIR /app
# proxy_ca: 사내 · 관리형 환경 프록시 CA(선택). 이미지 층에는 남지 않는다. CI 에서는 쓰지 않는다.
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    npm install -g --ignore-scripts pnpm@10.25.0

# 의존성 먼저(캐시) — 워크스페이스 매니페스트만 복사
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/web-shared/package.json packages/web-shared/
COPY apps/web-main/package.json apps/web-main/
COPY apps/web-store/package.json apps/web-store/
COPY apps/web-supplier/package.json apps/web-supplier/
COPY apps/web-admin/package.json apps/web-admin/
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    pnpm install --frozen-lockfile

COPY . .

# 브라우저가 부를 API 주소. 운영은 같은 사이트의 api 호스트(로그인 쿠키 1st-party).
ARG VITE_API_BASE_URL=https://api.cosmecare.co.kr
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
# 문의 창구 · 사업자 정보(바닥글 · 이용 안내). 값은 저장소에 두지 않고 배포 때 GitHub 저장소 변수로 넣는다.
# 비어 있으면 화면에서 그 줄을 숨긴다. 화면에 그대로 공개되는 값만 넣는다(비밀값 금지).
ARG VITE_CONTACT_EMAIL=""
ARG VITE_CONTACT_PHONE=""
ARG VITE_CONTACT_HOURS=""
ARG VITE_BIZ_NAME=""
ARG VITE_BIZ_OWNER=""
ARG VITE_BIZ_REG_NO=""
ARG VITE_BIZ_MAIL_ORDER_NO=""
ARG VITE_BIZ_ADDRESS=""
ENV VITE_CONTACT_EMAIL=$VITE_CONTACT_EMAIL \
    VITE_CONTACT_PHONE=$VITE_CONTACT_PHONE \
    VITE_CONTACT_HOURS=$VITE_CONTACT_HOURS \
    VITE_BIZ_NAME=$VITE_BIZ_NAME \
    VITE_BIZ_OWNER=$VITE_BIZ_OWNER \
    VITE_BIZ_REG_NO=$VITE_BIZ_REG_NO \
    VITE_BIZ_MAIL_ORDER_NO=$VITE_BIZ_MAIL_ORDER_NO \
    VITE_BIZ_ADDRESS=$VITE_BIZ_ADDRESS
RUN pnpm -r run build \
    && mkdir -p /out \
    && cp -r apps/web-main/dist /out/main \
    && cp -r apps/web-store/dist /out/store \
    && cp -r apps/web-supplier/dist /out/supplier \
    && cp -r apps/web-admin/dist /out/admin

FROM nginx:1.28-alpine AS runner
COPY --from=builder /out /usr/share/nginx/html
RUN chmod -R a+rX /usr/share/nginx/html
COPY --chmod=644 deploy/web/default.conf.template /etc/nginx/templates/default.conf.template
COPY --chmod=644 deploy/web/nginx.conf /etc/nginx/nginx.conf
RUN chmod 755 /etc/nginx/templates \
    && chown nginx:nginx /etc/nginx/conf.d /etc/nginx/conf.d/default.conf

# Cloud Run 이 PORT 를 준다. envsubst 는 PORT 만 바꿔 nginx 변수($host 등)는 그대로 둔다.
ENV PORT=8080
ENV NGINX_ENVSUBST_FILTER=^PORT$
USER 101
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
