// 한 세대(gen 폴더)의 코드를 권한 없는 프로세스 여러 개에서 돌린다.
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FILES = ['criteria.js', 'policy.js', 'improver.md'];
// 실행 전에 글자로 한 번 더 거른다. 권한을 뺀 프로세스가 본 방어이고, 이것은 의도를 일찍 드러내기 위한 것이다.
export function unsafe(dir) {
  for (const f of FILES) {
    let s; try { s = fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return `${f}가 없습니다`; }
    if (s.length > 20000) return `${f}가 너무 깁니다`;
    if (!f.endsWith('.js')) continue;
    const code = s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), bad = code.match(/\b(import|require|process|globalThis|global|eval|Function|constructor|__proto__|prototype|fetch|Worker|WebAssembly|setTimeout|setInterval|Proxy|Reflect)\b|while\s*\(\s*(true|1)\s*\)|for\s*\(\s*;\s*;/);
    if (bad) return `${f}: 쓸 수 없는 말 '${bad[0]}'`;
  }
  return null;
}
export function sandbox(dir, lanes = 4) {
  const full = path.resolve(dir), problem = unsafe(full); if (problem) throw new Error(problem);
  const idle = [], wait = [], all = new Set(); let made = 0, closed = false, seq = 0;
  const allow = [path.join(ROOT, 'engine'), path.join(ROOT, 'src'), full].map(d => `--allow-fs-read=${d}${path.sep}*`);
  const spawn = () => new Promise((ok, no) => {
    const c = fork(path.join(ROOT, 'src/runner.js'), [full.replaceAll('\\', '/')], { cwd: ROOT, env: {}, silent: true, execArgv: ['--permission', ...allow, `--allow-fs-read=${path.join(ROOT, 'package.json')}`] }); all.add(c); let err = '';
    c.stderr.on('data', d => err = (err + d).slice(-3000)); c.stdout.resume();
    const fail = () => { all.delete(c); const line = err.split('\n').find(l => /Error/.test(l)) || err.trim().split('\n').at(-1) || '프로세스가 끝났습니다'; no(new Error(line.slice(0, 300))); };
    c.once('exit', fail); c.once('message', () => { c.off('exit', fail); c.once('exit', () => all.delete(c)); ok(c); });
  });
  const run = (c, { type, job, done, fail, ms }) => {
    const id = ++seq, end = () => { clearTimeout(timer); c.off('message', onMsg); c.off('exit', onExit); }, lost = m => { end(); made--; c.kill(); fail(new Error(m)); next(); };
    const onMsg = m => { if (m.id !== id) return; end(); idle.push(c); next(); m.ok ? done(m.value) : fail(new Error(m.error)); }, onExit = () => lost('진화한 코드가 프로세스를 멈추게 했습니다');
    const timer = setTimeout(() => lost('진화한 코드가 제한 시간 안에 끝나지 않았습니다'), ms); c.on('message', onMsg); c.once('exit', onExit); c.send({ id, type, job });
  };
  const next = () => { while (wait.length && !closed) { const c = idle.pop(); if (c) { run(c, wait.shift()); continue; } if (made >= lanes) return; made++; const w = wait.shift(); spawn().then(c => run(c, w), e => { made--; w.fail(e); next(); }); } };
  return { do: (type, job = {}, ms = 120000) => new Promise((done, fail) => { wait.push({ type, job, done, fail, ms }); next(); }), close: () => { closed = true; for (const c of all) c.kill(); } };
}
