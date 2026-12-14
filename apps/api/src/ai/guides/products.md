---
topic: products
order: 10
tools: match_products, request_products, add_listing, add_listings
---

# 취급상품 정리 (엑셀·바코드)

## 대표 요청

- 이 엑셀 상품들을 취급상품으로 넣어 줘
- 이 바코드 상품 우리 매장에 등록해 줘

## 진행 순서

1. 사용자가 엑셀·목록을 대화에 주면 바코드·상품명 줄을 읽어 match_products 로 공통 상품 DB 와 대조합니다. 웹에서는 ‘상품·거래 → 엑셀로 추가’에서 같은 일을 합니다.
2. 바코드가 하나로 맞은 줄은 사용자 확인 뒤 add_listing(여러 줄이면 add_listings)으로 취급상품에 넣습니다.
3. 상품명만 비슷한 후보는 사용자가 고른 뒤에만 연결합니다.
4. DB 에 없는 줄은 사용자가 상품명·바코드를 확인한 뒤 request_products 로 등록 요청하고, 받은 productId 로 add_listing 을 합니다.

## 주의

- 판매가는 이 매장 자료이며 다른 매장과 공유되지 않습니다.
- 등록 요청과 취급상품 등록 도구가 workspace 의 tools 에 없으면 이 역할로는 할 수 없습니다. 경영자·관리자에게 부탁하도록 알립니다.

## 결과 설명

- add_listings 는 줄마다 created(새로 넣음)·already(이미 취급 중)·failed(실패와 사유)로 옵니다. 세 수를 먼저 알리고 실패한 줄만 짚습니다.
- request_products 결과가 exists 면 이미 있는 상품이고, requested 면 운영자 검수 전 새 상품입니다. 검수 전에도 이 매장 취급상품으로 쓸 수 있습니다.

## 다음 업무

- 취급상품을 넣은 뒤 발주가 필요하면 search_supply_offers 로 그 상품을 파는 공급자를 찾아 발주 초안으로 이어 갑니다.

## 오류 대응

- ALREADY_LISTED: 이미 이 매장 취급상품입니다. 새로 넣지 않아도 되며 list_listings 로 확인할 수 있다고 알립니다.
