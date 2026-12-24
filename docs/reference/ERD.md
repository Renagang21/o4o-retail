# ERD (코드에서 생성)

> 이 문서는 `apps/api/src/reference.ts` 가 drizzle 스키마(`apps/api/src/db/schema`)를 읽어 만든다. 손으로 고치지 않는다.
> 다시 만들기: `pnpm --filter @o4o-retail/api docs:reference`.

테이블 109개. 관계선은 외래 키만 그린다(외래 키 없이 id 만 보관하는 값은 표의 열 목록에서 본다).

```mermaid
erDiagram
  auth_session ||--o{ oauth_access_token : "session_id"
  auth_session ||--o{ oauth_refresh_token : "session_id"
  auth_user ||--o{ admin_task_marks : "assignee_user_id"
  auth_user ||--o{ ai_action_logs : "user_id"
  auth_user ||--o{ ai_connection_usage : "user_id"
  auth_user ||--o{ ai_pending_actions : "user_id"
  auth_user ||--o{ ai_settings : "updated_by"
  auth_user ||--o{ ai_usage_logs : "user_id"
  auth_user ||--o{ audit_logs : "actor_user_id"
  auth_user ||--o{ auth_account : "user_id"
  auth_user ||--o{ auth_session : "user_id"
  auth_user ||--o{ campaign_messages : "sender_user_id"
  auth_user ||--o{ campaign_participations : "user_id"
  auth_user ||--o{ campaigns : "created_by"
  auth_user ||--o{ community_articles : "created_by"
  auth_user ||--o{ community_comments : "author_id"
  auth_user ||--o{ community_forum_members : "added_by"
  auth_user ||--o{ community_forum_members : "user_id"
  auth_user ||--o{ community_forum_requests : "requester_id"
  auth_user ||--o{ community_forum_requests : "reviewed_by"
  auth_user ||--o{ community_forums : "owner_user_id"
  auth_user ||--o{ community_likes : "user_id"
  auth_user ||--o{ community_posts : "author_id"
  auth_user ||--o{ community_reports : "reporter_id"
  auth_user ||--o{ community_reports : "resolved_by"
  auth_user ||--o{ consult_requests : "done_by"
  auth_user ||--o{ content_assets : "created_by"
  auth_user ||--o{ content_assets : "rights_confirmed_by"
  auth_user ||--o{ content_items : "created_by"
  auth_user ||--o{ content_items : "updated_by"
  auth_user ||--o{ coop_supply_proposals : "created_by"
  auth_user ||--o{ coop_supply_proposals : "decided_by"
  auth_user ||--o{ cooperative_memberships : "decided_by"
  auth_user ||--o{ cooperative_notices : "created_by"
  auth_user ||--o{ cooperative_profile_versions : "created_by"
  auth_user ||--o{ cooperative_profiles : "updated_by"
  auth_user ||--o{ creator_notices : "user_id"
  auth_user ||--o{ creator_profiles : "user_id"
  auth_user ||--o{ funding_accounts : "created_by"
  auth_user ||--o{ funding_accounts : "reviewed_by"
  auth_user ||--o{ funding_entries : "recorded_by"
  auth_user ||--o{ funding_notice_acks : "acked_by"
  auth_user ||--o{ funding_participants : "joined_by"
  auth_user ||--o{ fundings : "created_by"
  auth_user ||--o{ fundings : "decided_by"
  auth_user ||--o{ import_requests : "created_by"
  auth_user ||--o{ inquiries : "answered_by"
  auth_user ||--o{ inquiries : "user_id"
  auth_user ||--o{ invitations : "accepted_by"
  auth_user ||--o{ invitations : "invited_by"
  auth_user ||--o{ legal_profile : "updated_by"
  auth_user ||--o{ mail_outbox : "user_id"
  auth_user ||--o{ memberships : "approved_by"
  auth_user ||--o{ memberships : "user_id"
  auth_user ||--o{ notification_seen : "user_id"
  auth_user ||--o{ oauth_access_token : "user_id"
  auth_user ||--o{ oauth_client : "user_id"
  auth_user ||--o{ oauth_consent : "user_id"
  auth_user ||--o{ oauth_refresh_token : "user_id"
  auth_user ||--o{ onboarding_marks : "user_id"
  auth_user ||--o{ operator_kakao_connections : "user_id"
  auth_user ||--o{ orders : "closed_by"
  auth_user ||--o{ orders : "created_by"
  auth_user ||--o{ orders : "submitted_by"
  auth_user ||--o{ organizations : "created_by"
  auth_user ||--o{ organizations : "reviewed_by"
  auth_user ||--o{ pc_designations : "user_id"
  auth_user ||--o{ pc_devices : "revoked_by"
  auth_user ||--o{ pc_devices : "user_id"
  auth_user ||--o{ pc_jobs : "confirmed_by"
  auth_user ||--o{ pc_jobs : "requested_by"
  auth_user ||--o{ pc_jobs : "reviewed_by"
  auth_user ||--o{ pc_pairing_codes : "user_id"
  auth_user ||--o{ pc_procedure_runs : "confirmed_by"
  auth_user ||--o{ pc_procedure_runs : "requested_by"
  auth_user ||--o{ pc_procedures : "created_by"
  auth_user ||--o{ platform_admins : "granted_by"
  auth_user ||--o{ platform_admins : "revoked_by"
  auth_user ||--o{ platform_admins : "user_id"
  auth_user ||--o{ platform_invitations : "accepted_by"
  auth_user ||--o{ platform_invitations : "invited_by"
  auth_user ||--o{ policy_acceptances : "user_id"
  auth_user ||--o{ policy_documents : "created_by"
  auth_user ||--o{ policy_documents : "published_by"
  auth_user ||--o{ policy_notices : "user_id"
  auth_user ||--o{ product_corrections : "requested_by"
  auth_user ||--o{ product_corrections : "resolved_by"
  auth_user ||--o{ product_guides : "updated_by"
  auth_user ||--o{ product_info_submissions : "reviewed_by"
  auth_user ||--o{ product_info_submissions : "submitted_by"
  auth_user ||--o{ products : "reviewed_by"
  auth_user ||--o{ products : "submitted_by"
  auth_user ||--o{ program_manuals : "created_by"
  auth_user ||--o{ program_manuals : "updated_by"
  auth_user ||--o{ public_inquiries : "handled_by"
  auth_user ||--o{ qr_codes : "created_by"
  auth_user ||--o{ recruitment_applications : "applied_by"
  auth_user ||--o{ recruitment_applications : "decided_by"
  auth_user ||--o{ recruitments : "created_by"
  auth_user ||--o{ screens : "created_by"
  auth_user ||--o{ sheet_layouts : "updated_by"
  auth_user ||--o{ store_data_imports : "created_by"
  auth_user ||--o{ store_data_settings : "updated_by"
  auth_user ||--o{ store_listings : "created_by"
  auth_user ||--o{ store_message_entries : "author_user_id"
  auth_user ||--o{ store_messages : "user_id"
  auth_user ||--o{ store_sites : "published_by"
  auth_user ||--o{ store_sites : "updated_by"
  auth_user ||--o{ subscription_price_consents : "decided_by"
  auth_user ||--o{ subscription_prices : "created_by"
  auth_user ||--o{ subsidy_records : "created_by"
  auth_user ||--o{ supplier_offers : "created_by"
  auth_user ||--o{ trade_document_photos : "created_by"
  auth_user ||--o{ trade_document_revisions : "created_by"
  auth_user ||--o{ trade_documents : "confirmed_by"
  auth_user ||--o{ trade_documents : "created_by"
  auth_user ||--o{ trade_documents : "updated_by"
  auth_user ||--o{ user_mail_prefs : "user_id"
  auth_user ||--o{ user_notices : "user_id"
  auth_user ||--o{ user_preferences : "user_id"
  campaign_participations ||--o{ campaign_messages : "participation_id"
  campaign_participations ||--o{ creator_notices : "participation_id"
  campaigns ||--o{ campaign_participations : "campaign_id"
  community_forums ||--o{ community_forum_members : "forum_id"
  community_forums ||--o{ community_forum_requests : "created_forum_id"
  community_forums ||--o{ community_posts : "forum_id"
  community_posts ||--o{ community_comments : "post_id"
  community_posts ||--o{ community_likes : "post_id"
  content_items ||--o{ content_products : "content_id"
  content_items ||--o{ qr_codes : "content_id"
  coop_supply_proposals ||--o{ coop_supply_proposal_items : "proposal_id"
  funding_accounts ||--o{ funding_notices : "account_id"
  funding_notices ||--o{ funding_notice_acks : "notice_id"
  funding_participants ||--o{ funding_entries : "participant_id"
  fundings ||--o{ funding_accounts : "funding_id"
  fundings ||--o{ funding_notices : "funding_id"
  fundings ||--o{ funding_participants : "funding_id"
  oauth_client ||--o{ ai_connection_usage : "client_id"
  oauth_client ||--o{ oauth_access_token : "client_id"
  oauth_client ||--o{ oauth_client_resource : "client_id"
  oauth_client ||--o{ oauth_consent : "client_id"
  oauth_client ||--o{ oauth_refresh_token : "client_id"
  oauth_refresh_token ||--o{ oauth_access_token : "refresh_id"
  oauth_resource ||--o{ oauth_client_resource : "resource_id"
  orders ||--o{ order_items : "order_id"
  organizations ||--o{ admin_task_marks : "org_id"
  organizations ||--o{ ai_action_logs : "org_id"
  organizations ||--o{ ai_pending_actions : "org_id"
  organizations ||--o{ ai_usage_logs : "org_id"
  organizations ||--o{ audit_logs : "org_id"
  organizations ||--o{ campaigns : "supplier_org_id"
  organizations ||--o{ community_forums : "cooperative_org_id"
  organizations ||--o{ consult_requests : "org_id"
  organizations ||--o{ content_assets : "org_id"
  organizations ||--o{ content_items : "org_id"
  organizations ||--o{ coop_supply_proposals : "cooperative_org_id"
  organizations ||--o{ coop_supply_proposals : "supplier_org_id"
  organizations ||--o{ cooperative_memberships : "cooperative_org_id"
  organizations ||--o{ cooperative_memberships : "store_org_id"
  organizations ||--o{ cooperative_notices : "cooperative_org_id"
  organizations ||--o{ cooperative_profile_versions : "org_id"
  organizations ||--o{ cooperative_profiles : "org_id"
  organizations ||--o{ funding_notice_acks : "store_org_id"
  organizations ||--o{ funding_participants : "store_org_id"
  organizations ||--o{ fundings : "supplier_org_id"
  organizations ||--o{ import_requests : "org_id"
  organizations ||--o{ inquiries : "org_id"
  organizations ||--o{ invitations : "org_id"
  organizations ||--o{ mail_outbox : "org_id"
  organizations ||--o{ memberships : "org_id"
  organizations ||--o{ notification_seen : "org_id"
  organizations ||--o{ notifications : "org_id"
  organizations ||--o{ orders : "cooperative_org_id"
  organizations ||--o{ orders : "store_org_id"
  organizations ||--o{ orders : "supplier_org_id"
  organizations ||--o{ payment_refunds : "org_id"
  organizations ||--o{ payments : "org_id"
  organizations ||--o{ pc_designations : "org_id"
  organizations ||--o{ pc_devices : "org_id"
  organizations ||--o{ pc_jobs : "org_id"
  organizations ||--o{ pc_pairing_codes : "org_id"
  organizations ||--o{ pc_procedure_runs : "org_id"
  organizations ||--o{ pc_procedures : "org_id"
  organizations ||--o{ product_corrections : "org_id"
  organizations ||--o{ product_guides : "store_org_id"
  organizations ||--o{ product_info_submissions : "org_id"
  organizations ||--o{ products : "submitted_by_org_id"
  organizations ||--o{ program_manuals : "org_id"
  organizations ||--o{ public_views_daily : "org_id"
  organizations ||--o{ qr_codes : "org_id"
  organizations ||--o{ recruitment_applications : "store_org_id"
  organizations ||--o{ recruitments : "supplier_org_id"
  organizations ||--o{ screens : "org_id"
  organizations ||--o{ sheet_layouts : "org_id"
  organizations ||--o{ store_data_imports : "org_id"
  organizations ||--o{ store_data_settings : "org_id"
  organizations ||--o{ store_listings : "store_org_id"
  organizations ||--o{ store_messages : "org_id"
  organizations ||--o{ store_sales_daily : "org_id"
  organizations ||--o{ store_sites : "org_id"
  organizations ||--o{ store_stock_snapshots : "org_id"
  organizations ||--o{ subscription_price_consents : "org_id"
  organizations ||--o{ subscriptions : "org_id"
  organizations ||--o{ subsidy_records : "org_id"
  organizations ||--o{ supplier_offers : "supplier_org_id"
  organizations ||--o{ trade_document_photos : "org_id"
  organizations ||--o{ trade_documents : "org_id"
  organizations ||--o{ user_notices : "org_id"
  payments ||--o{ payment_refunds : "payment_id"
  pc_devices ||--o{ pc_designations : "device_id"
  pc_devices ||--o{ pc_jobs : "device_id"
  pc_devices ||--o{ pc_pairing_codes : "device_id"
  pc_devices ||--o{ pc_procedure_runs : "device_id"
  pc_jobs ||--o{ store_data_imports : "pc_job_id"
  pc_procedure_runs ||--o{ pc_jobs : "run_id"
  pc_procedures ||--o{ pc_jobs : "procedure_id"
  pc_procedures ||--o{ pc_procedure_runs : "procedure_id"
  policy_documents ||--o{ policy_acceptances : "document_id"
  policy_documents ||--o{ policy_notices : "document_id"
  products ||--o{ campaigns : "product_id"
  products ||--o{ content_products : "product_id"
  products ||--o{ fundings : "product_id"
  products ||--o{ order_items : "product_id"
  products ||--o{ product_corrections : "product_id"
  products ||--o{ product_guides : "product_id"
  products ||--o{ product_info_submissions : "product_id"
  products ||--o{ qr_codes : "product_id"
  products ||--o{ recruitments : "product_id"
  products ||--o{ store_listings : "product_id"
  products ||--o{ store_sales_daily : "product_id"
  products ||--o{ store_stock_snapshots : "product_id"
  products ||--o{ supplier_offers : "product_id"
  recruitments ||--o{ recruitment_applications : "recruitment_id"
  screens ||--o{ consult_requests : "screen_id"
  store_data_imports ||--o{ store_sales_daily : "import_id"
  store_data_imports ||--o{ store_stock_snapshots : "import_id"
  store_messages ||--o{ store_message_entries : "message_id"
  subscriptions ||--o{ payments : "subscription_id"
  subscriptions ||--o{ subscription_price_consents : "subscription_id"
  subsidy_records ||--o{ payments : "subsidy_record_id"
  supplier_offers ||--o{ coop_supply_proposal_items : "offer_id"
  trade_documents ||--o{ trade_document_photos : "document_id"
  trade_documents ||--o{ trade_document_revisions : "document_id"
  trade_documents ||--o{ trade_documents : "corrects_id"
```

