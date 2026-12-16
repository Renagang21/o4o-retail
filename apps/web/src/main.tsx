import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installKeyboardHelpers } from './a11y';
import { loadSite, serviceName } from './site';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles/index.css';

installKeyboardHelpers();

// 주소 체계(서비스별 서브도메인)를 먼저 읽고 화면을 그린다
void loadSite().then(() => {
  document.title = serviceName();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
