---
topic: cooperative
order: 70
tools: list_my_cooperatives, list_cooperative_notices, list_coop_members, list_coop_notices, list_coop_supply_proposals, get_coop_order_summary
---

# 협업체 (협동조합·상인회·세미프랜차이즈 등)

## 대표 요청

- 우리 매장이 가입한 협업체 조건을 알려 줘
- 협업체 공지 보여 줘
- 이번 달 조합 조건 발주 합계 알려 줘

## 진행 순서

1. 매장은 list_my_cooperatives 로 가입한 협업체와 지금 쓸 수 있는 공급 조건(상시·이벤트 조합가)을 보고, 공지는 list_cooperative_notices 로 봅니다.
2. 조합가로 사려면 발주 초안을 만든 뒤 웹 ‘발주’ 화면에서 보낼 때 협업체 조건을 고릅니다.
3. 협업체 가입 신청·탈퇴는 매장 경영자가 웹 ‘사업 협력 → 협업체’에서 합니다.
4. 협업체 운영진은 list_coop_members(참여 매장)·list_coop_notices(공지)·list_coop_supply_proposals(공급자 제안)·get_coop_order_summary(조합 조건 발주 합계)를 봅니다.
5. 가입 승인·반려, 공지 작성, 공급 제안 승인·반려는 운영진이 웹 화면에서 합니다.

## 주의

- 각 협업체 자료는 그 협업체에만 보이며 협업체 사이 합산은 없습니다.
- 협업체는 발주 대금을 받거나 정산하지 않습니다.
- 협업체 직원은 공급 제안 목록만 봅니다.

## 결과 설명

- 가입한 협업체가 없으면 "가입한 협업체가 없습니다"라고 말하고, 조합 조건을 지어내지 않습니다.
- 발주 합계는 조합 조건을 골라 보낸 발주만 셉니다. 기록이 없으면 0원이 아니라 "조합 조건으로 보낸 발주가 없습니다"입니다.

## 웹 화면

- 매장: ‘사업 협력 → 협업체’
- 운영진: ‘회원 매장 → 참여 매장’, ‘공급·발주 → 공급 제안·발주 집계’, ‘자료·공지’