## admin_task_marks

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| kind | text |  |  |  |
| target_id | text |  |  |  |
| state | text |  |  |  |
| assignee_user_id | text | 예 |  | auth_user.id (삭제 시 set null) |
| reason | text | 예 |  |  |
| org_id | uuid | 예 |  | organizations.id (삭제 시 cascade) |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `admin_task_marks_org_idx`

## ai_action_logs

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 no action) |
| request_id | uuid |  |  |  |
| tool | text |  |  |  |
| fingerprint | text |  |  |  |
| result | jsonb | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `ai_action_logs_request_uq`, `ai_action_logs_created_idx`

## ai_connection_usage

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| client_id | text |  |  | oauth_client.client_id (삭제 시 cascade) |
| last_call_at | timestamp with time zone |  |  |  |
| last_call_ok | boolean |  |  |  |
| last_error_code | text | 예 |  |  |
| last_error_kind | text | 예 |  |  |
| last_success_at | timestamp with time zone | 예 |  |  |
| last_failure_at | timestamp with time zone | 예 |  |  |

색인: `ai_connection_usage_failure_idx`

## ai_pending_actions

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| channel | text |  |  |  |
| tool | text |  |  |  |
| args | jsonb |  |  |  |
| summary | text |  |  |  |
| status | text |  | `pending` |  |
| result | jsonb | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| expires_at | timestamp with time zone |  |  |  |
| decided_at | timestamp with time zone | 예 |  |  |

