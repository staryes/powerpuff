import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { reviewTree } from '../templates/pi/lib/worktree.ts';
import * as policy from '../templates/pi/lib/policy.ts';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(ROOT, 'templates/pi/extensions/powerpuff.ts'), 'utf8');
const js = stripTypeScriptTypes(source.replace(/^import[\s\S]*?;\n/gm, '').replace('export default function', 'function')) + '\nglobalThis.extension = powerpuffExtension;';
const scope = `## Lane\nfull\n## Goal\nFix\n## I/O Contract\nin -> out\n## Verification Items\n- [ ] node tests/check.js passes\n## Allowed Paths\n\`\`\`text\nsrc/**\n\`\`\`\n## Reviewer Test Paths\n\`\`\`text\ntests/**\n\`\`\`\n## Allowed Commands\n\`\`\`text\nnode tests/check.js\n\`\`\`\n## Reviewer Commands\n\`\`\`text\nnode tests/check.js\n\`\`\`\n`;
const receipt = status => ({ status, summary: 'fixture result', evidence: ['fixture test passed'], findings: [], next: 'continue' });
function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ppg-runtime-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.pi'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'templates/pi/powerpuff.json'), path.join(root, '.pi/powerpuff.json'));
  return root;
}
function assemble(root, batch, tasks = [{ id: 'one', goal: 'fix', lane: 'full', dependsOn: [] }]) {
  const dir = path.join(root, policy.batchDir(batch));
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, 'brief.md'))) fs.writeFileSync(path.join(dir, 'brief.md'), 'direction');
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ version: 1, goal: 'fix', tasks }));
  for (const task of tasks) { const p = path.join(root, policy.scopePath(batch, task.id)); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, scope); }
}
async function harness(root, options = {}) {
  const events = new Map(), tools = new Map(), commands = new Map(), entries = [...(options.entries || [])], notes = [], launches = [], sent = [];
  let activeTools = ['read', 'write', 'bash', 'mcp'];
  const api = {
    on: (name, fn) => events.set(name, fn), registerTool: tool => tools.set(tool.name, tool), registerCommand: (name, command) => commands.set(name, command),
    getActiveTools: () => activeTools, setActiveTools: tools => { activeTools = tools; },
    setModel: async () => true, setThinkingLevel: () => {}, sendUserMessage: text => sent.push(text),
    registerFlag: () => {}, getFlag: name => options.flags?.[name],
    appendEntry: (customType, data) => entries.push({ type: 'custom', customType, data }),
  };
  const ctx = { cwd: root, hasUI: true, isIdle: () => true, sessionManager: { getBranch: () => entries },
    ui: { notify: text => notes.push(text), confirm: async () => options.confirm !== false },
    modelRegistry: { find: () => options.missingModel ? undefined : {}, hasConfiguredAuth: () => !options.missingAuth },
  };
  const context = vm.createContext({ ...policy, reviewTree, fs, path, randomUUID, console: { error: text => notes.push(text) },
    Type: new Proxy({}, { get: () => () => ({}) }),
    process: { env: options.child ? { PPG_CHILD: '1', PPG_CONTEXT: JSON.stringify(options.child) } : {}, cwd: () => root, pid: process.pid },
    AbortController,
    runChild: async (...args) => {
      launches.push(args[0]);
      if (options.runner) return options.runner(...args);
      const id = args[0];
      if (id.role === 'misato' && id.phase === 'plan') assemble(root, id.batch);
      if (id.role === 'motoko') return { decision: { verdict: options.verdict || 'approve', rationale: 'checked', digest: id.snapshot.digest }, cost: 0.01 };
      return { receipt: receipt(id.phase === 'plan' ? 'ready' : id.role === 'buttercup' ? 'approved' : 'completed'), cost: 0.01 };
    },
  });
  vm.runInContext(js, context); context.extension(api);
  await events.get('session_start')?.({}, ctx);
  return {
    events, tools, commands, entries, notes, launches, sent, ctx,
    input: (text, source = 'interactive') => events.get('input')({ text, source }, ctx),
    command: (name, text = '') => commands.get(name).handler(text, ctx),
    tool: (name, params = {}, signal) => tools.get(name).execute('test-call', params, signal, undefined, ctx),
    guard: (toolName, input = {}) => events.get('tool_call')({ toolName, input }),
    stop: () => events.get('session_shutdown')?.({}, ctx),
  };
}
test('commander execution requires review, rejects mutations and consumes approval', async t => {
  const root = setup(t), h = await harness(root); t.after(h.stop);
  await h.command('ppg-run', 'fixture');
  await assert.rejects(h.tool('powerpuff_dispatch', { role: 'misato', phase: 'execute', task: 'run' }), /review/);
  await h.tool('powerpuff_dispatch', { role: 'misato', phase: 'plan', task: 'plan' });
  const batch = h.launches[0].batch;
  const inspect = await h.tool('powerpuff_inspect_plan');
  fs.appendFileSync(path.join(root, policy.scopePath(batch, 'one')), '\nchanged');
  await assert.rejects(h.tool('powerpuff_decide', { verdict: 'approve', digest: inspect.details.digest, rationale: 'reviewed' }), /changed/);
  const next = await h.tool('powerpuff_inspect_plan');
  await h.tool('powerpuff_decide', { verdict: 'approve', digest: next.details.digest, rationale: 'reviewed again' });
  await h.tool('powerpuff_dispatch', { role: 'misato', phase: 'execute', task: 'run' });
  await assert.rejects(h.tool('powerpuff_dispatch', { role: 'misato', phase: 'execute', task: 'replay' }), /review/);
  assert.deepEqual(h.launches.map(l => `${l.role}/${l.phase}`), ['misato/plan', 'motoko/review', 'motoko/review', 'misato/execute']);
  assert.ok(h.guard('write', { path: 'src/a.js' }).block);
});
test('commander inspect runs an isolated goldfish; its verdict is advisory, its absence fails closed', async t => {
  const root = setup(t), h = await harness(root, { verdict: 'revise' }); t.after(h.stop);
  await h.command('ppg-run', 'fixture');
  await h.tool('powerpuff_dispatch', { role: 'misato', phase: 'plan', task: 'plan' });
  const batch = h.launches[0].batch;
  const inspect = await h.tool('powerpuff_inspect_plan');
  const fish = h.launches.at(-1);
  assert.deepEqual([fish.role, fish.phase, fish.depth, fish.snapshot.digest], ['motoko', 'review', 1, inspect.details.digest]);
  assert.equal(inspect.details.goldfish.verdict, 'revise');
  // A goldfish revise never grants execution by itself, and never removes the commander's decision.
  await assert.rejects(h.tool('powerpuff_dispatch', { role: 'misato', phase: 'execute', task: 'run' }), /review/);
  await h.tool('powerpuff_decide', { verdict: 'approve', digest: inspect.details.digest, rationale: 'each finding answered from the brief' });
  const record = JSON.parse(fs.readFileSync(path.join(root, policy.batchDir(batch), 'review.json'), 'utf8'));
  assert.deepEqual([record.verdict, record.goldfish.verdict], ['approve', 'revise']);
  await h.command('ppg-stop');
  const broken = await harness(root, { runner: async id => { if (id.role === 'motoko') throw new Error('reviewer unavailable'); assemble(root, id.batch); return { receipt: receipt('ready'), cost: 0 }; } }); t.after(broken.stop);
  await broken.command('ppg-run', 'fixture');
  await broken.tool('powerpuff_dispatch', { role: 'misato', phase: 'plan', task: 'plan' });
  await assert.rejects(broken.tool('powerpuff_inspect_plan'), /reviewer unavailable/);
  await assert.rejects(broken.tool('powerpuff_decide', { verdict: 'approve', digest: inspect.details.digest, rationale: 'skip the goldfish' }), /Inspect/);
});
test('direct Misato cannot self-review; isolated Motoko grants execution', async t => {
  const root = setup(t), h = await harness(root); t.after(h.stop);
  await h.command('ppg-misato', 'fixture');
  const batch = h.entries.at(-1).data.batch; assemble(root, batch);
  await assert.rejects(h.tool('powerpuff_decide', { verdict: 'approve' }), /Motoko/);
  await assert.rejects(h.tool('powerpuff_dispatch', { role: 'bubbles', phase: 'execute', taskId: 'one', task: 'run' }), /Forbidden/);
  await h.tool('powerpuff_submit_plan');
  assert.equal(h.launches[0].role, 'motoko');
  await h.tool('powerpuff_dispatch', { role: 'bubbles', phase: 'execute', taskId: 'one', task: 'run' });
  await h.tool('powerpuff_dispatch', { role: 'buttercup', phase: 'execute', taskId: 'one', task: 'review' });
  await assert.rejects(h.tool('powerpuff_dispatch', { role: 'bubbles', phase: 'execute', taskId: 'one', task: 'replay' }), /already approved/);
});
test('headless Misato entry takes the prompt as the task, mirrors status and fails closed', async t => {
  const flags = { 'ppg-misato': true, 'ppg-status': '.agent/status' };
  const root = setup(t), h = await harness(root, { flags }); t.after(h.stop);
  const status = () => fs.readFileSync(path.join(root, '.agent/status'), 'utf8').split('\n');
  const kickoff = await h.input('do the fixture task');
  assert.equal(kickoff.action, 'transform');
  assert.match(kickoff.text, /Task: do the fixture task[\s\S]*headless/);
  assert.equal(h.sent.length, 0, 'print mode exits before a queued kick-off would run');
  assert.equal(await h.input('follow-up'), undefined, 'only the first prompt is an entry');
  const batch = h.entries.at(-1).data.batch; assemble(root, batch);
  assert.match(fs.readFileSync(path.join(root, policy.batchDir(batch), 'brief.md'), 'utf8'), /do the fixture task[\s\S]*Headless run/);
  assert.deepEqual(status().slice(0, 2), ['working', 'misato planning']);
  assert.ok(h.guard('write', { path: 'src/a.js' }).block, 'the role guard is active before the first turn');
  assert.equal(h.guard('powerpuff_finish'), undefined, 'a headless root reports through a receipt');
  await assert.rejects(h.tool('powerpuff_finish', receipt('ready')), /powerpuff_submit_plan/);
  await h.tool('powerpuff_submit_plan');
  await h.tool('powerpuff_dispatch', { role: 'bubbles', phase: 'execute', taskId: 'one', task: 'run' });
  assert.deepEqual(status().slice(0, 2), ['working', 'bubbles execute one (0/1 tasks approved)']);
  await h.tool('powerpuff_dispatch', { role: 'buttercup', phase: 'execute', taskId: 'one', task: 'review' });
  await h.tool('powerpuff_finish', { ...receipt('completed'), summary: 'all\ntasks approved' });
  assert.deepEqual(status().slice(0, 2), ['done', 'all tasks approved Next: continue']);
  await h.stop();
  const stuck = await harness(root, { flags }); t.after(stuck.stop);
  await stuck.input('needs a decision');
  await stuck.tool('powerpuff_finish', { ...receipt('blocked'), evidence: [], findings: [{ type: 'requirement', description: 'which API?' }], next: 'user decides' });
  assert.equal(status()[0], 'blocked');
  await stuck.stop();
  // Without the flag a prompt is just a prompt; with it, a failed entry must not fall through to an unguarded turn.
  const plain = await harness(root); t.after(plain.stop);
  assert.equal(await plain.input('hello'), undefined);
  assert.equal(plain.guard('write', { path: 'src/a.js' }), undefined);
  await plain.command('ppg-misato', 'fixture');
  assert.match(plain.guard('powerpuff_finish').reason, /not available/, 'interactive direct entry is unchanged');
  await plain.stop();
  const broken = await harness(root, { flags, missingModel: true }); t.after(broken.stop);
  assert.equal((await broken.input('do the fixture task')).action, 'handled');
  assert.match(broken.guard('bash', { command: 'ls' }).reason, /Headless Powerpuff entry failed/);
  assert.equal(status()[0], 'blocked');
  assert.equal(broken.launches.length, 0);
});
test('review rejection and unavailable models never silently grant or fallback', async t => {
  const root = setup(t), h = await harness(root, { verdict: 'revise' }); t.after(h.stop);
  await h.command('ppg-misato', 'fixture'); assemble(root, h.entries.at(-1).data.batch);
  await h.tool('powerpuff_submit_plan');
  await assert.rejects(h.tool('powerpuff_dispatch', { role: 'bubbles', phase: 'execute', taskId: 'one', task: 'run' }), /Forbidden/);
  await h.command('ppg-stop');
  const unavailable = await harness(root, { missingModel: true }); t.after(unavailable.stop);
  await unavailable.command('ppg-run', 'fixture');
  assert.ok(unavailable.notes.some(n => n.includes('model not found')));
  assert.equal(unavailable.launches.length, 0);
});
test('Misato enforces dependency order, review cycles and batch completion', async t => {
  const root = setup(t); assemble(root, 'batch', [
    { id: 'one', goal: 'one', lane: 'full', dependsOn: [] },
    { id: 'two', goal: 'two', lane: 'full', dependsOn: ['one'] },
  ]);
  const h = await harness(root, { child: { root, role: 'misato', phase: 'execute', depth: 1, batch: 'batch', snapshot: policy.snapshotPlan(root, 'batch') } });
  assert.equal(h.commands.size, 0);
  await assert.rejects(h.tool('powerpuff_finish', receipt('completed')), /All tasks/);
  await assert.rejects(h.tool('powerpuff_dispatch', { role: 'bubbles', phase: 'execute', taskId: 'two', task: 'run' }), /Dependencies/);
  await assert.rejects(h.tool('powerpuff_dispatch', { role: 'buttercup', phase: 'execute', taskId: 'one', task: 'review' }), /Bubbles/);
  for (const taskId of ['one', 'two']) {
    await h.tool('powerpuff_dispatch', { role: 'bubbles', phase: 'execute', taskId, task: 'run' });
    await h.tool('powerpuff_dispatch', { role: 'buttercup', phase: 'execute', taskId, task: 'review' });
  }
  const result = await h.tool('powerpuff_finish', receipt('completed'));
  assert.equal(result.terminate, true);
  assert.ok(h.guard('write', { path: 'src/a.js' }).block);
});
test('Lily planning, rejected approval, approved execution and frozen task', async t => {
  const root = setup(t), h = await harness(root); t.after(h.stop);
  await h.command('ppg-lily', 'small fix');
  const task = '## Goal\nfix\n## Acceptance Criteria\n- [ ] fixture passes\n## Check Plan\nnode tests/check.js exits 0\n## Allowed Files / Areas\n```text\nsrc/**\n```\n## Allowed Commands\n```text\nnode tests/check.js\n```';
  fs.writeFileSync(path.join(root, 'kotodute/lily/task.md'), task);
  assert.ok(h.guard('write', { path: 'src/a.js' }).block);
  h.ctx.ui.confirm = async () => false;
  await h.command('lily-execute');
  assert.ok(h.guard('write', { path: 'src/a.js' }).block);
  h.ctx.ui.confirm = async () => true;
  await h.tool('powerpuff_finish', receipt('ready'));
  await h.command('lily-execute');
  assert.equal(h.guard('write', { path: 'src/a.js' }), undefined);
  assert.ok(h.guard('write', { path: 'kotodute/lily/task.md' }).block);
  await assert.rejects(h.tool('powerpuff_dispatch', { role: 'misato', phase: 'plan', task: 'escape' }), /Forbidden/);
  fs.appendFileSync(path.join(root, 'kotodute/lily/task.md'), '\nexpanded');
  assert.match(h.guard('write', { path: 'src/a.js' }).reason, /changed/);
});
test('single owner lock and reload restore only planning, not grants', async t => {
  const root = setup(t), h = await harness(root); t.after(h.stop);
  await h.command('ppg-run', 'fixture');
  const other = await harness(root); await other.command('ppg-lily', 'competing');
  assert.ok(other.notes.some(n => n.includes('EEXIST')));
  h.stop();
  const restored = await harness(root, { entries: h.entries }); t.after(restored.stop);
  await assert.rejects(restored.tool('powerpuff_dispatch', { role: 'misato', phase: 'execute', task: 'run' }), /review/);
  assert.ok(restored.notes.some(n => n.includes('approvals expired')));
});
test('invalid child identity fails closed; leaves have no entry/dispatch authority', async t => {
  const root = setup(t);
  const bad = await harness(root, { child: { role: 'fake' } });
  assert.ok(bad.guard('read', { path: 'file' }).block);
  const leaf = await harness(root, { child: { root, role: 'blossom', phase: 'plan', depth: 2, batch: 'batch', taskId: 'one' } });
  assert.equal(leaf.commands.size, 0);
  await assert.rejects(leaf.tool('powerpuff_dispatch', { role: 'misato', phase: 'plan', task: 'escape' }), /Forbidden/);
});

