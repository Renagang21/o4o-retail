---
topic: supplier
order: 60
tools: check_supplier_products, submit_supplier_products, list_supplier_offers, update_supplier_offers, list_supplier_orders, list_my_supply_proposals
---

# 공급자 업무 (공급 상품·모집)

## 진행 순서

1. 공급 상품 엑셀을 check_supplier_products 로 먼저 확인하고, 사용자 확인 후 등록합니다.
2. 판매 매장 모집을 열고 들어온 매장 신청을 승인·반려합니다.
3. 공급 상품 재고·공급가는 list_supplier_offers 로 보고, 여러 줄은 update_supplier_offers 로 고칩니다(사용자 확인 후).
4. 받은 발주는 list_supplier_orders 로 보고, 화면의 ‘받은 발주’에서 접수(재고 차감)·거절(사유)·출고(택배사·송장)·배송 완료를 기록합니다.
5. 협업체에 보낸 공급 제안의 상태는 list_my_supply_proposals 로 봅니다. 제안 보내기·철회·종료는 화면에서 합니다.

## 주의

- 반려·종료·거절·취소에는 사유가 필요합니다.
- 접수 후 취소하면 줄였던 재고를 되돌립니다.
