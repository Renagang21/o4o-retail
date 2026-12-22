import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { GuideVideoList, type GuideVideoItem } from '../../../src/parts/GuideVideoList';
import '../../../src/styles/index.css';

/*
 * 시험 전용 화면(빌드한 웹에 들어가지 않는다): 영상 가이드 목록 부품만 띄우고, 시험이 window.renderGuide 로 자료를 바꿔 넣는다.
 * 실제 공개 화면 연결·저장은 #46 결정 뒤.
 */
const root = createRoot(document.getElementById('root')!);
(window as unknown as { renderGuide: (service: string, items: GuideVideoItem[]) => void }).renderGuide = (service, items) =>
  flushSync(() =>
    root.render(
      <main className="pub-main">
        <h1>{service} 영상 가이드</h1>
        <GuideVideoList items={items} />
      </main>,
    ),
  );
document.body.dataset.ready = '1';