색인: `ai_pending_actions_user_idx`

## ai_settings

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | integer |  | `1` |  |
| data | jsonb |  |  |  |
| updated_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| updated_at | timestamp with time zone |  | `sql` |  |

## ai_usage_logs

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 no action) |
| provider | text |  |  |  |
| model | text |  |  |  |
| kind | text |  |  |  |
| input_tokens | integer |  | `0` |  |
| output_tokens | integer |  | `0` |  |
| units | integer |  | `0` |  |
| tool_calls | integer |  | `0` |  |
| cost_micro_usd | integer | 예 |  |  |
| ok | text |  | `ok` |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `ai_usage_logs_org_created_idx`, `ai_usage_logs_created_idx`

## audit_logs

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| actor_user_id | text | 예 |  | auth_user.id (삭제 시 set null) |
| org_id | uuid | 예 |  | organizations.id (삭제 시 set null) |
| action | text |  |  |  |
| target_type | text |  |  |  |
| target_id | text |  |  |  |
| detail | jsonb | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `audit_logs_org_created_idx`, `audit_logs_target_idx`, `audit_logs_actor_idx`, `audit_logs_created_idx`

## auth_account

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| account_id | text |  |  |  |
| provider_id | text |  |  |  |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| access_token | text | 예 |  |  |
| refresh_token | text | 예 |  |  |
| id_token | text | 예 |  |  |
| access_token_expires_at | timestamp with time zone | 예 |  |  |
| refresh_token_expires_at | timestamp with time zone | 예 |  |  |
| scope | text | 예 |  |  |
| password | text | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `auth_account_user_idx`

## auth_jwks

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| public_key | text |  |  |  |
| private_key | text |  |  |  |
| created_at | timestamp with time zone |  |  |  |
| expires_at | timestamp with time zone | 예 |  |  |
| alg | text | 예 |  |  |
| crv | text | 예 |  |  |

## auth_session

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| expires_at | timestamp with time zone |  |  |  |
| token | text |  |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |
| ip_address | text | 예 |  |  |
| user_agent | text | 예 |  |  |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |

색인: `auth_session_user_idx`

## auth_user

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| name | text |  |  |  |
| email | text |  |  |  |
| email_verified | boolean |  | `false` |  |
| image | text | 예 |  |  |
| withdrawn_at | timestamp with time zone | 예 |  |  |
| age_confirmed_at | timestamp with time zone | 예 |  |  |
| sandbox | boolean |  | `false` |  |
| demo | boolean |  | `false` |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

## auth_verification

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| identifier | text |  |  |  |
| value | text |  |  |  |
| expires_at | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `auth_verification_identifier_idx`

## campaign_messages

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| participation_id | uuid |  |  | campaign_participations.id (삭제 시 cascade) |
| sender_role | text |  |  |  |
| sender_user_id | text | 예 |  | auth_user.id (삭제 시 set null) |
| body | text |  |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `campaign_messages_participation_idx`

## campaign_participations

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| campaign_id | uuid |  |  | campaigns.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| status | participation_status |  | `applied` |  |
| message | text |  | `` |  |
| due_at | timestamp with time zone | 예 |  |  |
| delivery_links | jsonb | 예 |  |  |
| delivery_note | text | 예 |  |  |
| review_note | text | 예 |  |  |
| imported_content_id | uuid | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `campaign_participations_uq`, `campaign_participations_user_idx`

## campaigns

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| supplier_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| product_id | uuid | 예 |  | products.id (삭제 시 no action) |
| status | campaign_status |  | `draft` |  |
| version | integer |  | `1` |  |
| title | text |  |  |  |
| type | campaign_type |  |  |  |
| description | text |  | `` |  |
| deliverable | text |  |  |  |
| headcount | integer |  |  |  |
| recruit_days | integer |  |  |  |
| delivery_days | integer |  |  |  |
| fulfillment | campaign_fulfillment |  |  |  |
| reward_text | text |  |  |  |
| conditions | text |  | `` |  |
| opened_at | timestamp with time zone | 예 |  |  |
| recruit_ends_at | timestamp with time zone | 예 |  |  |
| extended | boolean |  | `false` |  |
| hidden_at | timestamp with time zone | 예 |  |  |
| hidden_reason | text | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `campaigns_status_idx`, `campaigns_supplier_idx`

## community_articles

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| kind | text |  |  |  |
| title | text |  |  |  |
| summary | text |  | `` |  |
| body | text |  | `` |  |
| link_url | text | 예 |  |  |
| published_at | timestamp with time zone | 예 |  |  |
| created_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `community_articles_kind_idx`

## community_comments

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| post_id | uuid |  |  | community_posts.id (삭제 시 cascade) |
| parent_id | uuid | 예 |  |  |
| author_id | text |  |  | auth_user.id (삭제 시 no action) |
| body | text |  |  |  |
| status | text |  | `published` |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `community_comments_post_idx`

## community_forum_members

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| forum_id | uuid |  |  | community_forums.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| added_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `community_forum_members_user_idx`

## community_forum_requests

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| requester_id | text |  |  | auth_user.id (삭제 시 cascade) |
| name | text |  |  |  |
| slug | text |  |  |  |
| description | text |  | `` |  |
| kind | text |  |  |  |
| status | text |  | `pending` |  |
| review_comment | text | 예 |  |  |
| reviewed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| reviewed_at | timestamp with time zone | 예 |  |  |
| created_forum_id | uuid | 예 |  | community_forums.id (삭제 시 set null) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `community_forum_requests_status_idx`

## community_forums

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| slug | text |  |  |  |
| name | text |  |  |  |
| description | text |  | `` |  |
| kind | text |  |  |  |
| cooperative_org_id | uuid | 예 |  | organizations.id (삭제 시 cascade) |
| owner_user_id | text | 예 |  | auth_user.id (삭제 시 no action) |
| archived | boolean |  | `false` |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `community_forums_slug_uq`, 고유 `community_forums_coop_uq`

## community_likes

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| post_id | uuid |  |  | community_posts.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| created_at | timestamp with time zone |  | `sql` |  |

## community_posts

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| forum_id | uuid |  |  | community_forums.id (삭제 시 cascade) |
| author_id | text |  |  | auth_user.id (삭제 시 no action) |
| title | text |  |  |  |
| body | text |  |  |  |
| type | text |  | `discussion` |  |
| status | text |  | `published` |  |
| version | integer |  | `1` |  |
| pinned | boolean |  | `false` |  |
| like_count | integer |  | `0` |  |
| comment_count | integer |  | `0` |  |
| last_comment_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `community_posts_forum_idx`, `community_posts_author_idx`

## community_reports

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| target_type | text |  |  |  |
| target_id | uuid |  |  |  |
| reporter_id | text |  |  | auth_user.id (삭제 시 cascade) |
| reason | text |  |  |  |
| status | text |  | `open` |  |
| resolution | text | 예 |  |  |
| resolved_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| resolved_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `community_reports_once_uq`, `community_reports_status_idx`

## consult_requests

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| screen_id | uuid | 예 |  | screens.id (삭제 시 set null) |
| topic | text |  |  |  |
| status | text |  | `open` |  |
| done_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| done_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `consult_requests_org_status_idx`

