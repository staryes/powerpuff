import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as p from '../templates/pi/lib/policy.ts';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function scope(allowed = 'src/**', lane = 'full') {
  return `## Lane\n${lane}\n## Goal\nFixture\n## I/O Contract\ninput -> expected output, errors are rejected\n## Verification Items\n- [ ] node tests/check.js returns 0\n## Allowed Paths\n\`\`\`text\n${allowed}\n\`\`\`\n## Denied Paths\n\`\`\`text\nsrc/secret/**\n\`\`\`\n## Reviewer Test Paths\n\`\`\`text\ntests/**\n\`\`\`\n## Allowed Commands\n\`\`\`text\ngit status\nnode tests/check.js\n\`\`\`\n## Reviewer Commands\n\`\`\`text\nnode tests/check.js\n\`\`\`\n`;
}
export function fixture(t, tasks = [{ id: 'one', goal: 'One', lane: 'full', dependsOn: [] }]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ppg-policy-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const dir of ['.pi', 'src', 'tests', 'kotodute/plans/batch/tasks', 'kotodute/lily']) fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'templates/pi/powerpuff.json'), path.join(root, '.pi/powerpuff.json'));
  fs.writeFileSync(path.join(root, 'kotodute/plans/batch/brief.md'), 'User direction');
  fs.writeFileSync(path.join(root, 'kotodute/plans/batch/plan.json'), JSON.stringify({ version: 1, goal: 'Fixture', tasks }));
  for (const task of tasks) {
    const file = path.join(root, p.scopePath('batch', task.id));
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, scope('src/**', task.lane));
  }
  return root;
}

