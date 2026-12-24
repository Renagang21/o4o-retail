# API 목록 (코드에서 생성)

> 이 문서는 `apps/api/src/reference.ts` 가 소스 코드의 라우트 등록을 읽어 만든다. 손으로 고치지 않는다.
> 다시 만들기: `pnpm --filter @o4o-retail/api docs:reference`. 시험(`test/reference.test.ts`)이 코드와 같은지 확인한다.
>
> 접근: `사업체 권한 x` = 작업공간(X-Org-Id) 구성원 중 그 권한이 있는 역할만, `플랫폼 운영자` = 운영자 계정만,
> `로그인` = 로그인한 회원, `공개` = 로그인 없이, `처리 코드에서 확인` = 인증 라이브러리·MCP·결제 알림처럼 처리 코드가 따로 확인한다.
> 로그인·소셜 로그인(`/api/auth/*`)과 MCP OAuth 주소는 인증 라이브러리가 만들어 이 목록에 없다.

전체 398개

## /

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/` | 처리 코드에서 확인 | modules/public-pages.ts |

## /:key(^[0-9a-f]{32}).txt

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/:key(^[0-9a-f]{32}).txt` | 처리 코드에서 확인 | modules/public-pages.ts |

## /.well-known

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/.well-known/openai-apps-challenge` | 처리 코드에서 확인 | mcp.ts |

## /api/admin/ai

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/ai/settings` | 관리 업무 `admin.ai` | modules/ai.ts |
| POST | `/api/admin/ai/settings` | 관리 업무 `admin.ai` | modules/ai.ts |
| GET | `/api/admin/ai/usage` | 관리 업무 `usage.ai` | modules/ai.ts |

## /api/admin/alerts

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/alerts` | 관리 업무 `home.alerts` | modules/ops.ts |

## /api/admin/audit

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/audit` | 관리 업무 `admin.audit` | modules/admin-tasks.ts |

## /api/admin/auth-events

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/auth-events` | 관리 업무 `admin.security` | modules/account.ts |

## /api/admin/billing

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/billing` | 관리 업무 `usage.billing` | modules/billing.ts |
| GET | `/api/admin/billing/payments` | 관리 업무 `usage.billing` | modules/billing.ts |
| POST | `/api/admin/billing/price` | 관리 업무 `admin.billing.price` | modules/billing.ts |

## /api/admin/campaigns

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/campaigns` | 관리 업무 `cooperation.campaigns` | modules/cooperation.ts |
| POST | `/api/admin/campaigns/:id/visibility` | 관리 업무 `cooperation.campaigns` | modules/cooperation.ts |

## /api/admin/community

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/community/articles` | 관리 업무 `content.community` | modules/community.ts |
| POST | `/api/admin/community/articles` | 관리 업무 `content.community` | modules/community.ts |
| POST | `/api/admin/community/articles/:id` | 관리 업무 `content.community` | modules/community.ts |
| GET | `/api/admin/community/comments` | 관리 업무 `content.community` | modules/community.ts |
| POST | `/api/admin/community/comments/:id/moderate` | 관리 업무 `content.community` | modules/community.ts |
| GET | `/api/admin/community/forum-requests` | 관리 업무 `content.community` | modules/community.ts |
| POST | `/api/admin/community/forum-requests/:id/:decision` | 관리 업무 `content.community` | modules/community.ts |
| GET | `/api/admin/community/forums` | 관리 업무 `content.community` | modules/community.ts |
| POST | `/api/admin/community/forums` | 관리 업무 `admin.community.forums` | modules/community.ts |
| POST | `/api/admin/community/forums/:id/archive` | 관리 업무 `admin.community.forums` | modules/community.ts |
| GET | `/api/admin/community/posts` | 관리 업무 `content.community` | modules/community.ts |
| POST | `/api/admin/community/posts/:id/moderate` | 관리 업무 `content.community` | modules/community.ts |
| GET | `/api/admin/community/reports` | 관리 업무 `content.community` | modules/community.ts |
| POST | `/api/admin/community/reports/:id/resolve` | 관리 업무 `content.community` | modules/community.ts |

## /api/admin/connections

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/connections` | 관리 업무 `admin.system` | modules/getting-started.ts |

## /api/admin/contracts

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/contracts` | 관리 업무 `usage.contracts` | modules/contract.ts |

## /api/admin/creators

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/admin/creators/:userId/visibility` | 관리 업무 `cooperation.campaigns` | modules/cooperation.ts |

## /api/admin/funding-accounts

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/admin/funding-accounts/:id/review` | 관리 업무 `cooperation.funding_accounts` | modules/cooperation.ts |

## /api/admin/fundings

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/fundings` | 관리 업무 `cooperation.fundings` | modules/cooperation.ts |
| GET | `/api/admin/fundings/:id` | 관리 업무 `cooperation.fundings` | modules/cooperation.ts |
| POST | `/api/admin/fundings/:id/entries` | 관리 업무 `cooperation.fundings` | modules/cooperation.ts |
| POST | `/api/admin/fundings/:id/review` | 관리 업무 `cooperation.fundings` | modules/cooperation.ts |

## /api/admin/history

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/history/mine` | 관리 업무 `home.overview` | modules/admin-tasks.ts |

## /api/admin/inquiries

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/inquiries` | 관리 업무 `support.inquiries` | modules/support.ts |
| POST | `/api/admin/inquiries/:id/answer` | 관리 업무 `support.inquiries` | modules/support.ts |

## /api/admin/jobs

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/jobs` | 관리 업무 `home.jobs` | modules/mail.ts |

