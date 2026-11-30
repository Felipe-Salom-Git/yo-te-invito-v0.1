#!/usr/bin/env node
// git-guard.mjs — publicación segura de UN SHA en origin/staging (Yo Te Invito).
//
// Uso (único permitido):  node .claude/scripts/git-guard.mjs push-staging <SHA de 40 hex> [--dry-run]
//
// No es un hook ni una puerta sobre `git push`: es el único actor que hace el push a staging.
// Si este fichero falta, falla o node no arranca, NO se publica nada (falla cerrado por construcción);
// el `git push` directo sigue sujeto a la regla ask/deny global.
//
// Comprobaciones (cualquier fallo => exit 1 y no se publica): rama activa == staging, HEAD == SHA, sin operación de Git
// en curso, entorno sin GIT_CONFIG_*/GIT_DIR, destino efectivo de origin (URL de push única e igual a la de fetch, sin
// transportes `helper::`), remote.origin.mirror desactivado, fast-forward sobre origin/staging y evidencia
// .validation/<SHA>.json completa y aceptable (docs/dev/EVIDENCIA_VALIDACION.md).
// Alcance del push: se pasa un único refspec explícito `<SHA>:refs/heads/staging` con --no-follow-tags y
// --recurse-submodules=no (anulan push.followTags / push.recurseSubmodules) y, antes del push real, una simulación
// `--dry-run --porcelain` debe listar EXACTAMENTE esa referencia (ningún tag ni otra rama). No modifica la configuración de Git.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SHA = /^[0-9a-f]{40}$/;
const die = (msg, code = 1) => { process.stderr.write(`git-guard: ${msg}\n`); process.exit(code); };
const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: gitEnv }).trim();
const gitOk = (args) => { try { git(args); return true; } catch { return false; } };
const lines = (s) => s.split(/\r?\n/).filter(Boolean);
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const str = (x) => typeof x === 'string' && x.trim().length > 0;

// Evidencia: devuelve la lista de problemas de una ejecución (vacía = aceptable). Formato: EVIDENCIA_VALIDACION.md §2.
function problemsOfRun(r) {
  const p = [];
  if (!isObj(r)) return ['ejecución mal formada'];
  if (!['local', 'vps-staging'].includes(r.env)) p.push('env ausente o distinto de local|vps-staging');
  if (!(str(r.date) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(r.date) && !Number.isNaN(Date.parse(r.date)))) p.push('date ausente o no ISO-8601 con zona horaria');
  if (!str(r.platform)) p.push('platform ausente');
  const id = r.identity;
  if (!isObj(id)) p.push('identity ausente');
  else {
    if (id.match !== true) p.push('identidad no coincidente');
    if (!str(id.status_before)) p.push('identity.status_before ausente');
    if (!str(id.diff_hash_before) || !str(id.diff_hash_after)) p.push('identity.diff_hash_before/after ausentes');
    else if (id.diff_hash_before !== id.diff_hash_after) p.push('diff_hash_before != diff_hash_after');
  }
  for (const k of ['commands', 'preexisting_errors', 'skipped', 'pending']) if (!Array.isArray(r[k])) p.push(`${k} ausente o no es una lista`);
  if (Array.isArray(r.commands)) {
    if (!r.commands.length) p.push('sin comandos registrados');
    for (const c of r.commands) {
      if (!isObj(c) || !str(c.cmd)) { p.push('comando sin cmd'); continue; }
      if (!['PASS', 'PREEXISTENTE'].includes(c.result)) p.push(`comando "${c.cmd}": resultado ${c.result ?? 'ausente'}`);
      if (/^(pnpm\s+(exec\s+)?)?nx\s+test\b|\bnx\s+run\s+[\w.-]+:test\b|\bnx\s+run-many\b.*\s-t\s+test\b|^pnpm\s+test$/.test(c.cmd.trim())) p.push(`"${c.cmd}" es un target no-op y no cuenta como prueba`);
      if (c.result === 'PREEXISTENTE' && !(Array.isArray(r.preexisting_errors) && r.preexisting_errors.some(str))) p.push('PREEXISTENTE sin preexisting_errors');
    }
  }
  if (Array.isArray(r.preexisting_errors) && !r.preexisting_errors.every(str)) p.push('preexisting_errors con elementos vacíos');
  if (Array.isArray(r.pending) && r.pending.length) p.push('hay validaciones pendientes');
  if (Array.isArray(r.skipped)) for (const s of r.skipped) {
    if (!isObj(s) || !str(s.what) || !str(s.why) || typeof s.required !== 'boolean') p.push('skipped mal formado (what, why, required)');
    else if (s.required) p.push(`omisión obligatoria: ${s.what}`);
  }
  return p;
}

