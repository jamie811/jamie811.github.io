import { validateContent, type ContentMode, type Problem } from './validate.ts';

const [mode, root] = process.argv.slice(2);
if ((mode !== 'source' && mode !== 'public') || !root) {
  console.error('사용법: node packages/publisher/src/cli.ts <source|public> <콘텐츠 폴더>');
  process.exit(2);
}

const { errors, warnings, counts } = await validateContent(root, mode satisfies ContentMode);
const print = (label: string, problems: Problem[]) => {
  for (const { file, message } of problems) console.log(`[${label}] ${file}: ${message}`);
};
print('오류', errors);
print('경고', warnings);
console.log(
  `글 ${counts.posts}, 프로젝트 ${counts.projects}, 페이지 ${counts.pages} | 오류 ${errors.length}, 경고 ${warnings.length}`,
);
process.exitCode = errors.length > 0 ? 1 : 0;