## /api/admin/legal-profile

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/legal-profile` | 관리 업무 `admin.legal` | modules/legal.ts |
| POST | `/api/admin/legal-profile` | 관리 업무 `admin.legal` | modules/legal.ts |

## /api/admin/mail

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/mail` | 관리 업무 `support.mail` | modules/mail.ts |

## /api/admin/organizations

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/organizations` | 관리 업무 `members.orgs.read` | modules/organizations.ts |
| POST | `/api/admin/organizations/:id/:decision` | 관리 업무(처리 코드에서 고름) | modules/organizations.ts |
| GET | `/api/admin/organizations/:id/detail` | 관리 업무 `members.orgs.read` | modules/organizations.ts |
| POST | `/api/admin/organizations/:id/sandbox` | 관리 업무 `admin.orgs.sandbox` | modules/organizations.ts |
| POST | `/api/admin/organizations/:id/termination` | 관리 업무 `admin.orgs.termination` | modules/contract.ts |
| POST | `/api/admin/organizations/:id/termination/cancel` | 관리 업무 `admin.orgs.termination` | modules/contract.ts |

## /api/admin/overview

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/overview` | 관리 업무 `home.overview` | modules/support.ts |

## /api/admin/payments

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/admin/payments/:id/refund` | 관리 업무 `admin.billing.refund` | modules/billing.ts |
| GET | `/api/admin/payments/:id/refund-quote` | 관리 업무 `admin.billing.refund` | modules/billing.ts |

## /api/admin/pg-readiness

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/pg-readiness` | 관리 업무 `admin.billing.pg` | modules/billing.ts |

## /api/admin/policies

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/policies` | 관리 업무 `admin.legal` | modules/legal.ts |
| POST | `/api/admin/policies` | 관리 업무 `admin.legal` | modules/legal.ts |
| DELETE | `/api/admin/policies/:id` | 관리 업무 `admin.legal` | modules/legal.ts |
| GET | `/api/admin/policies/:id` | 관리 업무 `admin.legal` | modules/legal.ts |
| PATCH | `/api/admin/policies/:id` | 관리 업무 `admin.legal` | modules/legal.ts |
| POST | `/api/admin/policies/:id/publish` | 관리 업무 `admin.legal` | modules/legal.ts |
| POST | `/api/admin/policies/:id/withdraw` | 관리 업무 `admin.legal` | modules/legal.ts |

## /api/admin/policy-members

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/policy-members` | 관리 업무 `admin.legal` | modules/legal.ts |

## /api/admin/product-corrections

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/product-corrections` | 관리 업무 `products.corrections` | modules/catalog.ts |
| POST | `/api/admin/product-corrections/:id/resolve` | 관리 업무 `products.corrections` | modules/catalog.ts |

## /api/admin/product-info

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/product-info` | 관리 업무 `products.info` | modules/product-data.ts |
| POST | `/api/admin/product-info/:id/review` | 관리 업무 `products.info` | modules/product-data.ts |

## /api/admin/products

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/products` | 관리 업무 `products.read` | modules/catalog.ts |
| POST | `/api/admin/products/:id` | 관리 업무 `admin.products.edit` | modules/catalog.ts |
| POST | `/api/admin/products/:id/reopen` | 관리 업무 `products.review` | modules/catalog.ts |
| POST | `/api/admin/products/:id/review` | 관리 업무 `products.review` | modules/catalog.ts |

## /api/admin/public-inquiries

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/public-inquiries` | 관리 업무 `support.inquiries` | modules/support.ts |
| POST | `/api/admin/public-inquiries/:id` | 관리 업무 `support.inquiries` | modules/support.ts |

## /api/admin/purge

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/purge` | 관리 업무 `admin.purge` | modules/purge.ts |
| POST | `/api/admin/purge/:category` | 관리 업무 `admin.purge` | modules/purge.ts |

## /api/admin/qr-codes

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/admin/qr-codes/:code/:decision` | 관리 업무 `content.qr` | modules/content.ts |
| GET | `/api/admin/qr-codes/blocked` | 관리 업무 `content.qr` | modules/content.ts |

## /api/admin/session

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/session` | 관리 업무 `home.session` | app.ts |

## /api/admin/staff

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/staff` | 관리 업무 `admin.staff` | modules/staff.ts |
| PATCH | `/api/admin/staff/:userId` | 관리 업무 `admin.staff` | modules/staff.ts |
| POST | `/api/admin/staff/:userId/revoke` | 관리 업무 `admin.staff` | modules/staff.ts |
| POST | `/api/admin/staff/invitations` | 관리 업무 `admin.staff` | modules/staff.ts |
| POST | `/api/admin/staff/invitations/:id/revoke` | 관리 업무 `admin.staff` | modules/staff.ts |

## /api/admin/subsidies

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/subsidies` | 관리 업무 `usage.billing` | modules/billing.ts |
| POST | `/api/admin/subsidies` | 관리 업무 `admin.billing.price` | modules/billing.ts |
| DELETE | `/api/admin/subsidies/:id` | 관리 업무 `admin.billing.price` | modules/billing.ts |
| PATCH | `/api/admin/subsidies/:id` | 관리 업무 `admin.billing.price` | modules/billing.ts |

## /api/admin/system

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/system` | 관리 업무 `admin.system` | modules/ops.ts |
| POST | `/api/admin/system/test-mail` | 관리 업무 `admin.system` | modules/ops.ts |

