---
topic: ledger
order: 20
tools: prepare_trade_document, list_trade_documents, get_trade_document, get_trade_stats
---

# 거래장 (거래명세서 사진)

## 대표 요청

- 이 거래명세서 사진으로 거래장 초안 만들어 줘
- 이번 달 매입 얼마야?

## 진행 순서

1. 거래명세서 사진을 읽어 prepare_trade_document 로 초안을 만듭니다. 읽지 못하거나 확실하지 않은 값은 추측하지 않고 null 로 두고 unresolved 에 적습니다.
2. 사진 파일은 사용자가 웹 ‘상품·거래 → 거래장’에서 초안에 붙이고, 사진과 대조해 줄·합계 검사 결과를 본 뒤 확정합니다.
3. 확정한 기록만 매입·반품 통계에 들어갑니다. 통계는 get_trade_stats 로, 기록은 list_trade_documents·get_trade_document 로 봅니다.

## 주의

- 확정은 사람이 웹에서 합니다. 초안을 만든 것을 확정했다고 말하지 않습니다.
- 사진 원본은 AI 도구로 돌려주지 않습니다.

## 결과 설명

- 초안 결과의 unresolved·검사 결과에 걸린 줄만 짚고, 확정은 웹 거래장 화면에서 한다고 알립니다.
- get_trade_stats 의 금액은 확정한 기록만 코드로 계산한 값입니다. 금액을 모르는 기록 수가 있으면 함께 알립니다.
- 기록이 없는 기간은 "확정한 거래장이 없습니다"라고 말하고 매입 0원이라고 말하지 않습니다.
