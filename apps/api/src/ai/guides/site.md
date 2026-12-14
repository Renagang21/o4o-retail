---
topic: site
order: 90
tools: get_site_kit, save_site_draft
---

# 매장 홈페이지

## 진행 순서

1. get_site_kit 으로 규칙·자리표시·현재 초안과 draftVersion 을 봅니다.
2. save_site_draft 에 페이지 HTML 조각·CSS 와 expectedVersion(=draftVersion)을 보내 초안만 저장합니다. 매장 이름·전화·주소는 자리표시로 넣습니다.
3. 게시는 사용자가 화면의 ‘홈페이지’에서 미리보기로 확인한 뒤 합니다. 방문 수는 list_store_channels 로 봅니다.

## 주의

- DRAFT_CONFLICT 면 그사이 다른 곳에서 저장한 것입니다. get_site_kit 으로 다시 불러와 고칩니다.
- 스크립트·외부 폼은 저장할 때 빠집니다(결과의 removed).
