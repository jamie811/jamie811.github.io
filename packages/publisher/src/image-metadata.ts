import { inflateSync } from 'node:zlib';

const GPS_TAG = 0x8825;
const GPS_TEXT = /GPS(?:Latitude|Longitude|Position|Info)/i;

/** EXIF의 첫 묶음(IFD0)에 위치정보 표가 있는지 본다. 읽을 수 없으면 있는 것으로 본다. */
const exifHasGps = (data: Buffer): boolean => {
  const tiff = data.subarray(0, 6).toString('latin1') === 'Exif\0\0' ? data.subarray(6) : data;
  const order = tiff.subarray(0, 2).toString('latin1');
  if (order !== 'II' && order !== 'MM') return true;
  const u16 = (at: number) => (order === 'II' ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at: number) => (order === 'II' ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  try {
    const start = u32(4);
    return Array.from({ length: u16(start) }, (_, index) => u16(start + 2 + index * 12)).includes(GPS_TAG);
  } catch {
    return true;
  }
};

const pngHasGps = (data: Buffer): boolean => {
  for (let at = 8; at + 12 <= data.length; ) {
    const length = data.readUInt32BE(at);
    const type = data.subarray(at + 4, at + 8).toString('latin1');
    const chunk = data.subarray(at + 8, at + 8 + length);
    if (type === 'eXIf' && exifHasGps(chunk)) return true;
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      const name = chunk.indexOf(0);
      if (/^Raw profile type (?:exif|APP1|xmp)/i.test(chunk.subarray(0, name).toString('latin1'))) return true;
      const compressed = type === 'zTXt' || (type === 'iTXt' && chunk[name + 1] === 1);
      let text = chunk;
      if (compressed) {
        // zTXt: 이름\0 방식(1). iTXt: 이름\0 여부(1) 방식(1) 언어\0 번역\0
        const start = type === 'zTXt' ? name + 2 : chunk.indexOf(0, chunk.indexOf(0, name + 3) + 1) + 1;
        try {
          text = inflateSync(chunk.subarray(start), { maxOutputLength: 5_000_000 });
        } catch {
          return true;
        }
      }
      if (GPS_TEXT.test(text.toString('latin1'))) return true;
    }
    at += 12 + length;
  }
  return false;
};

const webpHasGps = (data: Buffer): boolean => {
  for (let at = 12; at + 8 <= data.length; ) {
    const type = data.subarray(at, at + 4).toString('latin1');
    const length = data.readUInt32LE(at + 4);
    const chunk = data.subarray(at + 8, at + 8 + length);
    if (type === 'EXIF' && exifHasGps(chunk)) return true;
    if (type === 'XMP ' && GPS_TEXT.test(chunk.toString('latin1'))) return true;
    at += 8 + length + (length % 2);
  }
  return false;
};

/** JPEG에는 미리보기 사진이 더 들어 있을 수 있어 파일 전체에서 EXIF를 찾는다. */
const jpegHasGps = (data: Buffer): boolean => {
  for (let at = data.indexOf('Exif\0\0', 0, 'latin1'); at !== -1; at = data.indexOf('Exif\0\0', at + 6, 'latin1')) {
    if (exifHasGps(data.subarray(at))) return true;
  }
  return GPS_TEXT.test(data.toString('latin1'));
};

/** 사진의 위치정보(EXIF, XMP)를 찾는다. */
export const hasLocation = (data: Buffer, kind: 'webp' | 'png' | 'jpg'): boolean =>
  kind === 'jpg' ? jpegHasGps(data) : kind === 'png' ? pngHasGps(data) : webpHasGps(data);