## /api/admin/tasks

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/tasks` | 관리 업무(처리 코드에서 고름) | modules/admin-tasks.ts |
| POST | `/api/admin/tasks/:kind/:id` | 관리 업무(처리 코드에서 고름) | modules/admin-tasks.ts |
| GET | `/api/admin/tasks/:kind/:id/history` | 관리 업무(처리 코드에서 고름) | modules/admin-tasks.ts |

## /api/admin/usage

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/usage` | 관리 업무 `usage.report` | modules/billing.ts |

## /api/admin/users

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/admin/users` | 관리 업무 `members.users.read` | modules/account.ts |
| POST | `/api/admin/users/:id/withdraw` | 관리 업무 `admin.users.withdraw` | modules/account.ts |

## /api/billing

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/billing/toss/webhook` | 처리 코드에서 확인 | modules/billing.ts |

## /api/community

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/community/articles` | 로그인 | modules/community.ts |
| GET | `/api/community/articles/:id` | 로그인 | modules/community.ts |
| POST | `/api/community/comments/:id/delete` | 로그인 | modules/community.ts |
| POST | `/api/community/comments/:id/moderate` | 로그인 | modules/community.ts |
| GET | `/api/community/forum-requests` | 로그인 | modules/community.ts |
| POST | `/api/community/forum-requests` | 로그인 | modules/community.ts |
| GET | `/api/community/forums` | 로그인 | modules/community.ts |
| GET | `/api/community/forums/:slug/members` | 로그인 | modules/community.ts |
| POST | `/api/community/forums/:slug/members` | 로그인 | modules/community.ts |
| POST | `/api/community/forums/:slug/members/:userId/remove` | 로그인 | modules/community.ts |
| GET | `/api/community/forums/:slug/posts` | 로그인 | modules/community.ts |
| POST | `/api/community/forums/:slug/posts` | 로그인 | modules/community.ts |
| GET | `/api/community/me` | 로그인 | modules/community.ts |
| GET | `/api/community/posts/:id` | 로그인 | modules/community.ts |
| POST | `/api/community/posts/:id` | 로그인 | modules/community.ts |
| POST | `/api/community/posts/:id/comments` | 로그인 | modules/community.ts |
| POST | `/api/community/posts/:id/delete` | 로그인 | modules/community.ts |
| POST | `/api/community/posts/:id/like` | 로그인 | modules/community.ts |
| POST | `/api/community/posts/:id/moderate` | 로그인 | modules/community.ts |
| POST | `/api/community/posts/:id/publish` | 로그인 | modules/community.ts |
| POST | `/api/community/reports` | 로그인 | modules/community.ts |

## /api/coop-directory

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/coop-directory` | 로그인 | modules/coop.ts |
| GET | `/api/coop-directory/:id` | 로그인 | modules/coop.ts |

## /api/cooperatives

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/cooperatives` | 로그인 | modules/cooperatives.ts |

## /api/creator

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/creator/campaigns` | 로그인 | modules/cooperation.ts |
| POST | `/api/creator/campaigns/:id/apply` | 로그인 | modules/cooperation.ts |
| GET | `/api/creator/notices` | 로그인 | modules/cooperation.ts |
| POST | `/api/creator/notices/read` | 로그인 | modules/cooperation.ts |
| POST | `/api/creator/participations/:id/deliver` | 로그인 | modules/cooperation.ts |
| GET | `/api/creator/participations/:id/messages` | 로그인 | modules/cooperation.ts |
| POST | `/api/creator/participations/:id/messages` | 로그인 | modules/cooperation.ts |
| POST | `/api/creator/participations/:id/withdraw` | 로그인 | modules/cooperation.ts |
| GET | `/api/creator/profile` | 로그인 | modules/cooperation.ts |
| POST | `/api/creator/profile` | 로그인 | modules/cooperation.ts |

## /api/inquiries

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/inquiries` | 로그인 | modules/support.ts |
| POST | `/api/inquiries` | 로그인 | modules/support.ts |

## /api/invitations

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/invitations/accept` | 로그인 | modules/organizations.ts |

## /api/me

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/me` | 로그인 | modules/organizations.ts |
| GET | `/api/me/ai-connections` | 로그인 | modules/ai-connections.ts |
| GET | `/api/me/ai-pending` | 로그인 | modules/ai.ts |
| POST | `/api/me/ai-pending/:id` | 로그인 | modules/ai.ts |
| GET | `/api/me/getting-started` | 로그인 | modules/getting-started.ts |
| POST | `/api/me/getting-started/marks` | 로그인 | modules/getting-started.ts |
| GET | `/api/me/mail-settings` | 로그인 | modules/mail.ts |
| POST | `/api/me/mail-settings` | 로그인 | modules/mail.ts |
| GET | `/api/me/notices` | 로그인 | modules/organizations.ts |
| POST | `/api/me/notices/read` | 로그인 | modules/organizations.ts |
| GET | `/api/me/policies` | 로그인 | modules/legal.ts |
| POST | `/api/me/policy-acceptances` | 로그인 | modules/legal.ts |
| POST | `/api/me/policy-responses` | 로그인 | modules/legal.ts |
| GET | `/api/me/preferences` | 로그인 | modules/me.ts |
| POST | `/api/me/preferences` | 로그인 | modules/me.ts |
| GET | `/api/me/review-requests` | 로그인 | modules/admin-tasks.ts |
| POST | `/api/me/review-requests/:kind/:id/resubmit` | 로그인 | modules/admin-tasks.ts |
| GET | `/api/me/store-messages` | 로그인 | modules/store-messages.ts |
| POST | `/api/me/store-messages` | 로그인 | modules/store-messages.ts |
| GET | `/api/me/store-messages/store` | 로그인 | modules/store-messages.ts |
| POST | `/api/me/withdraw` | 로그인 | modules/account.ts |

## /api/org/activity

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/activity` | 사업체 권한 `activity.read` | modules/workspace.ts |

