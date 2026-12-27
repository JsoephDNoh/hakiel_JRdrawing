// 노드 하나의 계산: 전략이 정한 범위 안에서 숫자를 최적화하고, 불확실한 물성을 바꿔 가며 다시 채점한다.
import { evaluate, gain, baseChecks, geometry, PRESET, NOMINAL } from '../engine/design.js';
import { compileChecks } from './checks.js';

const rng = s => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
// 진화한 기준(criteria.js)을 위반 정도로 바꾼다. 코드가 오류를 내면 통과시키지 않는다.
export const criteriaChecks = (criteria, margin = 0) => (criteria || []).map(c => {
  const s = Math.max(Math.abs(c.limit), 1e-6), up = c.op !== '>=', lim = c.limit + (up ? -1 : 1) * margin * s;
  return { name: c.name, evolved: true, v: m => { let x; try { x = c.value(m); } catch { return 1; } return Number.isFinite(x) ? Math.max(0, (up ? x - lim : lim - x) / s) : 1; } };
});
const gauss = r => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
export function samples(count, seed) { // 모든 노드가 같은 표본을 쓰므로 서로 공정하게 비교된다
  const r = rng(seed); return Array.from({ length: count }, () => ({ soft: Math.exp(Math.max(-1.6, Math.min(1.1, gauss(r) * .7))), eC: 1 + gauss(r) * .04, eA: 1 + gauss(r) * .04, eS: 1 + gauss(r) * .04 }));
}
function dimensions(p, s) {
  const P = p.permit, q = PRESET[p.format], dims = [], add = (k, lo, hi, set) => dims.push({ k, lo, hi: Math.max(lo, hi), set });
  const cut = (k, r) => { const a = Math.max(P[k][0], r?.lo ?? -1e9), b = Math.min(P[k][1], r?.hi ?? 1e9); return a <= b ? [a, b] : P[k]; };
  const want = Object.fromEntries((s.free || []).map(f => [f.name, f]));
  if (p.length) { const c = p.coatFixed ? P.core : want.core ? cut('core', want.core) : [p.ref.core, p.ref.core]; add('n', Math.max(4, Math.ceil(2 * p.length / Math.PI / (q.roll + c[1]))), Math.floor(2 * p.length / Math.PI / (q.roll - 1.2 + c[0])), (d, x) => { d.n = Math.round(x); }); }
  if (want.core && !(p.length && p.coatFixed)) add('core', ...cut('core', want.core), (d, x) => { d.core = x; });
  if (!p.length && !p.coatFixed && (want.coat || p.objective === 'max_coating')) add('coat', ...cut('coat', want.coat), (d, x) => { d.coat = x; });
  for (const k of ['cFoil', 'aFoil', 'sep']) if (want[k]) add(k, ...cut(k, want[k]), (d, x) => { d[k] = x; });
  add('ratio', Math.max(.6, P.tA[0] / P.tC[1]), Math.min(1.67, P.tA[1] / P.tC[0]), (d, x) => { d.ratio = x; });
  const order = { inner_low: (a, b) => a - b, outer_low: (a, b) => b - a }[s.shape];
  for (const [key, k, mode] of [['tf', 'tC', s.foil_tension], ['ts', 'tS', s.sep_tension]]) {
    if (mode === 'profile') for (let i = 0; i < 4; i++) add(key + i, ...P[k], (d, x) => { d[key][i] = x; });
    else add(key, ...P[k], (d, x) => { d[key].fill(x); });
  }
  const build = u => { const d = structuredClone(p.ref); dims.forEach((m, i) => m.set(d, m.lo + (m.hi - m.lo) * u[i])); if (order && s.foil_tension === 'profile') d.tf.sort(order); return d; };
  const back = d => dims.map(m => { const v = m.k.startsWith('tf') ? d.tf[+m.k[2] || 0] : m.k.startsWith('ts') ? d.ts[+m.k[2] || 0] : d[m.k]; return m.hi > m.lo ? Math.min(1, Math.max(0, (v - m.lo) / (m.hi - m.lo))) : 0; });
  return { dims, build, back };
}
export function solve({ p, strategy, start, checks, seed, evals, sampleCount, sampleSeed }, agent = {}) {
  const all = [...baseChecks(p), ...compileChecks(checks), ...criteriaChecks(agent.criteria, agent.policy?.margin)], refN = evaluate(p, p.ref, NOMINAL, 4), { dims, build, back } = dimensions(p, strategy), D = dims.length, r = rng(seed);
  // 거친 격자는 정밀 격자와 1% 남짓 어긋나므로, 찾는 동안에는 진화한 기준을 그만큼 더 엄격하게 본다
  const strict = [...baseChecks(p), ...compileChecks(checks), ...criteriaChecks(agent.criteria, (agent.policy?.margin || 0) + .015)], sum = list => (m, ref) => list.reduce((a, c) => a + c.v(m, ref), 0), broken = sum(all), rough = sum(strict);
  const cost = u => { const d = build(u), g = geometry(p, d); if (!g.ok) return 1e3; const far = Math.max(0, g.od - PRESET[p.format].roll - .5) + Math.max(0, PRESET[p.format].roll - 1.7 - g.od); if (far) return 100 + far; const m = evaluate(p, d, NOMINAL, 4); return m ? 4 * rough(m, refN) - gain(p, m, refN) : 1e3; };
  const pop = Array.from({ length: Math.max(16, 3 * D) }, () => dims.map(() => r()));
  [p.ref, ...start].forEach((d, i) => { pop[i] = back(d); });
  const c = pop.map(cost); let used = pop.length;
  while (used < evals) for (let i = 0; i < pop.length; i++) {
    const any = () => pop[Math.floor(r() * pop.length)], a = any(), b = any(), top = pop[c.indexOf(Math.min(...c))], keep = Math.floor(r() * D), F = .4 + .4 * r();
    const u = pop[i].map((x, k) => k === keep || r() < .85 ? Math.min(1, Math.max(0, x + F * (top[k] - x) + F * (a[k] - b[k]))) : x), v = cost(u); used++;
    if (v <= c[i]) { pop[i] = u; c[i] = v; }
  }
  // 거친 격자로 찾은 상위 후보를 정밀 격자로 다시 보고, 조건을 지키는 것 가운데 가장 좋은 것을 고른다
  const refF = evaluate(p, p.ref), late = c.map((v, i) => i).sort((a, b) => c[a] - c[b]).slice(0, 14).map(i => { const d = build(pop[i]), m = evaluate(p, d); return { d, bad: m ? broken(m, refF) : 1e3, g: m ? gain(p, m, refF) : -1 }; });
  const design = late.sort((a, b) => (a.bad > 1e-3) - (b.bad > 1e-3) || (a.bad > 1e-3 ? a.bad - b.bad : b.g - a.g))[0].d; Object.assign(design, { core: geometry(p, design).core, coat: geometry(p, design).coat }); delete design.notes;
  return score({ p, design, checks, sampleCount, sampleSeed }, agent);
}
export function score({ p, design, checks, sampleCount, sampleSeed }, agent = {}) {
  const all = [...baseChecks(p), ...compileChecks(checks), ...criteriaChecks(agent.criteria, agent.policy?.margin)], ref = evaluate(p, p.ref), m = evaluate(p, design);
  if (!m) return { design, feasible: false, score: -1, gains: [], violations: ['계산이 수렴하지 않음'], metrics: null };
  const violations = all.filter(c => c.v(m, ref) > (c.evolved ? 1e-9 : .012)).map(c => c.name), gains = [], held = [];
  for (const s of samples(sampleCount, sampleSeed)) { const a = evaluate(p, design, s, 6), b = evaluate(p, p.ref, s, 6); if (a && b) { gains.push(gain(p, a, b)); held.push(a.mid_kPa >= b.mid_kPa * .9); } }
  const mean = gains.reduce((a, b) => a + b, 0) / Math.max(1, gains.length), feasible = !violations.length && gains.length > 0;
  return { design, metrics: m, feasible, violations, gains, nominal: gain(p, m, ref), worst: gains.length ? Math.min(...gains) : 0, held: held.filter(Boolean).length / Math.max(1, held.length), score: feasible ? mean : Math.min(0, mean) - .5 };
}
