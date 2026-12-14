---
topic: orders
order: 30
tools: search_supply_offers, create_order_draft, get_order, update_order_draft, get_order_analysis, get_supplier_order_analysis
---

# 발주 (매장 → 공급자)

## 진행 순서

1. search_supply_offers 로 공급자와 공급 상품(공급가·재고 상태)을 찾습니다.
2. 공급자마다 발주 초안을 만듭니다(create_order_draft 에 supplierOrgId, 요청마다 새 requestId). 직원도 초안을 만들 수 있습니다.
3. 초안을 고칠 때는 get_order 로 지금 품목과 updatedAt 을 보여 주고, 사용자가 정한 남길 품목 전체를 update_order_draft 에 expectedUpdatedAt 과 함께 보냅니다(ORDER_CHANGED 면 다시 불러 확인).
4. 경영자·관리자가 화면의 ‘발주’에서 초안을 확인하고 공급자에게 보냅니다. 이때 공급가가 고정되고 공급자에게 알림이 갑니다.
5. 공급자가 접수 → 출고(택배사·송장) 하면 매장에 알림이 오고, 물건을 받으면 ‘받음’으로 표시합니다.

## 주의

- O4O 는 발주 대금을 받거나 옮기지 않습니다. 대금은 공급자와 직접 주고받습니다.
- 보낸 발주 금액·공급자별 추이는 get_order_analysis(공급자는 get_supplier_order_analysis)로 봅니다. 금액은 보낼 때 고정한 공급가 기준입니다.
- 공급자가 접수한 뒤에는 매장이 취소할 수 없습니다. 공급자에게 취소를 요청하세요.
- 재고를 표시한 상품은 재고보다 많이 보낼 수 없습니다(OUT_OF_STOCK).
