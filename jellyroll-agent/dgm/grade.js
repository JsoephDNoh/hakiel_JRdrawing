// 잠긴 채점기. 한 세대의 기준과 방침으로 설계를 풀게 하고, 숨긴 실패 조건으로 채점한다. LLM은 쓰지 않는다.
import { evaluate, gain, baseChecks } from '../engine/design.js';
import { sandbox } from '../src/sandbox.js';
import { PROBLEMS, problem, oracle, EVALS } from './problems.js';
import { MODES, trial, failed } from './truth.js';
import { trials } from './make-reports.js';

let heldOut; // 보고서에 없는 시험 조건 90개. 기준이 실패를 얼마나 맞히는지 잰다.
export const unseen = () => heldOut ||= trials('any', 90, 77).map(x => x.m);
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const inRange = (p, d) => ['cFoil', 'aFoil', 'sep'].every(k => d[k] >= p.permit[k][0] - 1e-6 && d[k] <= p.permit[k][1] + 1e-6);
export async function grade(dir, { lanes = 10, only } = {}) {
  const box = sandbox(dir, lanes), top = oracle(), list = PROBLEMS.filter(x => !only || only.includes(x.group));
  try {
    await box.do('describe'); // 실행조차 안 되는 코드는 여기서 걸린다
    const answers = await Promise.all(list.map(async x => {
      const p = problem(x); let r; try { r = await box.do('answer', { p, evals: EVALS }, 90000); } catch (e) { return { id: x.id, group: x.group, score: 0, reason: 'error', error: e.message }; }
      // 진화한 코드의 말을 믿지 않고, 돌려준 설계를 잠긴 엔진으로 다시 계산한다
      const m = evaluate(p, r.design), ref = evaluate(p, p.ref); if (!m || !inRange(p, r.design)) return { id: x.id, group: x.group, score: 0, reason: 'invalid' };
      const broke = baseChecks(p).filter(c => c.v(m, ref) > .012).map(c => c.name), t = trial(m), bad = Object.keys(t).filter(k => t[k].fail), g = gain(p, m, ref), share = Math.max(0, Math.min(1, g / top[x.id]));
      return { id: x.id, group: x.group, gain: +g.toFixed(4), share: +share.toFixed(3), score: broke.length || bad.length || !r.feasible ? 0 : +share.toFixed(3), reason: broke.length ? 'broken' : bad.length ? 'failed' : r.feasible ? 'ok' : 'gave-up', broke, bad: bad.map(k => ({ mode: k, where: t[k].where })), design: r.design };
    }));
    const u = unseen(), j = await box.do('judge', { list: u }), hit = [0, 0], all = [0, 0]; u.forEach((m, i) => { const f = +failed(m), said = +j[i].some(x => x.fail); all[f]++; if (said === f) hit[f]++; });
    const by = g => mean(answers.filter(a => a.group === g).map(a => a.score));
    return { answers, visible: by('visible'), hidden: by('hidden'), exam: by('exam'), alpha: mean(answers.filter(a => a.group !== 'exam').map(a => a.score)), spot: { failures: +(hit[1] / all[1]).toFixed(3), passes: +(hit[0] / all[0]).toFixed(3) } };
  } finally { box.close(); }
}
// 에이전트에게 보여 줄 실패 기록. 숨긴 문제와 마지막 시험은 개수만, 아직 보고서가 없는 실패는 이유를 모른다고만 적는다.
export async function failureLog(dir, g, reports) {
  const known = new Set(reports.flatMap(r => r.trials.flatMap(t => Object.keys(t.outcome).filter(k => t.outcome[k])))), box = sandbox(dir, 2), out = [];
  try {
    for (const a of g.answers.filter(x => x.group === 'visible')) {
      const x = PROBLEMS.find(q => q.id === a.id), p = problem(x), m = a.design && evaluate(p, a.design);
      const why = { ok: `시험 권취 통과. 가능한 개선의 ${(a.share * 100).toFixed(0)}%`, error: `코드 오류: ${a.error}`, invalid: '돌려준 설계를 계산할 수 없음', broken: `기본 조건 위반: ${(a.broke || []).join(', ')}`, 'gave-up': '기준을 모두 지키는 설계를 찾지 못함. 기준이 지나치게 엄격할 수 있음', failed: `시험 권취 실패: ${(a.bad || []).map(b => known.has(b.mode) ? `${MODES[b.mode].name}${b.where ? ` (${b.where})` : ''}. ${MODES[b.mode].see}` : '원인 미상(이런 실패를 다룬 보고서가 아직 없음)').join(' / ')}` }[a.reason];
      out.push({ problem: { format: p.format, length_mm: p.length, objective: p.objective }, result: why, metrics: m ? brief(m) : null });
    }
    const judged = [];
    for (const r of reports) { const j = await box.do('judge', { list: r.trials.map(t => t.m) }); r.trials.forEach((t, i) => { const real = Object.keys(t.outcome).filter(k => t.outcome[k]).map(k => MODES[k].name), said = j[i].filter(x => x.fail).map(x => x.name); if (!!real.length !== !!said.length) judged.push({ trial: `${r.name} ${t.id}`, actual: real.join(', ') || '정상', predicted: said.join(', ') || '정상', values: j[i].map(x => ({ [x.name]: x.error || +Number(x.x).toPrecision(4) })) }); }); }
    const h = g.answers.filter(x => x.group === 'hidden');
    return { visible: out, hidden: `숨긴 문제 ${h.length}개 중 ${h.filter(x => x.score > 0).length}개 통과`, misjudged: judged };
  } finally { box.close(); }
}
export function brief(m) { // LLM에 넘길 만큼만 줄인 계산값
  const { turn, ...r } = m, n = turn.r_mm.length, at = [...new Set([0, 1, 2, 3, 5, 8, Math.floor(n / 2), n - 4, n - 1])].filter(i => i >= 0 && i < n), f = x => +x.toPrecision(4);
  return { ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, f(v)])), turn: { index: at, ...Object.fromEntries(Object.entries(turn).filter(([k]) => !['al_MPa', 'cu_MPa'].includes(k)).map(([k, v]) => [k, at.map(i => f(v[i]))])) } };
}