## /api/org/ai

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/ai` | 사업체 권한 `org.read` | modules/ai.ts |
| POST | `/api/org/ai/actions` | 사업체 권한 `ai.use` | modules/ai.ts |
| POST | `/api/org/ai/chat` | 사업체 권한 `ai.use` | modules/ai.ts |
| POST | `/api/org/ai/voice/speak` | 사업체 권한 `ai.use` | modules/ai.ts |
| POST | `/api/org/ai/voice/transcribe` | 사업체 권한 `ai.use` | modules/ai.ts |

## /api/org/billing

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/billing` | 사업체 권한 `billing.read` | modules/billing.ts |
| POST | `/api/org/billing/:action` | 사업체 권한 `billing.manage` | modules/billing.ts |
| POST | `/api/org/billing/card` | 사업체 권한 `billing.manage` | modules/billing.ts |
| POST | `/api/org/billing/price-consent` | 사업체 권한 `billing.manage` | modules/billing.ts |

## /api/org/campaign-participations

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/org/campaign-participations/:id/decide` | 사업체 권한 `campaigns.manage` | modules/cooperation.ts |
| POST | `/api/org/campaign-participations/:id/import` | 사업체 권한 `content.write` | modules/cooperation.ts |
| GET | `/api/org/campaign-participations/:id/messages` | 사업체 권한 `campaigns.manage` | modules/cooperation.ts |
| POST | `/api/org/campaign-participations/:id/messages` | 사업체 권한 `campaigns.manage` | modules/cooperation.ts |
| POST | `/api/org/campaign-participations/:id/review` | 사업체 권한 `campaigns.manage` | modules/cooperation.ts |

## /api/org/campaigns

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/campaigns` | 사업체 권한 `campaigns.manage` | modules/cooperation.ts |
| POST | `/api/org/campaigns` | 사업체 권한 `campaigns.manage` | modules/cooperation.ts |
| POST | `/api/org/campaigns/:id` | 사업체 권한 `campaigns.manage` | modules/cooperation.ts |
| POST | `/api/org/campaigns/:id/:action` | 사업체 권한 `campaigns.manage` | modules/cooperation.ts |
| GET | `/api/org/campaigns/:id/participations` | 사업체 권한 `campaigns.manage` | modules/cooperation.ts |

## /api/org/consult-requests

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/consult-requests` | 사업체 권한 `consult.handle` | modules/store-channels.ts |
| POST | `/api/org/consult-requests/:id/done` | 사업체 권한 `consult.handle` | modules/store-channels.ts |

## /api/org/content-assets

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/content-assets` | 사업체 권한 `content.read` | modules/content.ts |
| POST | `/api/org/content-assets` | 사업체 권한 `content.write` | modules/content.ts |
| POST | `/api/org/content-assets/:id/delete` | 사업체 권한 `content.write` | modules/content.ts |

## /api/org/contents

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/contents` | 사업체 권한 `content.read` | modules/content.ts |
| POST | `/api/org/contents` | 사업체 권한 `content.write` | modules/content.ts |
| GET | `/api/org/contents/:id` | 사업체 권한 `content.read` | modules/content.ts |
| POST | `/api/org/contents/:id/delete` | 사업체 권한 `content.write` | modules/content.ts |
| POST | `/api/org/contents/:id/homepage` | 사업체 권한 `channels.manage` | modules/content.ts |
| GET | `/api/org/contents/:id/pop` | 사업체 권한 `content.read` | modules/content.ts |
| GET | `/api/org/contents/:id/preview` | 사업체 권한 `content.read` | modules/content.ts |
| POST | `/api/org/contents/:id/status` | 사업체 권한 `content.write` | modules/content.ts |
| GET | `/api/org/contents/export` | 사업체 권한 `content.read` | exports/routes.ts |

## /api/org/contract

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/contract` | 사업체 권한 `contract.read` | modules/contract.ts |
| POST | `/api/org/contract/termination` | 사업체 권한 `contract.manage` | modules/contract.ts |
| POST | `/api/org/contract/termination/cancel` | 사업체 권한 `contract.manage` | modules/contract.ts |

## /api/org/coop-notices

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/coop-notices` | 사업체 권한 `coop_notices.manage` | modules/support.ts |
| POST | `/api/org/coop-notices` | 사업체 권한 `coop_notices.manage` | modules/support.ts |
| POST | `/api/org/coop-notices/:id/archive` | 사업체 권한 `coop_notices.manage` | modules/support.ts |

## /api/org/coop-orders

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/coop-orders/export` | 사업체 권한 `coop_orders.read` | modules/coop.ts |
| GET | `/api/org/coop-orders/summary` | 사업체 권한 `coop_orders.read` | modules/coop.ts |

