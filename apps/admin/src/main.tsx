import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

type Session =
  | { status: 'loading' | 'signed-out' | 'unavailable' }
  | { status: 'signed-in'; csrfToken: string };

function App() {
  const [session, setSession] = useState<Session>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(() => new URLSearchParams(window.location.search).get('auth') === 'failed'
    ? '로그인하지 못했습니다. 허용된 GitHub 계정으로 다시 시도해 주세요.' : '');
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    if (window.location.search === '?auth=failed') window.history.replaceState(null, '', '/');
    fetch('/api/session', { cache: 'no-store', credentials: 'same-origin', signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) {
          if (active) setSession({status:'signed-out'});
          return;
        }
        const data: unknown = await response.json();
        if (!response.ok || !data || typeof data !== 'object' || !('authenticated' in data) ||
            data.authenticated !== true || !('csrfToken' in data) || typeof data.csrfToken !== 'string') throw new Error('Session check failed');
        if (active) setSession({ status: 'signed-in', csrfToken: data.csrfToken });
      })
      .catch(() => { if (active) setSession({status:'unavailable'}); })
      .finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, []);

  async function logout() {
    if (session.status !== 'signed-in' || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/auth/logout', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'X-CSRF-Token': session.csrfToken }, signal: AbortSignal.timeout(5000),
      });
      if (!response.ok && response.status !== 401) throw new Error('Logout failed');
      setSession({status:'signed-out'});
      setMessage('관리자 앱에서 로그아웃했습니다.');
    } catch {
      setMessage('로그아웃하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.');
    } finally { setBusy(false); }
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-16 sm:px-8 sm:py-24">
      <header className="border-b pb-6">
        <p className="text-sm text-sub">해 뜰 때까지</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">관리자</h1>
      </header>
      <section className="py-8" aria-labelledby="session-title">
        {session.status === 'loading' && <p role="status" className="text-sub">로그인 상태 확인 중…</p>}
        {session.status === 'signed-out' && <>
          <h2 id="session-title" className="text-xl font-semibold">GitHub 로그인</h2>
          <p className="mt-3 text-sub">허용된 GitHub 계정으로 관리자 인증을 완료하세요.</p>
          <a className="action mt-6 inline-flex items-center justify-center rounded-md px-5 py-3 font-semibold" href="/auth/login">GitHub로 로그인</a>
        </>}
        {session.status === 'signed-in' && <>
          <h2 id="session-title" className="text-xl font-semibold">로그인 완료</h2>
          <p className="mt-3 text-sub">관리자 인증이 완료되었습니다.</p>
          <button className="action-secondary mt-6 rounded-md border px-4 py-3 font-semibold" type="button" disabled={busy} onClick={() => { void logout(); }}>
            {busy ? '로그아웃 중…' : '로그아웃'}
          </button>
        </>}
        {session.status === 'unavailable' && <>
          <h2 id="session-title" className="text-xl font-semibold">연결 오류</h2>
          <p className="mt-3 text-sub">로그인 상태를 확인할 수 없습니다.</p>
          <button className="action-secondary mt-6 rounded-md border px-4 py-3 font-semibold" type="button" onClick={() => window.location.reload()}>다시 시도</button>
        </>}
        {message && <p role="status" className="mt-5 text-sm text-sub">{message}</p>}
      </section>
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing root');
createRoot(root).render(<StrictMode><App /></StrictMode>);
