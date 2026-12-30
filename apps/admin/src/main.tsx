import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

type Health = 'checking' | 'ready' | 'unavailable';

function App() {
  const [health, setHealth] = useState<Health>('checking');
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    fetch('/api/health', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const body: unknown = await response.json();
        if (!response.ok || typeof body !== 'object' || body === null ||
          !('status' in body) || body.status !== 'ok' || !('service' in body) ||
          body.service !== 'blog-admin') throw new Error('Health check failed');
        if (active) setHealth('ready');
      })
      .catch(() => { if (active) setHealth('unavailable'); })
      .finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, []);
  return (
    <main className="mx-auto max-w-2xl px-5 py-20 sm:px-8">
      <header className="border-b pb-5">
        <p className="text-sm text-sub">해 뜰 때까지</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">관리자</h1>
      </header>
      <section className="py-8" aria-labelledby="status-title">
        <h2 id="status-title" className="text-lg font-semibold">실행 상태</h2>
        <p className="mt-3 text-sub" role="status">{health === 'checking' ? '확인 중' : health === 'ready' ? '관리자 API 실행 중' : '관리자 API 연결 실패'}</p>
        <p className="mt-3 text-sm text-sub">초기 실행 환경입니다. 로그인 및 콘텐츠 관리는 후속 단계에서 활성화됩니다.</p>
      </section>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing root');
createRoot(root).render(<StrictMode><App /></StrictMode>);