## /api/org/coop-profile

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/coop-profile` | 사업체 권한 `coop_proposals.read` | modules/coop.ts |
| POST | `/api/org/coop-profile` | 사업체 권한 `coop.profile` | modules/coop.ts |

## /api/org/coop-proposals

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/coop-proposals` | 사업체 권한 `coop_proposals.read` | modules/coop.ts |
| POST | `/api/org/coop-proposals/:id/:decision` | 사업체 권한 `coop_proposals.decide` | modules/coop.ts |

## /api/org/coop-supply-terms

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/coop-supply-terms` | 사업체 권한 `orders.read` | modules/coop.ts |

## /api/org/cooperative-members

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/cooperative-members` | 사업체 권한 `cooperatives.decide` | modules/cooperatives.ts |
| POST | `/api/org/cooperative-members/:storeOrgId/:decision` | 사업체 권한 `cooperatives.decide` | modules/cooperatives.ts |
| GET | `/api/org/cooperative-members/export` | 사업체 권한 `cooperatives.decide` | exports/routes.ts |

## /api/org/cooperative-notices

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/cooperative-notices` | 사업체 권한 `coop_notices.read` | modules/support.ts |
| GET | `/api/org/cooperative-notices/export` | 사업체 권한 `coop_notices.manage` | exports/routes.ts |

## /api/org/cooperatives

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/cooperatives` | 사업체 권한 `listings.read` | modules/cooperatives.ts |
| POST | `/api/org/cooperatives` | 사업체 권한 `cooperatives.apply` | modules/cooperatives.ts |
| POST | `/api/org/cooperatives/:cooperativeOrgId/leave` | 사업체 권한 `cooperatives.apply` | modules/cooperatives.ts |

## /api/org/data-bundle

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/data-bundle` | 사업체 권한 `contract.read` | exports/data-bundle.ts |

## /api/org/funding-notices

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/org/funding-notices/:id/ack` | 사업체 권한 `fundings.join` | modules/cooperation.ts |

## /api/org/fundings

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/fundings` | 사업체 권한 `fundings.read` | modules/cooperation.ts |
| POST | `/api/org/fundings` | 사업체 권한 `fundings.manage` | modules/cooperation.ts |
| GET | `/api/org/fundings/:id` | 사업체 권한 `fundings.manage` | modules/cooperation.ts |
| POST | `/api/org/fundings/:id` | 사업체 권한 `fundings.manage` | modules/cooperation.ts |
| POST | `/api/org/fundings/:id/account` | 사업체 권한 `fundings.manage` | modules/cooperation.ts |
| GET | `/api/org/fundings/:id/accounts` | 사업체 권한 `fundings.manage` | modules/cooperation.ts |
| POST | `/api/org/fundings/:id/join` | 사업체 권한 `fundings.join` | modules/cooperation.ts |
| POST | `/api/org/fundings/:id/submit` | 사업체 권한 `fundings.manage` | modules/cooperation.ts |
| POST | `/api/org/fundings/:id/withdraw` | 사업체 권한 `fundings.join` | modules/cooperation.ts |

## /api/org/getting-started

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/getting-started` | 사업체 권한 `org.read` | modules/getting-started.ts |

## /api/org/home

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/home` | 사업체 권한 `org.read` | modules/workspace.ts |

## /api/org/invitations

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/org/invitations` | 사업체 권한 `members.invite` | modules/organizations.ts |
| POST | `/api/org/invitations/:id/revoke` | 사업체 권한 `members.invite` | modules/organizations.ts |

## /api/org/listings

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/listings` | 사업체 권한 `listings.read` | modules/catalog.ts |
| POST | `/api/org/listings` | 사업체 권한 `listings.write` | modules/catalog.ts |
| DELETE | `/api/org/listings/:id` | 사업체 권한 `listings.write` | modules/catalog.ts |
| POST | `/api/org/listings/:id` | 사업체 권한 `listings.write` | modules/catalog.ts |
| GET | `/api/org/listings/:productId/guide` | 사업체 권한 `channels.read` | modules/store-channels.ts |
| POST | `/api/org/listings/:productId/guide` | 사업체 권한 `channels.manage` | modules/store-channels.ts |
| POST | `/api/org/listings/:productId/video` | 사업체 권한 `channels.manage` | modules/store-channels.ts |
| POST | `/api/org/listings/bulk` | 사업체 권한 `listings.write` | modules/product-data.ts |
| GET | `/api/org/listings/export` | 사업체 권한 `listings.read` | exports/routes.ts |
| GET | `/api/org/listings/tags` | 사업체 권한 `listings.read` | modules/content.ts |

## /api/org/members

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/members` | 사업체 권한 `members.read` | modules/organizations.ts |
| POST | `/api/org/members/:id/:decision` | 사업체 권한 `members.approve` | modules/organizations.ts |
| POST | `/api/org/members/:id/role` | 사업체 권한 `members.approve` | modules/organizations.ts |

## /api/org/notifications

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/notifications` | 사업체 권한 `org.read` | modules/ordering.ts |
| POST | `/api/org/notifications/seen` | 사업체 권한 `org.read` | modules/ordering.ts |

## /api/org/offers

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/offers` | 사업체 권한 `offers.read` | modules/product-data.ts |
| POST | `/api/org/offers/:id` | 사업체 권한 `offers.write` | modules/product-data.ts |
| POST | `/api/org/offers/bulk` | 사업체 권한 `offers.write` | modules/ordering.ts |
| GET | `/api/org/offers/export` | 사업체 권한 `offers.read` | exports/routes.ts |