const dailyScope = '## Goal\nFix fixture\n## Acceptance Criteria\nFixture check passes\n## Check Plan\nRun node tests/check.js\n## Allowed Files / Areas\n```text\nsrc/a.js\n```\n## Allowed Commands\n```text\nnode tests/check.js\nnode tools/format.js\n```\n## Reviewer Commands\n```text\nnode tests/check.js\n```\n';
function dailyRepo(t) {
  const root = setup(t);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, '.gitignore'), '/kotodute/\n');
  fs.writeFileSync(path.join(root, 'src/a.js'), 'old\n');
  const git = (...args) => execFileSync('git', ['-C', root, ...args]);
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture');
  return root;
}
async function beginDaily(root, h) {
  await h.command('ppg-daily', 'fix the fixture');
  const batch = h.entries.at(-1).data.batch;
  const task = path.join(root, policy.batchDir(batch), 'task.md');
  assert.ok(h.guard('write', { path: 'src/a.js' }).block);
  assert.equal(h.guard('write', { path: policy.batchDir(batch) + '/task.md' }), undefined);
  fs.writeFileSync(task, dailyScope);
  await h.tool('powerpuff_finish', receipt('ready'));
  await h.command('ppg-daily-execute');
  return { batch, task };
}
test('Daily freezes scope and binds independent approval to the tested diff', async t => {
  const root = dailyRepo(t), h = await harness(root); t.after(h.stop);
  const { batch } = await beginDaily(root, h);
  assert.equal(h.guard('write', { path: 'src/a.js' }), undefined);
  assert.ok(h.guard('write', { path: 'src/other.js' }).block);
  fs.writeFileSync(path.join(root, 'src/a.js'), 'fixed\n');
  const result = await h.tool('powerpuff_finish', receipt('completed'));
  assert.match(result.content[0].text, /Ready for human review/);
  assert.equal(h.launches.length, 1);
  const reviewer = h.launches[0];
  assert.equal(reviewer.role, 'buttercup');
  const saved = JSON.parse(fs.readFileSync(path.join(root, policy.batchDir(batch), 'daily-review.json')));
  assert.equal(saved.digest, reviewTree(root, policy.batchDir(batch)).digest);
  assert.equal(saved.receipt.status, 'approved');
  const child = await harness(root, { child: reviewer }); t.after(child.stop);
  assert.ok(child.guard('write', { path: 'src/a.js' }).block);
  assert.ok(child.guard('bash', { command: 'node tools/format.js' }).block);
  await assert.rejects(child.tool('powerpuff_finish', receipt('approved')), /successfully run every/);
  child.events.get('tool_result')({ toolName: 'bash', input: { command: 'node tests/check.js' }, isError: true });
  await assert.rejects(child.tool('powerpuff_finish', receipt('approved')), /successfully run every/);
  child.events.get('tool_result')({ toolName: 'bash', input: { command: 'node tests/check.js' }, isError: false });
  assert.match((await child.tool('powerpuff_finish', receipt('approved'))).details.receipt.evidence.at(-1), /Verified command/);
});
test('Daily blocks missing requirements and changes during review', async t => {
  const root = dailyRepo(t);
  const blocked = await harness(root); t.after(blocked.stop);
  await blocked.command('ppg-daily', 'missing decision');
  await blocked.tool('powerpuff_finish', { ...receipt('blocked'), findings: [{ type: 'requirement', description: 'missing target' }] });
  await blocked.command('ppg-daily-execute');
  assert.ok(blocked.guard('write', { path: 'src/a.js' }).block);
  assert.equal(blocked.launches.length, 0);
  await blocked.command('ppg-stop');
  const raced = await harness(root, { runner: async () => {
    fs.writeFileSync(path.join(root, 'src/a.js'), 'second edit\n');
    return { receipt: receipt('approved'), cost: 0 };
  } });
  t.after(raced.stop);
  const { batch } = await beginDaily(root, raced);
  fs.writeFileSync(path.join(root, 'src/a.js'), 'fixed\n');
  const result = await raced.tool('powerpuff_finish', receipt('completed'));
  assert.match(result.content[0].text, /diff changed during independent review/);
  assert.equal(fs.existsSync(path.join(root, policy.batchDir(batch), 'daily-review.json')), false);
});
test('Daily requires explicit approval and cannot restore its grant', async t => {
  const root = dailyRepo(t), h = await harness(root, { confirm: false }); t.after(h.stop);
  await beginDaily(root, h);
  assert.ok(h.guard('write', { path: 'src/a.js' }).block);
  await h.stop();
  const restored = await harness(root, { entries: h.entries }); t.after(restored.stop);
  assert.match(restored.guard('write', { path: 'src/a.js' }).reason, /authorization expired/);
});
