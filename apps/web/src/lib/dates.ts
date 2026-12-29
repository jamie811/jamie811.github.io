const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 한국 날짜. 예: 2027-01-05 */
export const koreanDate = (iso: string) => parts.format(new Date(iso));

/** 화면에 쓰는 짧은 날짜. 예: 2027.01.05 */
export const shortDate = (iso: string) => koreanDate(iso).replaceAll('-', '.');

/** "2027-01" 형식의 기간을 화면용으로 바꾼다. 끝이 없으면 진행 중으로 본다. */
export const formatPeriod = (start?: string, end?: string) => {
  if (!start) return undefined;
  const month = (value: string) => value.replace('-', '.');
  return start === end ? month(start) : `${month(start)} – ${end ? month(end) : '진행 중'}`;
};
