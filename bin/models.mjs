// Show or change which model each role uses. Called by ppg.
import fs from 'node:fs';
import path from 'node:path';
import { ROLES, ROLE_TIER, THINKING, TIERS, checkProfile, loadModels, loadSettings, modelsFile } from '../templates/pi/lib/policy.ts';

const text = p => p ? `${p.model}${p.thinking ? `:${p.thinking}` : ''}` : "unbound, uses Pi's current model";
function parse(value, label) {
  const cut = value.lastIndexOf(':'), thinking = value.slice(cut + 1);
  // Model ids may contain colons themselves; only a known thinking level is a suffix.
  return checkProfile(cut > 0 && THINKING.includes(thinking) ? { model: value.slice(0, cut), thinking } : { model: value }, label);
}
function set(cwd, args) {
  const changes = [];
  let project = false;
  while (args.length) {
    const flag = args.shift();
    if (flag === '--project') { project = true; continue; }
    const value = args.shift();
    if (!value) throw new Error(`missing value for ${flag}`);
    if (flag === '--strong' || flag === '--worker') changes.push(['tiers', flag.slice(2), parse(value, flag)]);
    else if (flag === '--role') {
      const [, role, model] = /^([^=]+)=(.+)$/.exec(value) || [];
      if (!ROLES.includes(role)) throw new Error(`--role needs NAME=MODEL; names: ${ROLES.join(', ')}`);
      changes.push(['roles', role, parse(model, role)]);
    } else if (flag === '--unset') {
      if (![...TIERS, ...ROLES].includes(value)) throw new Error(`--unset needs one of: ${[...TIERS, ...ROLES].join(', ')}`);
      changes.push([TIERS.includes(value) ? 'tiers' : 'roles', value, undefined]);
    } else throw new Error(`unknown flag: ${flag}`);
  }
  const file = project ? path.join(cwd, '.pi/powerpuff.json') : modelsFile();
  if (project && !fs.existsSync(file)) throw new Error('no .pi/powerpuff.json here; run ppg init light|full in this project first');
  if (project) loadSettings(cwd); // Refuse to edit a file we cannot read correctly.
  const config = project ? JSON.parse(fs.readFileSync(file, 'utf8')) : { version: 1, ...loadModels(file) };
  for (const [group, name, profile] of changes) {
    config[group] ??= {};
    if (profile) config[group][name] = profile; else delete config[group][name];
    if (!Object.keys(config[group]).length) delete config[group];
  }
  if (changes.length) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
  }
  console.log(`ppg: ${project ? 'this project' : 'this machine'} (${file})`);
  for (const tier of TIERS) console.log(`  ${tier}: ${config.tiers?.[tier] ? text(config.tiers[tier]) : 'not set'}  [${ROLES.filter(r => ROLE_TIER[r] === tier).join(', ')}]`);
  for (const [role, p] of Object.entries(config.roles || {})) console.log(`  ${role}: ${text(p)}`);
}
function show(root, level) {
  const settings = loadSettings(root);
  for (const role of level === 'light' ? ['lily'] : ROLES) console.log(`  ${role} (${ROLE_TIER[role]}): ${text(settings.roles[role])}`);
}
try {
  const [command, root, ...rest] = process.argv.slice(2);
  if (command === 'show') show(root, rest[0]); else set(root, rest);
} catch (error) { console.error(`ppg: ${error.message}`); process.exitCode = 1; }
