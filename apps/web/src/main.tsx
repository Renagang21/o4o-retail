import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadSite } from './site';
import './styles.css';

// 주소 체계(서비스별 서브도메인)를 먼저 읽고 화면을 그린다
void loadSite().then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
);
