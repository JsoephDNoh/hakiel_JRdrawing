// 비교 대상: LLM 없이 보고서의 통계만으로 기준을 세운다. 실패마다 모든 계산값과 그 비, 곱(약 1,000가지)을 훑어 가장 잘 가르는 식 하나를 고른다.
// node dgm/baseline.js [보고서 수] [여유]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from '../src/sandbox.js';
import { METRICS } from '../engine/design.js';
import { grade } from './grade.js';
import { files, readReport, WAITING, OUTCOME } from './reports.js';

const count = +process.argv[2] || 3, margin = +process.argv[3] || 0, reports = await Promise.all(files(WAITING).slice(0, count).map(readReport)), all = reports.flatMap(r => r.trials), M = Object.keys(METRICS), rules = [];
for (const mode of Object.keys(OUTCOME)) {
  const known = all.filter(t => t.outcome[mode] !== null); if (!known.some(t => t.outcome[mode])) continue; let best = null;
  const forms = [...M.map(a => [`m.${a}`, m => m[a]]), ...M.flatMap((a, i) => M.map((b, j) => i !== j ? [`m.${a} / m.${b}`, m => m[a] / m[b]] : null).filter(Boolean)), ...M.flatMap((a, i) => M.slice(i + 1).map(b => [`m.${a} * m.${b}`, m => m[a] * m[b]]))];
  for (const [text, f] of forms) {
    const v = known.map(t => ({ x: f(t.m), y: t.outcome[mode] })).sort((a, b) => a.x - b.x); if (!v.every(q => Number.isFinite(q.x))) continue; const spread = v.at(-1).x - v[0].x; if (!(spread > 1e-9)) continue;
    for (let i = 0; i < v.length - 1; i++) { if (v[i + 1].x === v[i].x) continue; const right = v.reduce((n, q, k) => n + ((k > i) === q.y), 0); for (const [op, hit] of [['<=', right], ['>=', v.length - right]]) { const gap = (v[i + 1].x - v[i].x) / spread, s = hit / v.length + gap * 1e-3; if (!best || s > best.s) best = { s, acc: hit / v.length, text, op, limit: (v[i].x + v[i + 1].x) / 2 }; } }
  }
  rules.push({ mode, ...best });
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jellyroll-base-')); fs.cpSync(path.join(ROOT, 'archive/gen_000'), dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'criteria.js'), `export const criteria = [${rules.map(r => `{ name: '${OUTCOME[r.mode]}', op: '${r.op}', limit: ${r.limit}, value: m => ${r.text} }`).join(', ')}];\n`);
fs.writeFileSync(path.join(dir, 'policy.js'), fs.readFileSync(path.join(dir, 'policy.js'), 'utf8').replace(/margin: 0,/, `margin: ${margin},`));
const g = await grade(dir), p = x => (x * 100).toFixed(0) + '%';
console.log(`통계 기준, 보고서 ${reports.length}개, 여유 ${margin}: 고르는 점수 ${p(g.alpha)} (보이는 ${p(g.visible)}, 숨긴 ${p(g.hidden)}), 마지막 시험 ${p(g.exam)}, 실패를 실패로 ${p(g.spot.failures)}, 정상을 정상으로 ${p(g.spot.passes)}\n` + rules.map(r => `   ${OUTCOME[r.mode]}: ${r.text} ${r.op} ${r.limit.toPrecision(4)} (보고서 정확도 ${p(r.acc)})`).join('\n') + '\n   ' + g.answers.filter(a => !a.score).map(a => `${a.id} ${a.reason} ${(a.bad || []).map(b => b.mode).join('+')}`).join(', '));
fs.rmSync(dir, { recursive: true });
