import { spawnSync } from 'node:child_process';
const steps = [
  'format:check',
  'lint',
  'typecheck',
  'test:web',
  'build',
  'check:backend',
  'test:backend',
  'contracts:check',
];
for (const step of steps) {
  const result = spawnSync(`pnpm run ${step}`, {
    stdio: 'inherit',
    shell: true,
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
