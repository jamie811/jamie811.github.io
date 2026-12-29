/** 코드 복사 버튼을 붙이고, 가로로 움직이는 표를 키보드로도 움직일 수 있게 한다. */
for (const pre of document.querySelectorAll<HTMLPreElement>('.prose pre')) {
  const block = document.createElement('div');
  block.className = 'code-block';
  pre.replaceWith(block);
  block.append(pre);
  if (!navigator.clipboard) continue;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copy-button';
  button.textContent = '복사';
  button.setAttribute('aria-live', 'polite');
  button.setAttribute('aria-label', '코드 복사');
  let timer: number | undefined;
  const show = (text: string) => {
    button.textContent = text;
    button.setAttribute('aria-label', `코드 ${text}`);
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      button.textContent = '복사';
      button.setAttribute('aria-label', '코드 복사');
    }, 2000);
  };
  button.addEventListener('click', () => {
    navigator.clipboard.writeText(pre.innerText).then(
      () => show('복사됨'),
      () => show('실패'),
    );
  });
  block.append(button);
}

const tables = document.querySelectorAll<HTMLTableElement>('.prose table');
const updateTables = () => {
  for (const table of tables) {
    if (table.scrollWidth > table.clientWidth) table.tabIndex = 0;
    else table.removeAttribute('tabindex');
  }
};
updateTables();
addEventListener('resize', updateTables);