## /api/org/onboarding

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/onboarding` | 사업체 권한 `org.read` | modules/workspace.ts |
| POST | `/api/org/onboarding/purposes` | 사업체 권한 `org.profile` | modules/workspace.ts |

## /api/org/orders

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/orders` | 사업체 권한 `orders.read` | modules/catalog.ts |
| POST | `/api/org/orders` | 사업체 권한 `orders.write` | modules/catalog.ts |
| GET | `/api/org/orders/:id` | 사업체 권한 `orders.read` | modules/catalog.ts |
| POST | `/api/org/orders/:id/cancel` | 사업체 권한 `orders.submit` | modules/ordering.ts |
| POST | `/api/org/orders/:id/items` | 사업체 권한 `orders.write` | modules/ordering.ts |
| POST | `/api/org/orders/:id/received` | 사업체 권한 `orders.submit` | modules/ordering.ts |
| POST | `/api/org/orders/:id/submit` | 사업체 권한 `orders.submit` | modules/ordering.ts |
| GET | `/api/org/orders/analysis` | 사업체 권한 `orders.read` | modules/ordering.ts |
| GET | `/api/org/orders/export` | 사업체 권한 `orders.read` | modules/ordering.ts |

## /api/org/pc

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/pc` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/devices/:id/designate` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/devices/:id/revoke` | 사업체 권한 `pc.use` | modules/pc.ts |
| GET | `/api/org/pc/jobs` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/jobs` | 사업체 권한 `pc.use` | modules/pc.ts |
| GET | `/api/org/pc/jobs/:id` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/jobs/:id/acknowledge` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/jobs/:id/cancel` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/jobs/:id/confirm` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/pairing-codes` | 사업체 권한 `pc.use` | modules/pc.ts |
| GET | `/api/org/pc/procedures` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/procedures` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/procedures/:id` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/procedures/:id/archive` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/procedures/:id/run` | 사업체 권한 `pc.use` | modules/pc.ts |
| GET | `/api/org/pc/runs` | 사업체 권한 `pc.use` | modules/pc.ts |
| GET | `/api/org/pc/runs/:id` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/runs/:id/cancel` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/runs/:id/confirm` | 사업체 권한 `pc.use` | modules/pc.ts |
| POST | `/api/org/pc/runs/:id/resume` | 사업체 권한 `pc.use` | modules/pc.ts |

## /api/org/product-corrections

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/product-corrections` | 사업체 권한 `org.read` | modules/catalog.ts |

## /api/org/product-info

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/product-info` | 사업체 권한 `products.info.submit` | modules/product-data.ts |
| POST | `/api/org/product-info` | 사업체 권한 `products.info.submit` | modules/product-data.ts |

## /api/org/products

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/org/products` | 사업체 권한 `products.submit` | modules/catalog.ts |
| POST | `/api/org/products/:id/corrections` | 사업체 권한 `org.read` | modules/catalog.ts |
| POST | `/api/org/products/match` | 사업체 권한 `listings.read` | modules/product-data.ts |
| POST | `/api/org/products/requests` | 사업체 권한 `products.submit` | modules/product-data.ts |

## /api/org/profile

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/profile` | 사업체 권한 `org.read` | modules/organizations.ts |
| POST | `/api/org/profile` | 사업체 권한 `org.profile` | modules/organizations.ts |

## /api/org/program-manuals

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/program-manuals` | 사업체 권한 `pc.use` | modules/program-manuals.ts |
| POST | `/api/org/program-manuals` | 사업체 권한 `pc.use` | modules/program-manuals.ts |
| GET | `/api/org/program-manuals/:id` | 사업체 권한 `pc.use` | modules/program-manuals.ts |
| POST | `/api/org/program-manuals/:id` | 사업체 권한 `pc.use` | modules/program-manuals.ts |
| POST | `/api/org/program-manuals/:id/archive` | 사업체 권한 `pc.use` | modules/program-manuals.ts |

## /api/org/public-stats

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/public-stats` | 사업체 권한 `channels.read` | modules/site.ts |

## /api/org/qr-codes

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/qr-codes` | 사업체 권한 `channels.read` | modules/content.ts |
| POST | `/api/org/qr-codes` | 사업체 권한 `channels.manage` | modules/content.ts |
| POST | `/api/org/qr-codes/:id` | 사업체 권한 `channels.manage` | modules/content.ts |
| GET | `/api/org/qr-codes/:id/svg` | 사업체 권한 `channels.read` | modules/content.ts |

## /api/org/recruitment-applications

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/recruitment-applications` | 사업체 권한 `recruitments.manage` | modules/cooperation.ts |
| POST | `/api/org/recruitment-applications/:id/cancel` | 사업체 권한 `recruitments.apply` | modules/cooperation.ts |
| POST | `/api/org/recruitment-applications/:id/decide` | 사업체 권한 `recruitments.manage` | modules/cooperation.ts |

