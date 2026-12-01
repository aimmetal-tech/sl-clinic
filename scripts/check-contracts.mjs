import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const files = ['contracts/openapi.json', 'web/src/shared/api/schema.gen.ts'];
const before = files.map((path) => readFileSync(path, 'utf8'));
const result = spawnSync('pnpm run contracts:generate', {
  stdio: 'inherit',
  shell: true,
});
if (result.status !== 0) process.exit(result.status ?? 1);
if (files.some((path, index) => readFileSync(path, 'utf8') !== before[index])) {
  console.error('契约发生漂移，已重新生成。请检查并提交契约与调用方更新。');
  process.exit(1);
}
console.log('REST / WS 契约及前端类型一致。');