function main() {
  const [cmd, sha, ...rest] = process.argv.slice(2);
  if (cmd !== 'push-staging' || !sha || !SHA.test(sha) || rest.length > 1 || (rest.length === 1 && rest[0] !== '--dry-run')) {
    die('uso: git-guard.mjs push-staging <SHA completo de 40 hex en minúsculas> [--dry-run]', 2);
  }
  const dry = rest[0] === '--dry-run';
  try {
    for (const v of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_NAMESPACE', 'GIT_PUSH_OPTION_COUNT']) {
      if (process.env[v]) die(`variable de entorno ${v} presente: puede alterar el alcance del push`);
    }
    process.chdir(git(['rev-parse', '--show-toplevel']));

    const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
    if (branch !== 'staging') die(`la rama activa es "${branch}", no "staging"`);
    if (git(['rev-parse', 'HEAD']) !== sha) die('HEAD no coincide con el SHA indicado (se publica exactamente lo validado)');
    if (!gitOk(['rev-parse', '--verify', `${sha}^{commit}`])) die('el SHA no es un commit existente');
    for (const f of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']) {
      if (fs.existsSync(git(['rev-parse', '--git-path', f]))) die(`hay una operación de Git en curso (${f})`);
    }

    // Destino efectivo de publicación (incluye pushurl y url.*.pushInsteadOf)
    if (!gitOk(['remote', 'get-url', 'origin'])) die('no existe el remoto origin');
    const fetchUrls = lines(git(['remote', 'get-url', '--all', 'origin']));
    const pushUrls = lines(git(['remote', 'get-url', '--push', '--all', 'origin']));
    if (pushUrls.length !== 1) die(`origin tiene ${pushUrls.length} URL de push (se exige exactamente una)`);
    if (fetchUrls.length !== 1) die(`origin tiene ${fetchUrls.length} URL de fetch (se exige exactamente una)`);
    if (pushUrls[0] !== fetchUrls[0]) die('la URL efectiva de push de origin difiere de su URL de fetch (pushurl o pushInsteadOf)');
    if (/^[a-z0-9+.-]+::/i.test(pushUrls[0])) die('transporte remote-helper (helper::) no permitido');
    let mirror = ''; try { mirror = git(['config', '--type=bool', '--get', 'remote.origin.mirror']); } catch { /* sin definir */ }
    if (mirror === 'true') die('remote.origin.mirror está activo: el push podría publicar todas las referencias');

    git(['fetch', 'origin', 'staging']);
    if (!gitOk(['merge-base', '--is-ancestor', 'origin/staging', sha])) die('origin/staging no es ancestro del SHA: no sería fast-forward (divergencia o staging detrás)');

    // Evidencia persistente
    const evPath = path.join('.validation', `${sha}.json`);
    if (!fs.existsSync(evPath)) die(`falta la evidencia ${evPath}`);
    let ev; try { ev = JSON.parse(fs.readFileSync(evPath, 'utf8')); } catch { die('la evidencia no es JSON válido'); }
    if (!isObj(ev) || !SHA.test(ev.sha ?? '') || !SHA.test(ev.tree ?? '') || !Array.isArray(ev.runs)) die('evidencia mal formada (sha, tree y runs son obligatorios)');
    if (ev.sha !== sha) die('la evidencia pertenece a otro SHA');
    if (ev.tree !== git(['rev-parse', `${sha}^{tree}`])) die('el tree de la evidencia no coincide con el del commit');
    const all = ev.runs.map(problemsOfRun);
    if (!all.some((p) => p.length === 0)) die(`evidencia rechazada: ${[...new Set(all.flat())].join('; ') || 'sin ejecuciones'}`);

    // Alcance del push: un único refspec explícito + simulación verificada
    const base = ['push', '--no-follow-tags', '--recurse-submodules=no'];
    const refspec = `${sha}:refs/heads/staging`;
    const preview = git([...base, '--dry-run', '--porcelain', 'origin', refspec]);
    const updates = lines(preview).filter((l) => l.includes('\t')).map((l) => l.split('\t'));
    if (updates.length !== 1 || updates[0][1]?.split(':')[1] !== 'refs/heads/staging' || updates[0][0].trim() === '!') {
      die(`la simulación del push no se limita a refs/heads/staging (${updates.map((u) => u[1]).join(', ') || 'sin referencias'}); no se publica`);
    }
    if (dry) { process.stdout.write(`git-guard: OK (dry-run) — ${sha} → origin/staging (${pushUrls[0].replace(/\/\/[^@/]*@/, '//')})\n`); return; }
    const out = execFileSync('git', [...base, 'origin', refspec], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: gitEnv });
    process.stdout.write(`git-guard: OK — ${sha} → origin/staging (${pushUrls[0].replace(/\/\/[^@/]*@/, '//')})\n${out}`);
  } catch (e) {
    die(`error: ${(e.stderr || e.message || '').toString().trim().split('\n').slice(-3).join(' | ')}`);
  }
}

main();