test('models are explicit GPT/Mistral v2 profiles; no silent config fallback', t => {
  const root = fixture(t); const settings = p.loadSettings(root);
  assert.equal(settings.roles.motoko.model, 'openai-codex/gpt-6-astra');
  for (const role of ['misato', 'blossom', 'bubbles', 'buttercup', 'lily']) assert.equal(settings.roles[role].model, 'mistral/mistral-medium-3.5');
  delete settings.roles.lily;
  fs.writeFileSync(path.join(root, '.pi/powerpuff.json'), JSON.stringify(settings));
  assert.throws(() => p.loadSettings(root), /lily/);
});
test('only the fixed dispatch tree and phase are authorized', t => {
  const root = fixture(t);
  const id = { root, role: 'motoko', phase: 'plan', depth: 0, batch: 'batch' };
  assert.equal(p.canDispatch(id, 'misato', 'plan'), true);
  assert.equal(p.canDispatch(id, 'misato', 'execute'), true);
  assert.equal(p.canDispatch(id, 'bubbles', 'execute'), false);
  assert.equal(p.canDispatch({ ...id, role: 'misato', depth: 1 }, 'blossom', 'plan'), true);
  assert.equal(p.canDispatch({ ...id, role: 'misato', depth: 1 }, 'bubbles', 'execute'), false);
  assert.equal(p.canDispatch({ ...id, role: 'misato', phase: 'execute', depth: 1 }, 'bubbles', 'execute'), true);
  for (const role of ['lily', 'blossom', 'bubbles', 'buttercup']) for (const target of p.ROLES) assert.equal(p.canDispatch({ ...id, role }, target, 'plan'), false);
  assert.equal(p.canDispatch({ ...id, role: 'misato', depth: 2 }, 'blossom', 'plan'), false);
});
test('snapshots bind brief, plan and scopes; paths/dependencies fail closed', t => {
  const root = fixture(t); const snap = p.snapshotPlan(root, 'batch');
  p.assertSnapshot(root, snap);
  fs.appendFileSync(path.join(root, 'kotodute/plans/batch/brief.md'), ' changed');
  assert.throws(() => p.assertSnapshot(root, snap), /changed/);
  assert.throws(() => p.safeId('../escape'));
  assert.throws(() => p.validatePlan({ version: 1, goal: 'x', tasks: [{ id: 'one', goal: 'x', lane: 'full', dependsOn: ['two'] }] }), /Dependency/);
  assert.throws(() => p.parseContract(scope('**')), /bounded/);
  assert.throws(() => p.parseContract(scope().replace('input -> expected output, errors are rejected', '')), /I\/O/);
});
test('write permissions are role-specific, canonical and protected', t => {
  const root = fixture(t); const snapshot = p.snapshotPlan(root, 'batch');
  const id = { root, role: 'bubbles', phase: 'execute', depth: 2, batch: 'batch', taskId: 'one', snapshot };
  assert.equal(p.guard(id, 'write', { path: 'src/file.js' }), undefined);
  assert.match(p.guard(id, 'write', { path: 'tests/check.js' }), /cannot write/);
  assert.match(p.guard(id, 'write', { path: 'src/secret/hidden' }), /cannot write/);
  for (const file of ['.pi/powerpuff.json', '.env.production', 'openspec/specs/a.md', 'kotodute/human-todo.md', 'package.json']) assert.ok(p.guard(id, 'write', { path: file }));
  assert.equal(p.guard({ ...id, role: 'buttercup' }, 'write', { path: 'tests/check.js' }), undefined);
  assert.match(p.guard({ ...id, role: 'buttercup' }, 'write', { path: 'src/file.js' }), /cannot write/);
  assert.throws(() => p.guard(id, 'write', { path: '../outside' }), /inside/);
  fs.symlinkSync('../.pi/powerpuff.json', path.join(root, 'src/config.json'));
  assert.throws(() => p.guard(id, 'write', { path: 'src/config.json' }), /Symlink/);
  fs.symlinkSync('../.pi', path.join(root, 'src/settings'));
  assert.throws(() => p.guard(id, 'write', { path: 'src/settings/new.json' }), /Symlink/);
  fs.symlinkSync('/nonexistent-ppg-path', path.join(root, 'src/dangling'));
  assert.throws(() => p.guard(id, 'write', { path: 'src/dangling/file' }), /Symlink/);
});
test('reads, search and custom tools do not bypass secrets/authority', t => {
  const root = fixture(t); const id = { root, role: 'motoko', phase: 'plan', depth: 0, batch: 'batch' };
  for (const tool of ['read', 'grep', 'find', 'ls']) assert.match(p.guard(id, tool, { path: '.env.production' }), /Secret/);
  assert.match(p.guard(id, 'grep', { path: '.', pattern: '.' }), /explicit/);
  fs.writeFileSync(path.join(root, 'src/index.js'), 'safe');
  assert.equal(p.guard(id, 'grep', { path: 'src/index.js', pattern: 'safe' }), undefined);
  assert.ok(p.guard(id, 'mcp', {}));
  assert.ok(p.guard(id, 'bash', { command: 'git status' }));
});
test('single exact commands do not skip global deny or scope checks', t => {
  const root = fixture(t); const id = { root, role: 'bubbles', phase: 'execute', depth: 2, batch: 'batch', taskId: 'one', snapshot: p.snapshotPlan(root, 'batch') };
  assert.equal(p.guard(id, 'bash', { command: 'git status' }), undefined);
  for (const command of ['git status\ngit push', 'git -C . push', 'git diff --no-index /dev/null .env', 'npm install', 'rm -fr src', 'node tests/check.js; echo x', 'node $(echo tests/check.js)', 'pytest', 'git status ']) assert.ok(p.guard(id, 'bash', { command }), command);
});
test('Lily needs immutable external approval and cannot dispatch/self-expand', t => {
  const root = fixture(t); const id = { root, role: 'lily', phase: 'plan', depth: 0 };
  const text = '## Goal\nSmall fix\n## Acceptance Criteria\n- [ ] fixture passes\n## Check Plan\nnode tests/check.js returns 0\n## Allowed Files / Areas\n```text\nsrc/**\n```\n## Allowed Commands\n```text\nnode tests/check.js\n```';
  fs.writeFileSync(path.join(root, 'kotodute/lily/task.md'), text);
  assert.ok(p.guard(id, 'write', { path: 'src/a.js' }));
  assert.equal(p.guard(id, 'write', { path: 'kotodute/lily/task.md' }), undefined);
  const execution = { ...id, phase: 'execute', lily: { hash: p.hash(text), contract: p.parseContract(text, true) } };
  assert.equal(p.guard(execution, 'write', { path: 'src/a.js' }), undefined);
  assert.ok(p.guard(execution, 'write', { path: 'kotodute/lily/task.md' }));
  fs.appendFileSync(path.join(root, 'kotodute/lily/task.md'), '\nexpanded');
  assert.match(p.guard(execution, 'write', { path: 'src/a.js' }), /changed/);
});