## content_assets

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| name | text |  |  |  |
| mime_type | text |  |  |  |
| size | integer |  |  |  |
| sha256 | text |  |  |  |
| bytes | bytea | 예 |  |  |
| storage_key | text | 예 |  |  |
| rights_confirmed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| rights_confirmed_at | timestamp with time zone | 예 |  |  |
| rights_terms_version | text | 예 |  |  |
| copied_from_asset_id | uuid | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `content_assets_org_idx`

## content_items

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| origin | content_origin |  |  |  |
| status | content_status |  | `draft` |  |
| version | integer |  | `1` |  |
| title | text |  |  |  |
| summary | text | 예 |  |  |
| body | text |  |  |  |
| public_key | text |  |  |  |
| on_homepage | boolean |  | `false` |  |
| source_content_id | uuid | 예 |  |  |
| source_org_id | uuid | 예 |  |  |
| source_org_name | text | 예 |  |  |
| source_version | integer | 예 |  |  |
| commercial_use | boolean |  | `true` |  |
| attribution_required | boolean |  | `false` |  |
| attribution_text | text | 예 |  |  |
| channel | text |  |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| updated_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `content_items_org_idx`, `content_items_shared_idx`

## content_products

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| content_id | uuid |  |  | content_items.id (삭제 시 cascade) |
| product_id | uuid |  |  | products.id (삭제 시 no action) |

색인: `content_products_product_idx`

## coop_supply_proposal_items

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| proposal_id | uuid |  |  | coop_supply_proposals.id (삭제 시 cascade) |
| offer_id | uuid |  |  | supplier_offers.id (삭제 시 cascade) |
| unit_price_won | integer |  |  |  |
| total_limit | integer | 예 |  |  |
| per_store_limit | integer | 예 |  |  |
| per_order_limit | integer | 예 |  |  |

색인: `coop_supply_items_offer_idx`

## coop_supply_proposals

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| supplier_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| cooperative_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| batch_id | uuid |  |  |  |
| request_key | uuid |  |  |  |
| status | text |  | `pending` |  |
| kind | text |  | `regular` |  |
| event_starts_on | date | 예 |  |  |
| event_ends_on | date | 예 |  |  |
| min_order_won | integer |  | `0` |  |
| shipping_fee_won | integer |  | `0` |  |
| free_shipping_over_won | integer | 예 |  |  |
| note | text |  | `` |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| decided_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| decided_at | timestamp with time zone | 예 |  |  |
| decision_note | text | 예 |  |  |
| ended_at | timestamp with time zone | 예 |  |  |

색인: 고유 `coop_supply_proposals_request_uq`, 고유 `coop_supply_proposals_pending_uq`, 고유 `coop_supply_proposals_approved_uq`, `coop_supply_proposals_coop_idx`

## cooperative_memberships

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| cooperative_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| store_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| status | coop_membership_status |  | `applied` |  |
| application_answer | text | 예 |  |  |
| agreed_version | integer | 예 |  |  |
| agreed_at | timestamp with time zone | 예 |  |  |
| decided_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| decided_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `coop_memberships_store_idx`

## cooperative_notices

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| cooperative_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| title | text |  |  |  |
| body | text |  |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| archived_at | timestamp with time zone | 예 |  |  |

색인: `coop_notices_coop_created_idx`

## cooperative_profile_versions

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| version | integer |  |  |  |
| eligibility | text |  |  |  |
| policy_text | text |  |  |  |
| created_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

## cooperative_profiles

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| org_id 🔑 | uuid |  |  | organizations.id (삭제 시 cascade) |
| slug | text |  |  |  |
| collab_type | text |  | `cooperative` |  |
| intro | text |  | `` |  |
| industry | text |  |  |  |
| region | text |  |  |  |
| contact | text |  | `` |  |
| eligibility | text |  | `` |  |
| policy_text | text |  | `` |  |
| version | integer |  | `1` |  |
| features | jsonb |  |  |  |
| published | boolean |  | `false` |  |
| updated_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `cooperative_profiles_slug_uq`, `cooperative_profiles_search_idx`

## creator_notices

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| kind | text |  |  |  |
| message | text |  |  |  |
| participation_id | uuid | 예 |  | campaign_participations.id (삭제 시 cascade) |
| read_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `creator_notices_user_idx`

## creator_profiles

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| user_id 🔑 | text |  |  | auth_user.id (삭제 시 cascade) |
| display_name | text |  |  |  |
| bio | text |  | `` |  |
| channels | jsonb |  |  |  |
| work_links | jsonb |  |  |  |
| self_metrics | text |  | `` |  |
| hidden_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

## funding_accounts

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| funding_id | uuid |  |  | fundings.id (삭제 시 cascade) |
| bank_name | text |  |  |  |
| account_number | text |  |  |  |
| account_holder | text |  |  |  |
| payee_name | text |  |  |  |
| payee_biz_no | text | 예 |  |  |
| payee_relation | text |  | `` |  |
| change_reason | text |  | `` |  |
| status | funding_account_status |  | `pending` |  |
| review_note | text | 예 |  |  |
| reviewed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| reviewed_at | timestamp with time zone | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `funding_accounts_funding_idx`, 고유 `funding_accounts_pending_uq`

## funding_entries

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| participant_id | uuid |  |  | funding_participants.id (삭제 시 cascade) |
| kind | funding_entry_kind |  |  |  |
| amount_won | integer |  |  |  |
| note | text |  | `` |  |
| request_id | uuid |  |  |  |
| recorded_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `funding_entries_participant_idx`

## funding_notice_acks

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| notice_id | uuid |  |  | funding_notices.id (삭제 시 cascade) |
| store_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| acked_by | text |  |  | auth_user.id (삭제 시 no action) |
| acked_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `funding_notice_acks_uq`

## funding_notices

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| funding_id | uuid |  |  | fundings.id (삭제 시 cascade) |
| kind | text |  |  |  |
| body | text |  |  |  |
| account_id | uuid | 예 |  | funding_accounts.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `funding_notices_funding_idx`

## funding_participants

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| funding_id | uuid |  |  | fundings.id (삭제 시 cascade) |
| store_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| pledge_won | integer |  |  |  |
| withdrawn_at | timestamp with time zone | 예 |  |  |
| joined_by | text |  |  | auth_user.id (삭제 시 no action) |
| agreed_at | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `funding_participants_active_uq`, `funding_participants_store_idx`

## fundings

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| supplier_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| product_id | uuid | 예 |  | products.id (삭제 시 no action) |
| status | funding_status |  | `draft` |  |
| version | integer |  | `1` |  |
| title | text |  |  |  |
| summary | text |  | `` |  |
| description | text |  | `` |  |
| target_amount_won | integer |  |  |  |
| min_pledge_won | integer |  |  |  |
| max_participants | integer |  |  |  |
| starts_on | date |  |  |  |
| ends_on | date |  |  |  |
| reward_text | text |  | `` |  |
| operator_note | text | 예 |  |  |
| decided_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| decided_at | timestamp with time zone | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `fundings_status_idx`, `fundings_supplier_idx`

## import_requests

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| request_id | uuid |  |  |  |
| fingerprint | text |  |  |  |
| result | jsonb |  |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `import_requests_uq`

## inquiries

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| org_id | uuid | 예 |  | organizations.id (삭제 시 set null) |
| category | text |  |  |  |
| title | text |  |  |  |
| body | text |  |  |  |
| status | text |  | `open` |  |
| answer | text | 예 |  |  |
| answered_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| answered_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `inquiries_status_created_idx`, `inquiries_user_idx`

## invitations

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| email | text |  |  |  |
| role | member_role |  |  |  |
| token_hash | text |  |  |  |
| status | invitation_status |  | `pending` |  |
| invited_by | text |  |  | auth_user.id (삭제 시 no action) |
| accepted_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| expires_at | timestamp with time zone |  |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `invitations_org_idx`

## job_runs

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| job | text |  |  |  |
| status | text |  | `running` |  |
| started_at | timestamp with time zone |  | `sql` |  |
| finished_at | timestamp with time zone | 예 |  |  |
| detail | jsonb | 예 |  |  |
| error | text | 예 |  |  |

