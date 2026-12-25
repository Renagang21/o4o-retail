import type { Me } from '../api';

/**
 * 공용 체험(Demo) 안내 띠(o4o-management #36 12/24 2번). 서버가 지정한 Demo 계정에만 보인다(/api/me 의 demo, 서버 DEMO_PROTECT 기본 off).
 * Demo 매장(memberships[].demo)에 속하면 경영자, 아니면 소비자 역할로 안내한다.
 * 여러 사람이 같은 계정을 쓰므로 실제 개인정보를 넣지 말 것, 남긴 자료가 다른 체험자에게 보이고 정리 때 지워진다는 것,
 * 기본 시연 자료는 고칠 수 없다는 것, 경영자에게는 AI 의 매장 PC 업무가 가상 PC 체험이라는 것(#45 B안, 실제 PC 연결 없음)을 알린다. 다른 체험자의 사례는 기존 화면(고객 문의·내 문의·상품·글)에서 그대로 본다.
 */
export function DemoNotice({ me }: { me: Me | null | undefined }) {
  if (!me?.demo) return null;
  const owner = me.memberships.some((m) => m.demo);
  return (
    <div className="note note-warn demo-notice" role="note" aria-label="공용 체험 계정 안내" data-demo-role={owner ? 'owner' : 'consumer'}>
      <p>
        <strong>공용 체험 계정</strong> · {owner ? '매장 경영자' : '소비자'} 역할로 여러 사람이 함께 씁니다.
      </p>
      <p>
        이름·연락처·주소·계좌·주문번호 같은 <strong>실제 개인정보는 넣지 마세요.</strong> 새로 만든 {owner ? '상품·글·문의 답변은' : '문의는'} 다른 체험자에게 보이고, 정리할 때 지워집니다.
      </p>
      <p>
        기본 시연 자료는 고치거나 지울 수 없습니다. {owner ? '고객 문의와 상품·글 화면에서' : '내 문의 화면에서'} 다른 체험자가 남긴 사례도 볼 수 있습니다.
      </p>
      {owner && (
        <p>
          AI 대화의 매장 PC 업무는 <strong>가상 PC 체험</strong>입니다. 실제 PC 에 연결하지 않고 미리 만든 가상 입고예정표만 읽습니다.
        </p>
      )}
    </div>
  );
}