## /api/org/recruitments

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/recruitments` | 사업체 권한 `recruitments.read` | modules/cooperation.ts |
| POST | `/api/org/recruitments` | 사업체 권한 `recruitments.manage` | modules/cooperation.ts |
| POST | `/api/org/recruitments/:id` | 사업체 권한 `recruitments.manage` | modules/cooperation.ts |
| POST | `/api/org/recruitments/:id/apply` | 사업체 권한 `recruitments.apply` | modules/cooperation.ts |
| POST | `/api/org/recruitments/:id/status` | 사업체 권한 `recruitments.manage` | modules/cooperation.ts |

## /api/org/screens

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/screens` | 사업체 권한 `channels.read` | modules/content.ts |
| POST | `/api/org/screens` | 사업체 권한 `channels.manage` | modules/content.ts |
| POST | `/api/org/screens/:id` | 사업체 권한 `channels.manage` | modules/content.ts |
| POST | `/api/org/screens/:id/delete` | 사업체 권한 `channels.manage` | modules/content.ts |

## /api/org/shared-contents

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/shared-contents` | 사업체 권한 `content.import` | modules/content.ts |
| GET | `/api/org/shared-contents/:id/preview` | 사업체 권한 `content.import` | modules/content.ts |
| POST | `/api/org/shared-contents/import` | 사업체 권한 `content.import` | modules/content.ts |

## /api/org/sheet-layouts

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/org/sheet-layouts` | 사업체 권한(용도별 `PURPOSE_PERMISSION`) | modules/sheet-layouts.ts |
| POST | `/api/org/sheet-layouts/find` | 사업체 권한(용도별 `PURPOSE_PERMISSION`) | modules/sheet-layouts.ts |

## /api/org/site

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/site` | 사업체 권한 `channels.read` | modules/content.ts |
| POST | `/api/org/site` | 사업체 권한 `channels.manage` | modules/content.ts |
| GET | `/api/org/site/design` | 사업체 권한 `channels.read` | modules/site.ts |
| POST | `/api/org/site/draft` | 사업체 권한 `channels.manage` | modules/site.ts |
| GET | `/api/org/site/kit` | 사업체 권한 `channels.read` | modules/site.ts |
| GET | `/api/org/site/preview` | 사업체 권한 `channels.read` | modules/site.ts |
| POST | `/api/org/site/publish` | 사업체 권한 `channels.manage` | modules/site.ts |
| POST | `/api/org/site/restore` | 사업체 권한 `channels.manage` | modules/site.ts |
| GET | `/api/org/site/templates` | 사업체 권한 `channels.read` | modules/site.ts |

## /api/org/store-data

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/store-data/export` | 사업체 권한 `sales.read` | modules/store-data.ts |
| POST | `/api/org/store-data/import` | 사업체 권한 `sales.write` | modules/store-data.ts |
| GET | `/api/org/store-data/imports` | 사업체 권한 `sales.read` | modules/store-data.ts |
| DELETE | `/api/org/store-data/imports/:id` | 사업체 권한 `sales.write` | modules/store-data.ts |
| GET | `/api/org/store-data/recommendations` | 사업체 권한 `sales.read` | modules/store-data.ts |
| GET | `/api/org/store-data/settings` | 사업체 권한 `sales.read` | modules/store-data.ts |
| POST | `/api/org/store-data/settings` | 사업체 권한 `sales.settings` | modules/store-data.ts |
| GET | `/api/org/store-data/summary` | 사업체 권한 `sales.read` | modules/store-data.ts |

## /api/org/store-messages

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/store-messages` | 사업체 권한 `messages.read` | modules/store-messages.ts |
| POST | `/api/org/store-messages/:id/close` | 사업체 권한 `messages.write` | modules/store-messages.ts |
| POST | `/api/org/store-messages/:id/reply` | 사업체 권한 `messages.write` | modules/store-messages.ts |
| POST | `/api/org/store-messages/:id/reservation` | 사업체 권한 `messages.write` | modules/store-messages.ts |

## /api/org/supplier-import

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/org/supplier-import/check` | 사업체 권한 `offers.write` | modules/product-data.ts |
| POST | `/api/org/supplier-import/submit` | 사업체 권한 `offers.write` | modules/product-data.ts |

## /api/org/supplier-orders

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/supplier-orders` | 사업체 권한 `supplier_orders.read` | modules/ordering.ts |
| GET | `/api/org/supplier-orders/:id` | 사업체 권한 `supplier_orders.read` | modules/ordering.ts |
| POST | `/api/org/supplier-orders/:id` | 사업체 권한 `supplier_orders.manage` | modules/ordering.ts |
| GET | `/api/org/supplier-orders/analysis` | 사업체 권한 `supplier_orders.read` | modules/ordering.ts |
| POST | `/api/org/supplier-orders/bulk` | 사업체 권한 `supplier_orders.manage` | modules/ordering.ts |
| GET | `/api/org/supplier-orders/export` | 사업체 권한 `supplier_orders.read` | modules/ordering.ts |
| GET | `/api/org/supplier-orders/summary` | 사업체 권한 `supplier_orders.read` | modules/ordering.ts |

## /api/org/supplier-settings

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/org/supplier-settings` | 사업체 권한 `offers.write` | modules/ordering.ts |

## /api/org/supply-offers

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/supply-offers` | 사업체 권한 `orders.read` | modules/ordering.ts |

## /api/org/supply-proposals

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/supply-proposals` | 사업체 권한 `supply_proposals.read` | modules/coop.ts |
| POST | `/api/org/supply-proposals` | 사업체 권한 `supply_proposals.manage` | modules/coop.ts |
| POST | `/api/org/supply-proposals/:id/:action` | 사업체 권한 `supply_proposals.manage` | modules/coop.ts |
| GET | `/api/org/supply-proposals/cooperatives` | 사업체 권한 `supply_proposals.read` | modules/coop.ts |