색인: `job_runs_job_started_idx`

## legal_profile

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | integer |  | `1` |  |
| data | jsonb |  |  |  |
| updated_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| updated_at | timestamp with time zone |  | `sql` |  |

## mail_outbox

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| kind | text |  |  |  |
| to_email | text |  |  |  |
| user_id | text | 예 |  | auth_user.id (삭제 시 set null) |
| org_id | uuid | 예 |  | organizations.id (삭제 시 set null) |
| subject | text |  |  |  |
| body_text | text | 예 |  |  |
| body_html | text | 예 |  |  |
| status | text |  | `pending` |  |
| attempts | integer |  | `0` |  |
| next_attempt_at | timestamp with time zone |  | `sql` |  |
| last_error | text | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| sent_at | timestamp with time zone | 예 |  |  |

색인: `mail_outbox_pending_idx`, `mail_outbox_created_idx`

## memberships

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| role | member_role |  |  |  |
| status | member_status |  |  |  |
| approved_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| approved_at | timestamp with time zone | 예 |  |  |
| revoked_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `memberships_org_user_uq`, `memberships_user_idx`

## notification_seen

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| seen_at | timestamp with time zone |  |  |  |

## notifications

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| kind | text |  |  |  |
| audience | text |  | `all` |  |
| message | text |  |  |  |
| target_type | text | 예 |  |  |
| target_id | text | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `notifications_org_created_idx`

## oauth_access_token

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| token | text | 예 |  |  |
| client_id | text |  |  | oauth_client.client_id (삭제 시 cascade) |
| session_id | text | 예 |  | auth_session.id (삭제 시 set null) |
| user_id | text | 예 |  | auth_user.id (삭제 시 cascade) |
| reference_id | text | 예 |  |  |
| authorization_code_id | text | 예 |  |  |
| resources | text[] | 예 |  |  |
| requested_user_info_claims | text[] | 예 |  |  |
| refresh_id | text | 예 |  | oauth_refresh_token.id (삭제 시 cascade) |
| expires_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone | 예 |  |  |
| revoked | timestamp with time zone | 예 |  |  |
| confirmation | jsonb | 예 |  |  |
| scopes | text[] |  |  |  |

색인: `oauth_access_token_client_id_idx`, `oauth_access_token_session_id_idx`, `oauth_access_token_user_id_idx`, `oauth_access_token_authorization_code_id_idx`, `oauth_access_token_refresh_id_idx`

## oauth_client

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| client_id | text |  |  |  |
| client_secret | text | 예 |  |  |
| client_discovery_id | text | 예 |  |  |
| disabled | boolean | 예 | `false` |  |
| skip_consent | boolean | 예 |  |  |
| enable_end_session | boolean | 예 |  |  |
| subject_type | text | 예 |  |  |
| scopes | text[] | 예 |  |  |
| client_credentials_scopes | text[] | 예 |  |  |
| user_id | text | 예 |  | auth_user.id (삭제 시 cascade) |
| created_at | timestamp with time zone | 예 |  |  |
| updated_at | timestamp with time zone | 예 |  |  |
| name | text | 예 |  |  |
| uri | text | 예 |  |  |
| icon | text | 예 |  |  |
| contacts | text[] | 예 |  |  |
| tos | text | 예 |  |  |
| policy | text | 예 |  |  |
| software_id | text | 예 |  |  |
| software_version | text | 예 |  |  |
| software_statement | text | 예 |  |  |
| redirect_uris | text[] |  |  |  |
| post_logout_redirect_uris | text[] | 예 |  |  |
| backchannel_logout_uri | text | 예 |  |  |
| backchannel_logout_session_required | boolean | 예 |  |  |
| token_endpoint_auth_method | text | 예 |  |  |
| application_type | text | 예 |  |  |
| jwks | text | 예 |  |  |
| jwks_uri | text | 예 |  |  |
| grant_types | text[] | 예 |  |  |
| response_types | text[] | 예 |  |  |
| require_pkce | boolean | 예 |  |  |
| dpop_bound_access_tokens | boolean | 예 | `false` |  |
| reference_id | text | 예 |  |  |
| metadata | jsonb | 예 |  |  |

색인: `oauth_client_user_id_idx`

## oauth_client_assertion

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| expires_at | timestamp with time zone |  |  |  |

## oauth_client_resource

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| client_id | text |  |  | oauth_client.client_id (삭제 시 cascade) |
| resource_id | text |  |  | oauth_resource.identifier (삭제 시 cascade) |
| metadata | jsonb | 예 |  |  |
| created_at | timestamp with time zone | 예 |  |  |

색인: `oauth_client_resource_client_id_idx`, `oauth_client_resource_resource_id_idx`

## oauth_consent

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| client_id | text |  |  | oauth_client.client_id (삭제 시 cascade) |
| user_id | text | 예 |  | auth_user.id (삭제 시 cascade) |
| reference_id | text | 예 |  |  |
| resources | text[] | 예 |  |  |
| requested_user_info_claims | text[] | 예 |  |  |
| scopes | text[] |  |  |  |
| created_at | timestamp with time zone | 예 |  |  |
| updated_at | timestamp with time zone | 예 |  |  |

색인: `oauth_consent_client_id_idx`, `oauth_consent_user_id_idx`

## oauth_refresh_token

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| token | text |  |  |  |
| client_id | text |  |  | oauth_client.client_id (삭제 시 cascade) |
| session_id | text | 예 |  | auth_session.id (삭제 시 set null) |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| reference_id | text | 예 |  |  |
| authorization_code_id | text | 예 |  |  |
| resources | text[] | 예 |  |  |
| requested_user_info_claims | text[] | 예 |  |  |
| expires_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone | 예 |  |  |
| revoked | timestamp with time zone | 예 |  |  |
| rotated_at | timestamp with time zone | 예 |  |  |
| rotation_replay_response | text | 예 |  |  |
| rotation_replay_expires_at | timestamp with time zone | 예 |  |  |
| auth_time | timestamp with time zone | 예 |  |  |
| confirmation | jsonb | 예 |  |  |
| scopes | text[] |  |  |  |

색인: `oauth_refresh_token_client_id_idx`, `oauth_refresh_token_session_id_idx`, `oauth_refresh_token_user_id_idx`, `oauth_refresh_token_authorization_code_id_idx`

## oauth_resource

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | text |  |  |  |
| identifier | text |  |  |  |
| name | text |  |  |  |
| access_token_ttl | integer | 예 |  |  |
| refresh_token_ttl | integer | 예 |  |  |
| signing_algorithm | text | 예 |  |  |
| signing_key_id | text | 예 |  |  |
| allowed_scopes | text[] | 예 |  |  |
| custom_claims | jsonb | 예 |  |  |
| dpop_bound_access_tokens_required | boolean | 예 | `false` |  |
| disabled | boolean | 예 | `false` |  |
| created_at | timestamp with time zone | 예 |  |  |
| updated_at | timestamp with time zone | 예 |  |  |
| policy_version | integer | 예 | `1` |  |
| metadata | jsonb | 예 |  |  |

## onboarding_marks

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| scope | text |  |  |  |
| item_key | text |  |  |  |
| mark | text |  |  |  |
| updated_at | timestamp with time zone |  | `sql` |  |

## operator_kakao_connections

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| user_id 🔑 | text |  |  | auth_user.id (삭제 시 cascade) |
| credential_cipher | text | 예 |  |  |
| problem | text | 예 |  |  |
| sent_day | text | 예 |  |  |
| sent_count | integer |  | `0` |  |
| last_sent_at | timestamp with time zone | 예 |  |  |
| last_error | text | 예 |  |  |
| connected_at | timestamp with time zone | 예 |  |  |
| notice_checked_at | timestamp with time zone | 예 |  |  |
| updated_at | timestamp with time zone |  | `sql` |  |

