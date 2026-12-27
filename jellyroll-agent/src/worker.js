// 노드 하나의 계산: 전략이 정한 범위 안에서 숫자를 최적화하고, 불확실한 물성을 바꿔 가며 다시 채점한다.
import { parentPort } from 'node:worker_threads';
import { evaluate, gain, baseChecks, geometry, PRESET, NOMINAL } from '../engine/design.js';
import { compileChecks } from './checks.js';

const rng = s => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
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
export function solve({ p, strategy, start, checks, seed, evals, sampleCount, sampleSeed }) {
  const all = [...baseChecks(p), ...compileChecks(checks)], refN = evaluate(p, p.ref, NOMINAL, 4), { dims, build, back } = dimensions(p, strategy), D = dims.length, r = rng(seed);
  const broken = (m, ref) => all.reduce((a, c) => a + c.v(m, ref), 0);
  const cost = u => { const d = build(u), g = geometry(p, d); if (!g.ok) return 1e3; const far = Math.max(0, g.od - PRESET[p.format].roll - .5) + Math.max(0, PRESET[p.format].roll - 1.7 - g.od); if (far) return 100 + far; const m = evaluate(p, d, NOMINAL, 4); return m ? 4 * broken(m, refN) - gain(p, m, refN) : 1e3; };
  const pop = Array.from({ length: Math.max(16, 3 * D) }, () => dims.map(() => r()));
  [p.ref, ...start].forEach((d, i) => { pop[i] = back(d); });
  const c = pop.map(cost); let used = pop.length;
  while (used < evals) for (let i = 0; i < pop.length; i++) {
    const any = () => pop[Math.floor(r() * pop.length)], a = any(), b = any(), top = pop[c.indexOf(Math.min(...c))], keep = Math.floor(r() * D), F = .4 + .4 * r();
    const u = pop[i].map((x, k) => k === keep || r() < .85 ? Math.min(1, Math.max(0, x + F * (top[k] - x) + F * (a[k] - b[k]))) : x), v = cost(u); used++;
    if (v <= c[i]) { pop[i] = u; c[i] = v; }
  }
  const design = build(pop[c.indexOf(Math.min(...c))]); Object.assign(design, { core: geometry(p, design).core, coat: geometry(p, design).coat }); delete design.notes;
  return score({ p, design, checks, sampleCount, sampleSeed });
}
export function score({ p, design, checks, sampleCount, sampleSeed }) {
  const all = [...baseChecks(p), ...compileChecks(checks)], ref = evaluate(p, p.ref, NOMINAL, 12, true), m = evaluate(p, design, NOMINAL, 12, true);
  if (!m) return { design, feasible: false, score: -1, gains: [], violations: ['계산이 수렴하지 않음'], metrics: null };
  const violations = all.filter(c => c.v(m, ref) > .012).map(c => c.name), gains = [], held = [];
  for (const s of samples(sampleCount, sampleSeed)) { const a = evaluate(p, design, s, 6), b = evaluate(p, p.ref, s, 6); if (a && b) { gains.push(gain(p, a, b)); held.push(a.mid_kPa >= b.mid_kPa * .9); } }
  const mean = gains.reduce((a, b) => a + b, 0) / Math.max(1, gains.length), feasible = !violations.length && gains.length > 0;
  return { design, metrics: m, feasible, violations, gains, nominal: gain(p, m, ref), worst: gains.length ? Math.min(...gains) : 0, held: held.filter(Boolean).length / Math.max(1, held.length), score: feasible ? mean : Math.min(0, mean) - .5 };
}
parentPort?.on('message', job => { try { parentPort.postMessage({ ok: true, value: job.design ? score(job) : solve(job) }); } catch (e) { parentPort.postMessage({ ok: false, error: e.message }); } });
