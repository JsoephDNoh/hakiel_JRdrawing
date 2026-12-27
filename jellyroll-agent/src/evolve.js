// 자기 진화: 경험 기록과 전략 목록은 자동으로, 검사식은 고정 시험을 통과하고 사람이 승인해야 쌓인다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { compile } from './expr.js';
import { compileChecks } from './checks.js';
import { benchmark } from '../engine/benchmark.js';
import { METRICS, evaluate, normalize } from '../engine/design.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// 엔진, 채점기, 격리 실행, 진화 절차는 진화 대상이 아니다
const LOCKED = ['engine/hakiel.js', 'engine/design.js', 'engine/benchmark.js', 'src/expr.js', 'src/checks.js', 'src/worker.js', 'src/runner.js', 'src/sandbox.js', 'dgm/truth.js', 'dgm/problems.js', 'dgm/oracle.json', 'dgm/grade.js', 'dgm/make-reports.js', 'dgm/reports.js', 'dgm/improve.js', 'dgm/loop.js'], sha = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f), 'utf8').replaceAll('\r\n', '\n')).digest('hex');
export const writeLock = () => fs.writeFileSync(path.join(root, 'engine/lock.json'), JSON.stringify(Object.fromEntries(LOCKED.map(f => [f, sha(f)])), null, 2) + '\n');
export function lockedFilesChanged() { const want = JSON.parse(fs.readFileSync(path.join(root, 'engine/lock.json'), 'utf8')); return LOCKED.filter(f => want[f] !== sha(f)); }

export function openStore(dir = path.join(root, 'knowledge')) {
  fs.mkdirSync(path.join(dir, 'history'), { recursive: true });
  const file = f => path.join(dir, f), read = (f, d) => { try { return JSON.parse(fs.readFileSync(file(f), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return d; throw new Error(`${f}를 읽지 못했습니다: ${e.message}`); } };
  const write = (f, v) => { fs.writeFileSync(file(f + '.tmp'), JSON.stringify(v, null, 2) + '\n'); fs.renameSync(file(f + '.tmp'), file(f)); };
  const store = {
    dir,
    experience() { try { return fs.readFileSync(file('experience.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } },
    strategies: () => read('strategies.json', []), checks: () => read('checks.json', []), pending: () => read('pending.json', []),
    // 다음 탐색에 넘길 지식: 같은 목표의 기록을 먼저, 최근 것부터
    recall(p) {
      const same = e => (e.objective === p.objective ? 2 : 0) + (e.format === p.format ? 1 : 0);
      return { strategies: store.strategies().filter(s => s.objective === p.objective).sort((a, b) => b.mean - a.mean).slice(0, 6),
        lessons: store.experience().map((e, i) => ({ e, i })).filter(({ e }) => e.objective === p.objective).sort((a, b) => same(b.e) - same(a.e) || b.i - a.i).slice(0, 10).map(({ e }) => ({ strategy: e.name, format: e.format, score: e.score, feasible: e.feasible, lesson: e.lesson })) };
    },
    learn(p, nodes, demo) {
      const rows = nodes.filter(n => n.strategy && !n.polish).map(n => ({ at: new Date().toISOString(), demo, format: p.format, objective: p.objective, length: p.length, name: n.strategy.name, parent: n.parentName, signature: signature(n.strategy), score: +n.score.toFixed(4), feasible: n.feasible, verdict: n.verdict, lesson: n.lesson || '' }));
      if (rows.length) fs.appendFileSync(file('experience.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
      const list = store.strategies(); let added = 0;
      for (const n of nodes) {
        if (!n.strategy || n.polish || !n.feasible) continue;
        const sig = signature(n.strategy), old = list.find(s => s.signature === sig && s.objective === p.objective);
        if (old) { old.mean = (old.mean * old.uses + n.score) / (old.uses + 1); old.uses++; old.formats = [...new Set([...old.formats, p.format])]; }
        else if (n.score - Math.max(0, n.parentScore) >= .03) { const { name, why, free, foil_tension, sep_tension, shape } = n.strategy; list.push({ signature: sig, objective: p.objective, name, why, free, foil_tension, sep_tension, shape, mean: n.score, uses: 1, formats: [p.format], demo }); added++; }
      }
      write('strategies.json', list); return { rows: rows.length, added };
    },
    propose(check) { const l = store.pending(); if (!l.some(c => c.key === check.key)) { l.push(check); write('pending.json', l); } },
    decide(id, approve) {
      const l = store.pending(), c = l.find(x => x.id === id); if (!c) throw new Error('대기 중인 검사식이 아닙니다');
      if (approve) {
        const changed = lockedFilesChanged(); if (changed.length) throw new Error(`잠긴 파일이 바뀌어 저장하지 않았습니다: ${changed.join(', ')}`);
        const bad = [...benchmark().filter(b => !b.ok).map(b => b.name), ...gate(c, [], store.checks()).reasons]; if (bad.length) throw new Error(`고정 시험을 통과하지 못했습니다: ${bad.join(', ')}`);
        const now = store.checks(); write(`history/checks-${Date.now()}.json`, now); write('checks.json', [...now, { ...c, approvedAt: new Date().toISOString() }]);
      }
      write('pending.json', l.filter(x => x.id !== id));
    },
    rollback() { const h = fs.readdirSync(file('history')).filter(f => f.startsWith('checks-')).sort(); if (!h.length) throw new Error('되돌릴 버전이 없습니다'); write('checks.json', read('history/' + h.at(-1), [])); fs.rmSync(file('history/' + h.at(-1))); },
  };
  return store;
}
export const signature = s => [(s.free || []).map(f => f.name).sort().join('+') || '-', s.foil_tension, s.sep_tension, s.foil_tension === 'profile' ? s.shape : 'any'].join('|');

let refs; // 세 규격의 기준 설계. 새 검사식은 모두에서 계산되어야 한다.
const refMetrics = () => refs ||= [18, 21, 46].map(format => { const p = normalize({ format, objective: 'min_foil_compression' }); return evaluate(p, p.ref); });
// 새 검사식의 고정 시험. 기존 검사를 고치거나 없애는 통로는 없고, 더하는 것만 가능하다.
export function gate(c, seen, existing, ref) {
  const reasons = []; let k;
  try { k = compile(c.expr, Object.keys(METRICS)); } catch (e) { return { ok: false, reasons: [e.message] }; }
  if (!['<=', '>='].includes(c.op) || !Number.isFinite(c.limit)) reasons.push('비교 기준이 숫자가 아닙니다');
  const vals = [...refMetrics(), ...seen, ...(ref ? [ref] : [])].map(m => k.f(m));
  if (!vals.every(Number.isFinite)) reasons.push('일부 설계에서 값이 계산되지 않습니다');
  else if (Math.max(...vals) - Math.min(...vals) < 1e-9 * Math.max(1, Math.abs(vals[0]))) reasons.push('어떤 설계에서도 값이 변하지 않아 구별하지 못합니다');
  if (existing.some(e => e.key === k.key && e.op === c.op && (c.op === '<=' ? e.limit <= c.limit : e.limit >= c.limit))) reasons.push('이미 같거나 더 엄격한 검사가 있습니다');
  if (!reasons.length && ref && compileChecks([c])[0].v(ref) > 0) reasons.push('기준 설계조차 통과하지 못하는 기준값입니다');
  return { ok: !reasons.length, reasons, key: k.key };
}