## ops_alert_state

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| key 🔑 | text |  |  |  |
| signature | text |  |  |  |
| sent_at | timestamp with time zone |  | `sql` |  |

## order_items

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| order_id | uuid |  |  | orders.id (삭제 시 cascade) |
| product_id | uuid |  |  | products.id (삭제 시 no action) |
| quantity | integer |  |  |  |
| unit_price_won | integer | 예 |  |  |
| stock_taken | integer | 예 |  |  |

색인: `order_items_product_idx`

## orders

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| store_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| supplier_org_id | uuid | 예 |  | organizations.id (삭제 시 no action) |
| request_id | uuid |  |  |  |
| status | order_status |  | `draft` |  |
| memo | text | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| total_won | integer | 예 |  |  |
| submitted_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| submitted_at | timestamp with time zone | 예 |  |  |
| accepted_at | timestamp with time zone | 예 |  |  |
| shipped_at | timestamp with time zone | 예 |  |  |
| carrier | text | 예 |  |  |
| tracking_number | text | 예 |  |  |
| ship_to | jsonb | 예 |  |  |
| delivered_at | timestamp with time zone | 예 |  |  |
| closed_at | timestamp with time zone | 예 |  |  |
| closed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| close_reason | text | 예 |  |  |
| cooperative_org_id | uuid | 예 |  | organizations.id (삭제 시 no action) |
| supply_proposal_id | uuid | 예 |  |  |
| shipping_fee_won | integer | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `orders_store_request_uq`, `orders_supplier_status_idx`, `orders_store_created_idx`

## organizations

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| kind | org_kind |  |  |  |
| name | text |  |  |  |
| status | org_status |  | `pending` |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| reviewed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| reviewed_at | timestamp with time zone | 예 |  |  |
| closed_at | timestamp with time zone | 예 |  |  |
| termination_requested_at | timestamp with time zone | 예 |  |  |
| termination_requested_by | text | 예 |  |  |
| termination_reason | text | 예 |  |  |
| contract_ends_on | date | 예 |  |  |
| data_purge_on | date | 예 |  |  |
| termination_reminded_at | timestamp with time zone | 예 |  |  |
| files_purged_at | timestamp with time zone | 예 |  |  |
| low_stock_threshold | integer | 예 |  |  |
| min_order_won | integer | 예 |  |  |
| order_note | text | 예 |  |  |
| store_purposes | text[] | 예 |  |  |
| biz_no | text | 예 |  |  |
| ceo_name | text | 예 |  |  |
| phone | text | 예 |  |  |
| address | text | 예 |  |  |
| business_hours | text | 예 |  |  |
| sandbox | boolean |  | `false` |  |
| demo | boolean |  | `false` |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `organizations_kind_status_idx`

## payment_refunds

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| payment_id | uuid |  |  | payments.id (삭제 시 no action) |
| org_id | uuid |  |  | organizations.id (삭제 시 no action) |
| amount_won | integer |  |  |  |
| basis | text |  |  |  |
| reason | text |  |  |  |
| end_subscription | boolean |  | `false` |  |
| status | refund_status |  | `pending` |  |
| idempotency_key | uuid |  | `sql` |  |
| failure_code | text | 예 |  |  |
| failure_message | text | 예 |  |  |
| requested_by | text |  |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| completed_at | timestamp with time zone | 예 |  |  |

색인: `payment_refunds_payment_idx`, 고유 `payment_refunds_pending_uq`

## payments

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| subscription_id | uuid |  |  | subscriptions.id (삭제 시 cascade) |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| order_id | text |  |  |  |
| attempt | integer |  | `1` |  |
| idempotency_key | uuid |  | `sql` |  |
| amount_won | integer |  |  |  |
| period_start | timestamp with time zone |  |  |  |
| period_end | timestamp with time zone |  |  |  |
| status | payment_status |  | `pending` |  |
| payment_key | text | 예 |  |  |
| receipt_url | text | 예 |  |  |
| failure_code | text | 예 |  |  |
| failure_message | text | 예 |  |  |
| subsidy_record_id | uuid | 예 |  | subsidy_records.id (삭제 시 no action) |
| refunded_won | integer |  | `0` |  |
| approved_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `payments_subscription_period_uq`, `payments_org_created_idx`

## pc_designations

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 no action) |
| device_id | uuid |  |  | pc_devices.id (삭제 시 cascade) |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `pc_designations_uq`

## pc_devices

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 no action) |
| name | text |  |  |  |
| platform | text |  |  |  |
| agent_version | text |  |  |  |
| credential_hash | text |  |  |  |
| status | pc_device_status |  | `active` |  |
| capabilities | jsonb | 예 |  |  |
| last_seen_at | timestamp with time zone | 예 |  |  |
| revoked_at | timestamp with time zone | 예 |  |  |
| revoked_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `pc_devices_org_idx`

## pc_jobs

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| device_id | uuid |  |  | pc_devices.id (삭제 시 cascade) |
| requested_by | text |  |  | auth_user.id (삭제 시 no action) |
| channel | text |  |  |  |
| request_id | uuid |  |  |  |
| fingerprint | text |  |  |  |
| kind | text |  |  |  |
| input | jsonb |  |  |  |
| risk | text |  |  |  |
| note | text |  | `` |  |
| procedure_id | uuid | 예 |  | pc_procedures.id (삭제 시 set null) |
| run_id | uuid | 예 |  | pc_procedure_runs.id (삭제 시 cascade) |
| step_index | integer | 예 |  |  |
| status | pc_job_status |  |  |  |
| confirmed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| confirmed_at | timestamp with time zone | 예 |  |  |
| attempts | integer |  | `0` |  |
| lease_until | timestamp with time zone | 예 |  |  |
| started_at | timestamp with time zone | 예 |  |  |
| finished_at | timestamp with time zone | 예 |  |  |
| result | jsonb | 예 |  |  |
| error | jsonb | 예 |  |  |
| reviewed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| reviewed_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `pc_jobs_request_uq`, `pc_jobs_device_status_idx`, `pc_jobs_org_created_idx`, 고유 `pc_jobs_run_step_uq`

## pc_pairing_codes

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 no action) |
| code_hash | text |  |  |  |
| expires_at | timestamp with time zone |  |  |  |
| used_at | timestamp with time zone | 예 |  |  |
| device_id | uuid | 예 |  | pc_devices.id (삭제 시 set null) |
| created_at | timestamp with time zone |  | `sql` |  |

## pc_procedure_runs

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| procedure_id | uuid | 예 |  | pc_procedures.id (삭제 시 set null) |
| name | text |  |  |  |
| device_id | uuid |  |  | pc_devices.id (삭제 시 cascade) |
| requested_by | text |  |  | auth_user.id (삭제 시 no action) |
| channel | text |  |  |  |
| request_id | uuid |  |  |  |
| fingerprint | text |  |  |  |
| steps | jsonb |  |  |  |
| risk | text |  |  |  |
| status | pc_run_status |  |  |  |
| current_step | integer |  | `0` |  |
| confirmed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| confirmed_at | timestamp with time zone | 예 |  |  |
| finished_at | timestamp with time zone | 예 |  |  |
| error | jsonb | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `pc_runs_request_uq`, `pc_runs_org_created_idx`

## pc_procedures

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| name | text |  |  |  |
| description | text |  | `` |  |
| steps | jsonb |  |  |  |
| follow_up | text |  | `` |  |
| use_count | integer |  | `0` |  |
| last_used_at | timestamp with time zone | 예 |  |  |
| source_job_id | uuid | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| archived_at | timestamp with time zone | 예 |  |  |

색인: 고유 `pc_procedures_name_uq`

## platform_admins

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| user_id 🔑 | text |  |  | auth_user.id (삭제 시 cascade) |
| created_at | timestamp with time zone |  | `sql` |  |
| role | text |  | `admin` |  |
| duties | text[] |  | `sql` |  |
| granted_by | text | 예 |  | auth_user.id (삭제 시 set null) |
| updated_at | timestamp with time zone |  | `sql` |  |
| revoked_at | timestamp with time zone | 예 |  |  |
| revoked_by | text | 예 |  | auth_user.id (삭제 시 set null) |

