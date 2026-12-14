---
topic: channels
order: 110
tools: get_product_guide, save_product_guide, list_consult_requests, complete_consult_request, list_store_channels
---

# 매장 채널 (QR·태블릿·상품 안내)

## 진행 순서

1. 취급상품의 ‘안내·영상’에서 한국어 안내를 쓰고, 필요하면 영어·중국어·일본어·베트남어 안내를 더합니다. 외부 AI 는 get_product_guide 로 한국어 안내를 읽고 번역해 save_product_guide 로 저장할 수 있습니다(사용자 확인 후).
2. 상품 QR 을 찍은 손님은 언어를 골라 안내를 보고, 영상 링크가 있으면 영상을 엽니다.
3. 태블릿 화면에서 ‘직원 호출 버튼’을 켜면 손님이 상품 찾기·문의·계산 버튼으로 직원을 부르고, 매장에 알림이 갑니다. 처리는 ‘공개 채널 → 직원 호출’에서 하거나, 외부 AI 가 list_consult_requests 로 보고 complete_consult_request 로 처리 완료를 표시합니다.
4. QR·TV/태블릿 화면 목록과 최근 30일 공개 페이지 방문 수는 list_store_channels 로 봅니다. 만들기·바꾸기는 화면에서 합니다.

## 주의

- 상품 안내는 일반 글입니다. 효능·효과를 지어내지 말고 상품 표시 사항 범위로 씁니다.
- QR 통계와 직원 호출에는 손님 정보가 남지 않습니다(하루 합계·버튼 종류만).
- 영상은 유튜브·비메오·네이버TV·인스타그램·틱톡 https 링크만 넣을 수 있습니다.
