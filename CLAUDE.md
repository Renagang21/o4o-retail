# 작업 규칙 (o4o-화장품)

## 담당 범위

- **이 저장소(o4o-retail, o4o-화장품)만 담당한다.**
- **o4o-platform(o4o-약국) 작업은 하지 않는다**(2026-12-06 사용자 지시). 코드 수정 · branch · PR 을 만들지 않는다.
  - o4o-약국 코드는 읽고 참고만 한다(그대로 복사하지 않는다).
  - o4o-약국에 필요한 변경(API · 권한 · 가입 등)은 STAGE 문서에 「o4o-약국 요청」으로 적고 사용자에게 알린다.

## 진행 방식

- 단계는 크게, 단계마다 `docs/todo/STAGE-<n>.md` 를 먼저 만든다. 단계마다 branch 하나 · PR 하나.
- PR 은 draft 로 열고, CI 통과 뒤 Ready → squash 병합(head sha 지정) → 배포(Deploy workflow) 확인.
- 확인: `pnpm exec prettier --write .` 뒤 `pnpm run verify`.

## 말 · 용어

- 사용자에게는 한국어로 답한다.
- 「o4o-약국」 = o4o-platform, 「o4o-화장품」 = 이 저장소. 「본체」라는 말은 쓰지 않는다.

## 보안(공개 저장소)

- 비밀값 · 이메일 · 실명 · 개인정보를 커밋 · 문서 · PR 에 넣지 않는다.
- 자격 증명은 사용자가 GitHub Secrets 에 넣는다. 다루지 않는다.