## platform_invitations

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| email | text |  |  |  |
| role | text |  |  |  |
| duties | text[] |  | `sql` |  |
| token_hash | text |  |  |  |
| status | text |  | `pending` |  |
| invited_by | text | 예 |  | auth_user.id (삭제 시 set null) |
| expires_at | timestamp with time zone |  |  |  |
| accepted_by | text | 예 |  | auth_user.id (삭제 시 set null) |
| accepted_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `platform_invitations_token_uq`, `platform_invitations_email_idx`

## policy_acceptances

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| user_id | text |  |  | auth_user.id (삭제 시 no action) |
| document_id | uuid |  |  | policy_documents.id (삭제 시 no action) |
| kind | policy_kind |  |  |  |
| audience | policy_audience |  | `all` |  |
| version | integer |  |  |  |
| content_hash | text |  |  |  |
| decision | text |  | `accepted` |  |
| method | text |  | `signup` |  |
| org_id | uuid | 예 |  |  |
| accepted_at | timestamp with time zone |  | `sql` |  |

색인: `policy_acceptances_doc_user_idx`, `policy_acceptances_user_idx`

## policy_documents

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| kind | policy_kind |  |  |  |
| audience | policy_audience |  | `all` |  |
| version | integer |  |  |  |
| title | text |  |  |  |
| content | text |  |  |  |
| content_hash | text |  |  |  |
| effective_date | date |  |  |  |
| effective_to | date | 예 |  |  |
| change_type | policy_change_type |  | `initial` |  |
| change_reason | text |  | `` |  |
| comparison | text |  | `` |  |
| requires_reacceptance | boolean |  | `false` |  |
| status | policy_status |  | `draft` |  |
| published_at | timestamp with time zone | 예 |  |  |
| published_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| withdrawn_at | timestamp with time zone | 예 |  |  |
| updated_at | timestamp with time zone |  | `sql` |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `policy_documents_scope_version_uq`, 고유 `policy_documents_open_uq`

## policy_notices

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| document_id | uuid |  |  | policy_documents.id (삭제 시 no action) |
| user_id | text |  |  | auth_user.id (삭제 시 no action) |
| email_queued | boolean |  | `false` |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `policy_notices_uq`

## product_corrections

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| product_id | uuid |  |  | products.id (삭제 시 cascade) |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| requested_by | text |  |  | auth_user.id (삭제 시 no action) |
| fields | jsonb |  |  |  |
| note | text |  |  |  |
| status | product_correction_status |  | `pending` |  |
| applied_fields | jsonb | 예 |  |  |
| resolution | text | 예 |  |  |
| resolved_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| resolved_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `product_corrections_pending_uq`, `product_corrections_status_idx`, `product_corrections_org_idx`

## product_guides

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| store_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| product_id | uuid |  |  | products.id (삭제 시 no action) |
| lang | text |  |  |  |
| body | text |  |  |  |
| updated_by | text |  |  | auth_user.id (삭제 시 no action) |
| updated_at | timestamp with time zone |  | `sql` |  |

## product_info_submissions

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| submitted_by | text |  |  | auth_user.id (삭제 시 no action) |
| channel | text |  |  |  |
| name | text |  |  |  |
| barcode | text | 예 |  |  |
| payload | jsonb |  |  |  |
| fingerprint | text |  |  |  |
| status | product_info_status |  | `pending` |  |
| product_id | uuid | 예 |  | products.id (삭제 시 no action) |
| reviewed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| reviewed_at | timestamp with time zone | 예 |  |  |
| reject_reason | text | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `product_info_pending_uq`, `product_info_status_idx`

## products

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| name | text |  |  |  |
| barcode | text | 예 |  |  |
| brand | text | 예 |  |  |
| category | text | 예 |  |  |
| spec | text | 예 |  |  |
| tax_type | text | 예 |  |  |
| status | product_status |  | `unverified` |  |
| submitted_by_org_id | uuid |  |  | organizations.id (삭제 시 no action) |
| submitted_by | text |  |  | auth_user.id (삭제 시 no action) |
| reviewed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| reviewed_at | timestamp with time zone | 예 |  |  |
| info | jsonb | 예 |  |  |
| info_updated_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `products_verified_barcode_uq`, `products_barcode_idx`, `products_name_key_idx`

## program_manuals

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| program_name | text |  |  |  |
| program_version | text |  | `` |  |
| title | text |  |  |  |
| body | text |  |  |  |
| source_note | text |  | `` |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| updated_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |
| archived_at | timestamp with time zone | 예 |  |  |

색인: `program_manuals_org_idx`

## public_inquiries

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| kind | text |  |  |  |
| company_name | text |  |  |  |
| contact_name | text |  |  |  |
| email | text |  |  |  |
| phone | text | 예 |  |  |
| message | text |  |  |  |
| agreed_at | timestamp with time zone |  |  |  |
| status | text |  | `open` |  |
| note | text | 예 |  |  |
| handled_by | text | 예 |  | auth_user.id (삭제 시 set null) |
| handled_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `public_inquiries_status_created_idx`

## public_views_daily

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| target_type | text |  |  |  |
| target_key | text |  |  |  |
| day | date |  |  |  |
| count | integer |  | `0` |  |

## qr_codes

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| code | text |  |  |  |
| label | text |  |  |  |
| target_type | qr_target_type |  |  |  |
| content_id | uuid | 예 |  | content_items.id (삭제 시 set null) |
| product_id | uuid | 예 |  | products.id (삭제 시 no action) |
| url | text | 예 |  |  |
| active | boolean |  | `true` |  |
| blocked_at | timestamp with time zone | 예 |  |  |
| blocked_reason | text | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `qr_codes_org_idx`, `qr_codes_content_idx`

## recruitment_applications

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| recruitment_id | uuid |  |  | recruitments.id (삭제 시 cascade) |
| store_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| status | application_status |  | `pending` |  |
| message | text |  | `` |  |
| decision_reason | text | 예 |  |  |
| applied_by | text |  |  | auth_user.id (삭제 시 no action) |
| decided_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| decided_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `recruitment_applications_active_uq`, `recruitment_applications_store_idx`, `recruitment_applications_recruitment_idx`

## recruitments

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| supplier_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| product_id | uuid |  |  | products.id (삭제 시 no action) |
| title | text |  |  |  |
| description | text |  | `` |  |
| supply_price_won | integer |  |  |  |
| consumer_price_won | integer | 예 |  |  |
| conditions | text |  | `` |  |
| status | recruitment_status |  | `recruiting` |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `recruitments_supplier_product_uq`, `recruitments_status_idx`

## reminder_sends

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| kind | text |  |  |  |
| target_id | uuid |  |  |  |
| sent_at | timestamp with time zone |  | `sql` |  |

## request_limits

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| key 🔑 | text |  |  |  |
| window_start | timestamp with time zone |  | `sql` |  |
| count | integer |  | `1` |  |

색인: `request_limits_window_idx`

## screens

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| key | text |  |  |  |
| name | text |  |  |  |
| items | jsonb |  |  |  |
| enabled | boolean |  | `false` |  |
| consult_enabled | boolean |  | `false` |  |
| last_seen_at | timestamp with time zone | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `screens_org_idx`

## sheet_layouts

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| purpose | text |  |  |  |
| fingerprint | text |  |  |  |
| mapping | jsonb |  |  |  |
| updated_by | text | 예 |  | auth_user.id (삭제 시 set null) |
| updated_at | timestamp with time zone |  | `sql` |  |

## store_data_imports

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| kind | text |  |  |  |
| source | text |  |  |  |
| file_name | text |  |  |  |
| pc_job_id | uuid | 예 |  | pc_jobs.id (삭제 시 set null) |
| from_day | date |  |  |  |
| to_day | date |  |  |  |
| row_count | integer |  |  |  |
| item_count | integer |  |  |  |
| matched_count | integer |  |  |  |
| replaced_count | integer |  |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `store_data_imports_org_idx`

