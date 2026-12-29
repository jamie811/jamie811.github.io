/** 태양 위치 근사식. 해 뜨는 시각의 오차는 몇 분 이내로, 화면 장식과 안내에 쓰기에 충분하다. */
const RAD = Math.PI / 180;
const DAY = 86_400_000;
const J2000 = Date.UTC(2000, 0, 1, 12);
/** 대기 굴절과 태양 반지름을 뺀 해 뜰 때의 고도 */
export const SUNRISE_ALTITUDE = -0.833;

export const SEOUL = { latitude: 37.5665, longitude: 126.978 };

const solar = (time: number) => {
  const days = (time - J2000) / DAY;
  const anomaly = (357.5291 + 0.98560028 * days) * RAD;
  const center = 1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly);
  const longitude = (357.5291 + 0.98560028 * days + center + 180 + 102.9372) * RAD;
  const tilt = 23.4393 * RAD;
  return {
    days,
    declination: Math.asin(Math.sin(longitude) * Math.sin(tilt)),
    rightAscension: Math.atan2(Math.sin(longitude) * Math.cos(tilt), Math.cos(longitude)),
  };
};

/** 태양의 고도(도). 0보다 크면 해가 떠 있다. */
export const sunAltitude = (time: number, { latitude, longitude } = SEOUL): number => {
  const { days, declination, rightAscension } = solar(time);
  const sidereal = (280.16 + 360.9856235 * days + longitude) * RAD;
  const hour = sidereal - rightAscension;
  const lat = latitude * RAD;
  return (
    Math.asin(Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(hour)) / RAD
  );
};

/** 주어진 시각 이후 처음으로 해가 뜨는 시각 */
export const nextSunrise = (time: number, place = SEOUL): number => {
  const up = (at: number) => sunAltitude(at, place) >= SUNRISE_ALTITUDE;
  const step = 10 * 60_000;
  let start = time;
  while (up(start) || !up(start + step)) {
    start += step;
    if (start - time > 2 * DAY) throw new Error('해가 뜨는 시각을 찾을 수 없습니다');
  }
  let end = start + step;
  while (end - start > 1000) {
    const middle = (start + end) / 2;
    if (up(middle)) end = middle;
    else start = middle;
  }
  return end;
};

export const formatRemaining = (milliseconds: number): string => {
  const minutes = Math.max(1, Math.ceil(milliseconds / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours > 0 && `${hours}시간`, rest > 0 && `${rest}분`].filter(Boolean).join(' ');
};
