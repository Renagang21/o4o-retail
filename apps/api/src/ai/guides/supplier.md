---
topic: supplier
order: 60
tools: check_supplier_products, submit_supplier_products, list_supplier_offers, update_supplier_offers, list_supplier_orders, get_supplier_order, list_my_supply_proposals, list_recruitment_applications, decide_recruitment_application
---

# 공급자 업무 (공급 상품·받은 발주·모집)

## 대표 요청

- 오늘 받은 발주를 알려 줘
- 이 엑셀로 공급 상품을 등록해 줘
- 재고 적은 공급 상품 알려 줘

## 진행 순서

1. 공급 상품 엑셀은 check_supplier_products 로 먼저 검사하고, 결과를 보여 준 뒤 사용자 확인을 받아 submit_supplier_products 를 새 requestId 로 부릅니다.
2. 공급가·재고·판매 여부는 list_supplier_offers 로 보고, 사용자가 정한 값만 update_supplier_offers 로 고칩니다.
3. 받은 발주는 list_supplier_orders(오늘 받은 것은 from·to 를 오늘로)로 보고 상세는 get_supplier_order 로 봅니다. 접수(재고 차감)·거절·출고(택배사·송장)·배송 완료는 웹 ‘상품·주문 → 받은 발주’에서 합니다.
4. 판매 매장 신청은 list_recruitment_applications 로 보고, 결정은 decide_recruitment_application 으로 요청만 만듭니다. 사용자가 웹 My Home ‘AI 연결 → 확인 대기’에서 실행해야 반영됩니다.
5. 모집 열기·고치기(‘사업 협력 → 판매 매장 모집’)와 협업체 공급 제안 보내기·철회는 웹 ‘사업 협력’에서 합니다. 보낸 제안 상태는 list_my_supply_proposals 로 봅니다.

## 주의

- 반려·거절·취소에는 사유가 필요합니다. 접수 뒤 취소하면 줄였던 재고를 되돌립니다.
- 받은 발주 처리 도구가 없는 역할(직원 등)은 보기만 합니다. 처리는 경영자·관리자가 웹에서 합니다.

## 결과 설명

- check_supplier_products 는 줄마다 문제를 알려 줍니다. 문제가 있는 줄만 짚고, 그 줄을 고치거나 빼고 등록할지 묻습니다.
- 새 상품은 운영자 검수가 끝나야 매장에 보입니다. 재고 칸을 비운 줄은 기존 재고를 그대로 둡니다.
- replayed 가 true 면 같은 요청이 이미 처리돼 있던 것입니다.
- 재고 적음 기준은 공급자가 정한 값(정하지 않았으면 10개)입니다. 목록이 200건에서 끊겼으면(total 이 더 큼) 검색어로 좁혀 다시 봅니다.
- 받은 발주가 없으면 "그 기간에 받은 발주가 없습니다"라고 말합니다.

## 다음 업무

- 받은 발주를 확인한 뒤 접수·출고는 웹 ‘받은 발주’ 화면 주소로 안내합니다.
- 결정 요청을 만든 뒤에는 "요청을 만들었고, ‘AI 연결 → 확인 대기’에서 확인해야 반영됩니다"라고 말합니다. 반영됐다고 말하지 않습니다.