## store_data_settings

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| org_id 🔑 | uuid |  |  | organizations.id (삭제 시 cascade) |
| enabled | boolean |  | `false` |  |
| collect_amount | boolean |  | `false` |  |
| updated_by | text |  |  | auth_user.id (삭제 시 no action) |
| updated_at | timestamp with time zone |  | `sql` |  |

## store_listings

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| store_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| product_id | uuid |  |  | products.id (삭제 시 no action) |
| price_won | integer | 예 |  |  |
| video_url | text | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `store_listings_store_product_uq`, `store_listings_product_idx`

## store_message_entries

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| message_id | uuid |  |  | store_messages.id (삭제 시 cascade) |
| author | text |  |  |  |
| author_user_id | text | 예 |  | auth_user.id (삭제 시 set null) |
| body | text |  |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `store_message_entries_message_idx`, `store_message_entries_author_idx`

## store_messages

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| body | text |  |  |  |
| kind | text |  | `question` |  |
| product_name | text | 예 |  |  |
| items | jsonb | 예 |  |  |
| visit_date | date | 예 |  |  |
| reservation | text | 예 |  |  |
| status | text |  | `open` |  |
| last_author | text |  | `customer` |  |
| last_at | timestamp with time zone |  | `sql` |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `store_messages_org_idx`, `store_messages_user_idx`

## store_sales_daily

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| day | date |  |  |  |
| item_key | text |  |  |  |
| product_id | uuid | 예 |  | products.id (삭제 시 set null) |
| barcode | text | 예 |  |  |
| name | text | 예 |  |  |
| qty | numeric(14, 3) |  |  |  |
| import_id | uuid |  |  | store_data_imports.id (삭제 시 cascade) |
| amount_won | bigint | 예 |  |  |

색인: `store_sales_daily_product_idx`

## store_sites

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| org_id 🔑 | uuid |  |  | organizations.id (삭제 시 cascade) |
| slug | text |  |  |  |
| title | text |  |  |  |
| intro | text |  | `` |  |
| enabled | boolean |  | `false` |  |
| draft | jsonb | 예 |  |  |
| draft_version | integer |  | `0` |  |
| draft_updated_at | timestamp with time zone | 예 |  |  |
| published | jsonb | 예 |  |  |
| published_at | timestamp with time zone | 예 |  |  |
| published_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| previous | jsonb | 예 |  |  |
| previous_published_at | timestamp with time zone | 예 |  |  |
| updated_by | text |  |  | auth_user.id (삭제 시 no action) |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `store_sites_slug_uq`

## store_stock_snapshots

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| day | date |  |  |  |
| item_key | text |  |  |  |
| product_id | uuid | 예 |  | products.id (삭제 시 set null) |
| barcode | text | 예 |  |  |
| name | text | 예 |  |  |
| qty | numeric(14, 3) |  |  |  |
| import_id | uuid |  |  | store_data_imports.id (삭제 시 cascade) |

## subscription_price_consents

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| subscription_id | uuid |  |  | subscriptions.id (삭제 시 cascade) |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| charge_at | timestamp with time zone |  |  |  |
| previous_won | integer | 예 |  |  |
| amount_won | integer |  |  |  |
| decision | price_consent_decision |  |  |  |
| decided_by | text |  |  | auth_user.id (삭제 시 no action) |
| decided_at | timestamp with time zone |  | `sql` |  |

색인: `subscription_price_consents_sub_idx`

## subscription_prices

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| amount_won | integer |  |  |  |
| effective_from | timestamp with time zone |  |  |  |
| created_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

## subscriptions

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| status | subscription_status |  | `pending` |  |
| current_period_start | timestamp with time zone | 예 |  |  |
| current_period_end | timestamp with time zone | 예 |  |  |
| cancel_at_period_end | boolean |  | `false` |  |
| renewal_notice_for | timestamp with time zone | 예 |  |  |
| customer_key | text |  |  |  |
| billing_key_enc | text | 예 |  |  |
| card_summary | text | 예 |  |  |
| failed_attempts | integer |  | `0` |  |
| agreed_amount_won | integer | 예 |  |  |
| price_consent_requested_for | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

## subsidy_records

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| program_name | text |  |  |  |
| starts_on | date |  |  |  |
| ends_on | date |  |  |  |
| note | text | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `subsidy_records_org_idx`

## supplier_offers

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| supplier_org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| product_id | uuid |  |  | products.id (삭제 시 no action) |
| supplier_code | text | 예 |  |  |
| supply_price_won | integer |  |  |  |
| stock | integer | 예 |  |  |
| active | boolean |  | `true` |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `supplier_offers_product_uq`, 고유 `supplier_offers_code_uq`

## trade_document_photos

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| document_id | uuid |  |  | trade_documents.id (삭제 시 cascade) |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| page | integer |  |  |  |
| sha256 | text |  |  |  |
| mime_type | text |  |  |  |
| size | integer |  |  |  |
| bytes | bytea | 예 |  |  |
| storage_key | text | 예 |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |
| replaced_at | timestamp with time zone | 예 |  |  |

색인: 고유 `trade_document_photos_page_uq`, `trade_document_photos_hash_idx`

## trade_document_revisions

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| document_id | uuid |  |  | trade_documents.id (삭제 시 cascade) |
| version | integer |  |  |  |
| revision | text |  |  |  |
| document | jsonb |  |  |  |
| photo_hashes | jsonb |  |  |  |
| channel | text |  |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| created_at | timestamp with time zone |  | `sql` |  |

색인: 고유 `trade_document_revisions_uq`

## trade_documents

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| org_id | uuid |  |  | organizations.id (삭제 시 cascade) |
| state | trade_document_state |  | `draft` |  |
| version | integer |  | `1` |  |
| revision | text |  |  |  |
| document | jsonb |  |  |  |
| document_type | trade_document_type |  |  |  |
| seller_name | text | 예 |  |  |
| issued_on | date | 예 |  |  |
| line_total | numeric(20, 6) | 예 |  |  |
| document_fingerprint | text | 예 |  |  |
| content_fingerprint | text |  |  |  |
| links | jsonb | 예 |  |  |
| duplicate_of_id | uuid | 예 |  |  |
| duplicate_reason | text | 예 |  |  |
| corrects_id | uuid | 예 |  | trade_documents.id (삭제 시 set null) |
| correction_reason | text | 예 |  |  |
| missing_original_acknowledged | boolean |  | `false` |  |
| channel | text |  |  |  |
| created_by | text |  |  | auth_user.id (삭제 시 no action) |
| updated_by | text |  |  | auth_user.id (삭제 시 no action) |
| confirmed_by | text | 예 |  | auth_user.id (삭제 시 no action) |
| confirmed_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

색인: `trade_documents_org_idx`, `trade_documents_doc_fp_idx`, `trade_documents_content_fp_idx`, `trade_documents_corrects_idx`

## user_mail_prefs

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| user_id 🔑 | text |  |  | auth_user.id (삭제 시 cascade) |
| notify_email | boolean |  | `true` |  |
| updated_at | timestamp with time zone |  | `sql` |  |

## user_notices

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| id 🔑 | uuid |  | `sql` |  |
| user_id | text |  |  | auth_user.id (삭제 시 cascade) |
| kind | text |  |  |  |
| message | text |  |  |  |
| org_id | uuid | 예 |  | organizations.id (삭제 시 set null) |
| read_at | timestamp with time zone | 예 |  |  |
| created_at | timestamp with time zone |  | `sql` |  |

색인: `user_notices_user_idx`

## user_preferences

| 열 | 형식 | 비움 | 기본값 | 참조 |
| --- | --- | --- | --- | --- |
| user_id 🔑 | text |  |  | auth_user.id (삭제 시 cascade) |
| home_pinned | jsonb |  | `sql` |  |
| home_recent | jsonb |  | `sql` |  |
| updated_at | timestamp with time zone |  | `sql` |  |
