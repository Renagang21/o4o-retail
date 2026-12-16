import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installKeyboardHelpers } from './a11y';
import { currentSpace, loadSite, serviceName } from './site';
import { setTabBrand } from './tabBrand';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles/index.css';

installKeyboardHelpers();

// 주소 체계(서비스별 서브도메인)를 먼저 읽고 화면을 그린다
void loadSite().then(() => {
  document.title = serviceName();
  // 관리자 주소는 로그인 전에도 관리자 탭 아이콘·제목(retailtok)
  if (currentSpace() === 'admin') setTabBrand('admin');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