## /api/org/trade-documents

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/org/trade-documents` | 사업체 권한 `ledger.read` | modules/ledger.ts |
| POST | `/api/org/trade-documents` | 사업체 권한 `ledger.write` | modules/ledger.ts |
| GET | `/api/org/trade-documents/:id` | 사업체 권한 `ledger.read` | modules/ledger.ts |
| POST | `/api/org/trade-documents/:id/confirm` | 사업체 권한 `ledger.write` | modules/ledger.ts |
| POST | `/api/org/trade-documents/:id/correction` | 사업체 권한 `ledger.write` | modules/ledger.ts |
| POST | `/api/org/trade-documents/:id/delete` | 사업체 권한 `ledger.write` | modules/ledger.ts |
| POST | `/api/org/trade-documents/:id/photos` | 사업체 권한 `ledger.write` | modules/ledger.ts |
| GET | `/api/org/trade-documents/:id/photos/:page` | 사업체 권한 `ledger.read` | modules/ledger.ts |
| POST | `/api/org/trade-documents/:id/photos/:page/delete` | 사업체 권한 `ledger.write` | modules/ledger.ts |
| GET | `/api/org/trade-documents/export` | 사업체 권한 `ledger.read` | exports/routes.ts |
| GET | `/api/org/trade-documents/stats` | 사업체 권한 `ledger.read` | modules/ledger.ts |

## /api/org/transfer-owner

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/org/transfer-owner` | 사업체 권한 `org.transfer` | modules/support.ts |

## /api/organizations

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/organizations` | 로그인 | modules/organizations.ts |

## /api/pc-agent

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/pc-agent/heartbeat` | 처리 코드에서 확인 | modules/pc.ts |
| POST | `/api/pc-agent/jobs/:id/result` | 처리 코드에서 확인 | modules/pc.ts |
| POST | `/api/pc-agent/pair` | 처리 코드에서 확인 | modules/pc.ts |

## /api/products

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/products` | 사업체 권한 `org.read` | modules/catalog.ts |
| GET | `/api/products/:id` | 사업체 권한 `org.read` | modules/product-data.ts |

## /api/public/ai-connect

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/public/ai-connect` | 공개 | modules/getting-started.ts |

## /api/public/features

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/public/features` | 공개 | modules/mail.ts |

## /api/public/find

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/public/find` | 공개 | modules/public-pages.ts |

## /api/public/guide-videos

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/public/guide-videos` | 공개 | modules/community.ts |

## /api/public/inquiries

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/public/inquiries` | 공개 | modules/support.ts |

## /api/public/legal-profile

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/public/legal-profile` | 공개 | modules/legal.ts |

## /api/public/participation-policies

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/public/participation-policies/:audience` | 공개 | modules/legal.ts |

## /api/public/pc-agent

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/public/pc-agent/:file` | 공개 | modules/pc.ts |

## /api/public/policies

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/public/policies` | 공개 | modules/legal.ts |
| GET | `/api/public/policies/:kind` | 공개 | modules/legal.ts |
| GET | `/api/public/policies/:kind/text` | 공개 | modules/legal.ts |
| GET | `/api/public/policies/:kind/versions/:version` | 공개 | modules/legal.ts |
| GET | `/api/public/policies/:kind/versions/:version/diff` | 공개 | modules/legal.ts |
| GET | `/api/public/policies/:kind/versions/:version/download` | 공개 | modules/legal.ts |

## /api/public/pricing

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/public/pricing` | 공개 | modules/billing.ts |

## /api/public/stores

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/public/stores` | 공개 | modules/public-pages.ts |

## /api/site

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/site` | 처리 코드에서 확인 | app.ts |

## /api/staff-invitations

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/api/staff-invitations/accept` | 로그인 | modules/staff.ts |

## /api/trial-store

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/api/trial-store` | 로그인 | modules/organizations.ts |
| POST | `/api/trial-store` | 로그인 | modules/organizations.ts |
| POST | `/api/trial-store/reset` | 로그인 | modules/organizations.ts |

## /health

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/health` | 공개 | app.ts |
| GET | `/health/ready` | 처리 코드에서 확인 | app.ts |

## /index.html

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/index.html` | 처리 코드에서 확인 | http/static.ts |

## /llms.txt

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/llms.txt` | 처리 코드에서 확인 | modules/public-pages.ts |

## /mcp

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| POST | `/mcp` | 처리 코드에서 확인 | mcp.ts |

## /pub

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/pub/c/:key` | 공개 | modules/public-pages.ts |
| GET | `/pub/coop/:slug` | 공개 | modules/public-pages.ts |
| GET | `/pub/h/:slug` | 공개 | modules/public-pages.ts |
| GET | `/pub/h/:slug/:page` | 공개 | modules/public-pages.ts |
| GET | `/pub/m/:id` | 공개 | modules/public-pages.ts |
| GET | `/pub/q/:code` | 공개 | modules/public-pages.ts |
| GET | `/pub/s/:key` | 공개 | modules/public-pages.ts |
| POST | `/pub/s/:key/call` | 공개 | modules/public-pages.ts |

## /robots.txt

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/robots.txt` | 처리 코드에서 확인 | modules/public-pages.ts |

## /sitemap.xml

| 방식 | 주소 | 접근 | 코드 |
| --- | --- | --- | --- |
| GET | `/sitemap.xml` | 처리 코드에서 확인 | modules/public-pages.ts |
