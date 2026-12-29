/** 반영 작업은 npm 패키지 없이 실행하므로 이 파일은 외부 패키지를 쓰지 않는다. */
export type TargetType = 'post' | 'project' | 'page' | 'taxonomy' | 'settings';
export type TargetAction = 'publish' | 'unpublish';

export interface Target {
  type: TargetType;
  id: string;
  action: TargetAction;
}

/** 사용자에게 그대로 보여줄 수 있는 실패 이유 */
export class PublishError extends Error {
  readonly reasons: string[];
  constructor(reasons: string | string[]) {
    const list = Array.isArray(reasons) ? reasons : [reasons];
    super(list.join('\n'));
    this.name = 'PublishError';
    this.reasons = list;
  }
}

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA = /^[0-9a-f]{40}$/;
const IMAGE = /^[a-z0-9][a-z0-9_-]*\.(?:webp|png|jpe?g)$/;
const FOLDERS = { post: 'posts', project: 'projects', page: 'pages' } as const;
const FIXED_IDS: Partial<Record<TargetType, string[]>> = {
  page: ['about'],
  taxonomy: ['categories', 'tags'],
  settings: ['site'],
};
const MAX_TARGETS = 20;

export const targetKey = ({ type, id }: Pick<Target, 'type' | 'id'>) => `${type}/${id}`;

export const parseRevision = (value: string): string => {
  const revision = value.trim();
  if (!SHA.test(revision)) throw new PublishError('revision은 40자리 commit SHA여야 합니다');
  return revision;
};

const toTarget = (value: unknown): Target => {
  const { type, id, action, ...rest } = (value ?? {}) as Record<string, unknown>;
  const label = `${String(type)}/${String(id)}`.slice(0, 120);
  const types: unknown[] = ['post', 'project', 'page', 'taxonomy', 'settings'];
  if (!types.includes(type) || Object.keys(rest).length > 0) throw new PublishError(`발행 대상의 형식이 잘못됐습니다: ${label}`);
  const target = { type, id, action } as Target;
  if (typeof id !== 'string' || id.length > 80 || !ID.test(id)) throw new PublishError(`id가 잘못됐습니다: ${label}`);
  if (action !== 'publish' && action !== 'unpublish') throw new PublishError(`action이 잘못됐습니다: ${label}`);
  const fixed = FIXED_IDS[target.type];
  if (fixed && !fixed.includes(id)) throw new PublishError(`없는 대상입니다: ${label} (가능: ${fixed.join(', ')})`);
  if (fixed && action === 'unpublish') throw new PublishError(`사이트에 꼭 필요해 비공개로 바꿀 수 없습니다: ${label}`);
  return target;
};

/**
 * GitHub 화면에서는 `post/20270105-example, taxonomy/tags`처럼 적고 동작을 따로 고른다.
 * 관리자는 동작이 섞인 JSON 배열을 보낸다.
 */
export const parseTargets = (input: string, defaultAction: string): Target[] => {
  const text = input.trim();
  let values: unknown[];
  if (text.startsWith('[')) {
    try {
      values = JSON.parse(text) as unknown[];
    } catch {
      throw new PublishError('발행 대상 JSON을 읽을 수 없습니다');
    }
  } else {
    values = text.split(/[\s,]+/).filter(Boolean).map((item) => {
      const [type, id, ...rest] = item.split('/');
      if (rest.length > 0) throw new PublishError(`발행 대상은 post/글-id 형식이어야 합니다: ${item.slice(0, 120)}`);
      return { type, id, action: defaultAction };
    });
  }
  if (values.length === 0) throw new PublishError('발행 대상이 없습니다. 예: post/20270105-example');
  if (values.length > MAX_TARGETS) throw new PublishError(`한 번에 ${MAX_TARGETS}개까지 발행할 수 있습니다`);
  const targets = values.map(toTarget);
  if (new Set(targets.map(targetKey)).size !== targets.length) throw new PublishError('같은 대상이 두 번 있습니다');
  return targets;
};

/** 콘텐츠 폴더 안에서 이 대상이 차지하는 자리. 글과 프로젝트는 폴더, 나머지는 파일이다. */
export const targetPath = ({ type, id }: Pick<Target, 'type' | 'id'>): string =>
  type === 'taxonomy' || type === 'settings' ? `${type}/${id}.yml` : `${FOLDERS[type]}/${id}`;

export const isAllowedPath = (path: string, targets: Pick<Target, 'type' | 'id'>[]): boolean =>
  path === 'manifest.json' ||
  targets.some((target) => {
    const base = targetPath(target);
    if (base.endsWith('.yml')) return path === base;
    const name = path.startsWith(`${base}/`) ? path.slice(base.length + 1) : '';
    return name === 'index.md' || IMAGE.test(name);
  });
