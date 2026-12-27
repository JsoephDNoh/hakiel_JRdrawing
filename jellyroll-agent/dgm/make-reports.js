// 시나리오용 가상 보고서 세 개를 만든다. 결과(O/X)는 truth.js의 가상 실패 조건으로 채운다. node dgm/make-reports.js
import path from 'node:path';
import writeXlsx from 'write-excel-file/node';
import { COLUMNS, OUTCOME, INBOX, WAITING, toDesign, simulate } from './reports.js';
import { MODES, trial } from './truth.js';

const rng = s => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }, r2 = x => Math.round(x * 100) / 100;
export function draw(r, kind) { // 한 시험 조건을 뽑는다
  const u = (a, b) => a + (b - a) * r(), pick = a => a[Math.floor(r() * a.length)], f = kind === 'core' ? 46 : kind === 'grad' ? pick([46, 21]) : kind === 'sep' ? pick([18, 21]) : pick([18, 21, 46]), big = f === 46;
  const coat = kind === 'grad' ? (big ? 77.5 : 52.5) : big ? u(62, 95) : u(42, 64), an = coat * (big ? 1.62 : 1.57) * 2 + 9, safe = an / 5.2 / 10;
  const core = kind === 'core' || kind === 'any' ? an / u(4.6, 7.2) / 10 : safe * u(1.05, 1.4), t = big ? u(5, 8.5) : u(3.2, 5.5), g = kind === 'grad' || kind === 'any' ? u(1, 2.8) : 1, k = kind === 'grad' || kind === 'any' ? u(.3, 1) : 1;
  const tf = [t / g, t / g * u(.95, 1.15), t * k + t / g * (1 - k), t].map(r2), sep = kind === 'sep' || kind === 'any' ? u(9, 16) : 11, s = kind === 'sep' || kind === 'any' ? (big ? u(1.6, 3.4) : u(1.3, 3.3)) : big ? 2 : 1.5;
  return [f, r2(core), Math.round(coat * 2) / 2, kind === 'any' ? Math.round(u(12, 24)) : big ? 15 : 25, kind === 'any' ? Math.round(u(6, 11)) : big ? 7 : 10, Math.round(sep * 2) / 2, ...tf, r2(u(.9, 1.3)), r2(s), r2(s), r2(s), r2(s)];
}
export function trials(kind, count, seed) {
  const r = rng(seed), mode = { core: 'crack', grad: 'slip', sep: 'separator' }[kind], out = [], tally = [0, 0];
  for (let guard = 0; out.length < count && guard < 4000; guard++) {
    const v = draw(r, kind), row = Object.fromEntries(COLUMNS.slice(1, 16).map((c, i) => [c, v[i]])), m = simulate(toDesign(row)); if (!m) continue;
    const t = trial(m), hit = mode ? t[mode].fail : Object.values(t).some(x => x.fail); if (tally[+hit] >= count / 2) continue; tally[+hit]++; out.push({ row, m, t });
  }
  return out;
}
const SCENARIO = [['01_맨드릴축소시험_46mm', 'core', 14, 21, '46 mm 셀, 맨드릴과 코팅 두께를 바꿔 감음. 장력은 처음부터 끝까지 일정'], ['02_장력구배시험_46_21mm', 'grad', 18, 22, '안쪽을 약하게, 바깥을 세게 감는 조건을 비교함'], ['03_분리막시험_18_21mm', 'sep', 16, 23, '분리막 두께와 장력을 바꿔 감음']];
if (process.argv[1]?.endsWith('make-reports.js')) for (const [name, kind, n, seed, memo] of SCENARIO) {
  const list = trials(kind, n, seed), data = [[{ value: `시험 권취 보고서: ${name.slice(3)}`, fontWeight: 'bold' }], [{ value: `${memo}. 시나리오용 가상 데이터이며 실제 시험 결과가 아님` }], [], COLUMNS.map(c => ({ value: c, fontWeight: 'bold', backgroundColor: '#D9E2EC', wrap: true })), ...list.map(({ row, t }, i) => [{ value: `${name.slice(0, 2)}-${String(i + 1).padStart(2, '0')}` }, ...COLUMNS.slice(1, 16).map(c => ({ value: row[c], type: Number })), ...Object.keys(OUTCOME).map(k => ({ value: t[k].fail ? 'O' : 'X' })), { value: Object.keys(OUTCOME).filter(k => t[k].fail).map(k => MODES[k].see + (t[k].where ? ` (${t[k].where})` : '')).join(', ') || null }])];
  const file = path.join(WAITING, `${name}.xlsx`), w = await writeXlsx(data, { columns: COLUMNS.map((c, i) => ({ width: i === 19 ? 46 : 12 })), sheet: '시험결과' }); if (w?.toFile) await w.toFile(file); else await writeXlsx(data, { filePath: file });
  console.log(name, '균열', list.filter(x => x.t.crack.fail).length, '밀림', list.filter(x => x.t.slip.fail).length, '분리막', list.filter(x => x.t.separator.fail).length, '/', list.length);
}
