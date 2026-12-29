import { createHash } from 'node:crypto';

const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');

/** 파일 이름과 내용으로 계산한다. 이름순으로 정렬하므로 읽은 순서와 관계없다. */
export const contentHash = (files: ReadonlyMap<string, Uint8Array>): string =>
  sha256(
    [...files]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, data]) => `${name}\0${sha256(data)}\n`)
      .join(''),
  );
