import { useState } from 'react';

/** Temporary smoke-test island; remove when the approved UI is implemented. */
export default function ReactCheck() {
  const [count, setCount] = useState(0);

  return (
    <div className="space-y-2">
      <button
        type="button"
        className="rounded border border-neutral-500 px-4 py-2 focus-visible:outline-2 focus-visible:outline-offset-2"
        onClick={() => setCount((value) => value + 1)}
      >
        React 동작 확인
      </button>
      <p aria-live="polite">클릭 횟수: {count}</p>
    </div>
  );
}
