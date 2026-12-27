// 전략 트리 탐색. 가지 선택은 코드가, 제안과 비평은 LLM이, 계산과 채점은 엔진이 맡는다.
import { Worker } from 'node:worker_threads';
import { evaluate, NOMINAL, VARS } from '../engine/design.js';
import { compileChecks } from './checks.js';
import { gate, signature } from './evolve.js';

const LANES = 4;
function pool() {
  const idle = [], wait = [], all = []; let made = 0;
  const run = (w, { job, done, fail }) => {
    const end = () => { w.off('message', onMsg); w.off('error', onErr); };
    const onMsg = m => { end(); idle.push(w); next(); m.ok ? done(m.value) : fail(new Error(m.error)); }, onErr = e => { end(); made--; fail(e); next(); };
    w.on('message', onMsg); w.on('error', onErr); w.postMessage(job);
  };
  const next = () => { while (wait.length) { let w = idle.pop(); if (!w) { if (made >= LANES) return; w = new Worker(new URL('./worker.js', import.meta.url)); made++; all.push(w); } run(w, wait.shift()); } };
  return { do: job => new Promise((done, fail) => { wait.push({ job, done, fail }); next(); }), close: () => Promise.all(all.map(w => w.terminate())) };
}
const name = s => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim();
// LLM이 낸 전략을 정리한다. 모르는 변수, 사용자가 고정한 변수, 중복 전략은 여기서 걸러진다.
export function cleanStrategies(list, p, taken) {
  const out = [];
  for (const s of list || []) {
    const free = (s.free || []).filter(f => VARS[f.name] && !['tC', 'tA', 'tS'].includes(f.name) && !(f.name in p.fixed) && Number.isFinite(f.lo) && Number.isFinite(f.hi) && f.lo <= f.hi);
    const c = { name: name(s.name).slice(0, 40) || '이름 없는 전략', why: name(s.why).slice(0, 300), free, foil_tension: s.foil_tension === 'profile' ? 'profile' : 'constant', sep_tension: s.sep_tension === 'profile' ? 'profile' : 'constant', shape: ['inner_low', 'outer_low'].includes(s.shape) ? s.shape : 'any', prior: Math.min(1, Math.max(.05, Number(s.prior) || .3)) };
    const sig = signature(c); if (taken.has(sig)) continue; taken.add(sig); out.push(c);
  }
  return out.slice(0, 3);
}

export async function search({ p, llm, store, newChecks = true, polish = true, rounds = 3, depth = 3, evals = 900, sampleCount = 8, emit = () => {}, stopped = () => false }) {
  const work = pool(), refM = evaluate(p, p.ref, NOMINAL, 12, true), know = store.recall(p), taken = new Set(), extra = [], calls = { propose: 0, critique: 0 };
  const checks = () => [...store.checks(), ...extra];
  const nodes = [{ id: 0, parent: null, depth: 0, strategy: null, design: p.ref, metrics: refM, feasible: !compileChecks(checks()).some(c => c.v(refM) > .012), violations: [], gains: [], score: 0, worst: 0, held: 1, visits: 1, total: 0, prior: 1, verdict: 'open', children: [] }];
  const pub = n => ({ id: n.id, parent: n.parent, depth: n.depth, name: n.strategy?.name ?? '기준 설계', why: n.strategy?.why ?? '', score: n.score, nominal: n.nominal ?? 0, worst: n.worst, held: n.held, feasible: n.feasible, violations: n.violations, verdict: n.verdict, lesson: n.lesson ?? '', visits: n.visits, prior: n.prior, metrics: n.metrics, design: n.design, polish: !!n.polish });
  const up = (n, v) => { for (let a = n; a; a = nodes[a.parent]) { a.visits++; a.total += v; if (a.parent === null) break; } };
  // 선택 점수 = 엔진 평균 점수 + LLM 우선순위(많이 가 본 노드일수록 줄어든다)
  const pick = () => { let n = nodes[0]; while (n.children.length) { const c = n.children.map(i => nodes[i]).filter(x => x.verdict !== 'drop' && !x.done); if (!c.length) { n.done = true; if (n.parent === null) return null; n = nodes[0]; continue; } n = c.reduce((a, b) => { const s = x => x.total / x.visits + .35 * x.prior * Math.sqrt(n.visits) / (1 + x.visits); return s(b) > s(a) ? b : a; }); } return n; };
  // LLM의 비평을 받아 노드에 남기고, 새 검사식은 고정 시험을 거쳐 적용한다
  const review = async (kids, at, step = {}) => {
    emit('status', { ...step, text: '결과를 비평하는 중' });
    calls.critique++;
    const c = await llm.critique({ p, ref: pub(nodes[0]), kids: kids.map(pub), checks: checks() });
    for (const v of c.verdicts || []) {
      const k = kids.find(x => x.id === v.id); if (!k) continue;
      k.lesson = name(v.lesson).slice(0, 300);
      // 접기는 엔진 결과가 뒷받침할 때만. 아니면 우선순위만 낮춘다.
      if (v.verdict === 'drop') { if (!k.feasible || k.score <= at.score + .01) k.verdict = 'drop'; else { k.prior *= .3; k.verdict = 'low'; } } else if (v.verdict === 'ask') k.verdict = 'ask';
      emit('node', pub(k));
    }
    const n = c.new_check;
    if (newChecks && n?.expr) {
      const g = gate(n, nodes.filter(x => x.metrics).map(x => x.metrics), checks(), refM), item = { id: `c${Date.now()}`, name: name(n.name).slice(0, 60), expr: n.expr, op: n.op, limit: n.limit, unit: name(n.unit).slice(0, 12), why: name(n.why).slice(0, 300), key: g.key };
      emit('check', { ...item, ok: g.ok, reasons: g.reasons });
      if (g.ok) { // 이번 탐색에는 바로 적용하고, 영구 저장은 사람의 승인을 기다린다
        extra.push(item); store.propose(item); const f = compileChecks([item])[0], hit = nodes.filter(x => x.strategy && x.metrics && f.v(x.metrics) > .012);
        if (hit.length) emit('status', { ...step, text: `새 검사식에 걸린 노드 ${hit.length}개를 다시 푸는 중` });
        await Promise.all(hit.map(async x => { const before = x.score, r = await work.do({ p, strategy: x.strategy, start: [nodes[x.parent].design, x.design], checks: checks(), seed: x.id + 900, evals, sampleCount, sampleSeed: 11 }); Object.assign(x, r); for (let a = x; a; a = a.parent === null ? null : nodes[a.parent]) a.total += r.score - before; emit('node', pub(x)); }));
      }
    }
  };
  try {
    emit('start', { problem: { ...p, ref: undefined }, node: pub(nodes[0]), checks: checks().map(({ name, expr, op, limit }) => ({ name, expr, op, limit })), known: { strategies: know.strategies.length, lessons: know.lessons.length } });
    for (let round = 1; round <= rounds && !stopped(); round++) {
      const at = pick(); if (!at) break;
      if (at.depth >= depth) { at.done = true; round--; continue; }
      emit('status', { round, rounds, text: `"${pub(at).name}"에서 새 전략을 제안하는 중` });
      const pathTo = []; for (let a = at; a; a = a.parent === null ? null : nodes[a.parent]) if (a.strategy) pathTo.unshift(a.strategy);
      calls.propose++;
      const found = cleanStrategies(await llm.propose({ p, node: pub(at), path: pathTo, tried: nodes.filter(n => n.strategy).map(pub), know, checks: checks() }), p, taken);
      if (!found.length) { at.done = true; continue; }
      emit('status', { round, rounds, text: `전략 ${found.length}개를 엔진으로 최적화하는 중` });
      const kids = await Promise.all(found.map(async (strategy, i) => {
        const past = store.strategies().find(s => s.signature === signature(strategy) && s.objective === p.objective); // 경험이 있으면 우선순위에 반영
        const r = await work.do({ p, strategy, start: [at.design], checks: checks(), seed: round * 100 + i + 7, evals, sampleCount, sampleSeed: 11 });
        return { ...r, strategy, prior: past ? (strategy.prior + Math.min(1, Math.max(0, past.mean * 2))) / 2 : strategy.prior };
      }));
      for (const k of kids) { Object.assign(k, { id: nodes.length, parent: at.id, parentName: pub(at).name, parentScore: at.score, depth: at.depth + 1, visits: 0, total: 0, verdict: 'open', children: [] }); nodes.push(k); at.children.push(k.id); up(k, k.score); emit('node', pub(k)); }
      await review(kids, at, { round, rounds });
    }
    // LLM이 나눠 본 방향을 엔진이 한꺼번에 다듬는다. 좋은 노드들에서 출발해 허용된 모든 변수를 함께 움직인다.
    const lead = nodes.filter(n => n.strategy && n.feasible).sort((a, b) => b.score - a.score).slice(0, 3);
    if (polish && lead.length && !stopped()) {
      emit('status', { text: '엔진이 모든 변수를 함께 다듬는 중' });
      const free = ['core', 'cFoil', 'aFoil', 'sep', 'coat'].filter(k => !(k in p.fixed)).map(k => ({ name: k, lo: p.permit[k][0], hi: p.permit[k][1] })), strategy = { name: '엔진이 전체를 다듬음', why: '앞의 좋은 설계들에서 출발해 허용된 모든 변수를 함께 최적화했습니다', free, foil_tension: 'profile', sep_tension: 'profile', shape: 'any', prior: .3 }, at = lead[0];
      const n = { ...await work.do({ p, strategy, start: lead.map(x => x.design), checks: checks(), seed: 4242, evals: evals * 2, sampleCount, sampleSeed: 11 }), strategy, prior: .3, polish: true, id: nodes.length, parent: at.id, parentName: pub(at).name, parentScore: at.score, depth: at.depth + 1, visits: 1, total: 0, verdict: 'open', children: [] };
      nodes.push(n); at.children.push(n.id); emit('node', pub(n)); await review([n], at);
    }
    // 마지막 후보들은 표본을 늘려 다시 채점한 뒤 고른다
    const top = nodes.filter(n => n.strategy && n.feasible).sort((a, b) => b.score - a.score).slice(0, 3);
    emit('status', { text: '상위 후보를 더 많은 물성 표본으로 다시 채점하는 중' });
    await Promise.all(top.map(async n => { Object.assign(n, await work.do({ p, design: n.design, checks: checks(), sampleCount: 32, sampleSeed: 77 })); emit('node', pub(n)); }));
    const best = top.filter(n => n.feasible).sort((a, b) => b.score - a.score)[0];
    const learned = store.learn(p, nodes, llm.demo);
    if (!best || best.score <= 0) { const r = { best: null, learned, calls, text: '기준 설계보다 나은 해를 찾지 못했습니다. 고정한 조건을 하나 풀거나 범위를 넓혀 주세요.' }; emit('done', r); return { ...r, nodes }; }
    const route = []; for (let a = best; a?.strategy; a = nodes[a.parent]) route.unshift(a.strategy.name);
    emit('status', { text: '결과를 설명하는 중' });
    const e = await explain(llm, { p, ref: pub(nodes[0]), best: pub(best), route, checks: checks() });
    const r = { best: best.id, route, learned, calls, ...e }; emit('done', r); return { ...r, nodes };
  } finally { await work.close(); }
}

// 설명 속 숫자가 계산 결과에 있는지 대조한다. 두 번 어긋나면 코드가 만든 설명을 쓴다.
export function strangeNumbers(text, facts) {
  const ok = facts.filter(Number.isFinite).flatMap(x => [x, +x.toPrecision(4), x * 100, +x.toPrecision(4) * 100]).map(Math.abs); // Claude에게는 유효숫자 4자리로 넘긴다
  return [...new Set((text.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) || []).filter(t => { const v = Number(t.replaceAll(',', '')), d = (t.split('.')[1] || '').length; return !(Number.isInteger(v) && v <= 4) && !ok.some(x => Math.abs(x - v) <= .5 * 10 ** -d + 1e-9); }))];
}
const plain = m => { const { rows, ...r } = m; return r; };
async function explain(llm, a) {
  const { p, ref, best } = a, d = best.design, drop = ref.metrics.worst_foil_MPa ? 1 - best.metrics.worst_foil_MPa / ref.metrics.worst_foil_MPa : 0, ratio = k => best.metrics[k] / ref.metrics[k] - 1;
  const facts = [...Object.values(plain(ref.metrics)), ...Object.values(plain(best.metrics)), best.score, best.nominal, best.worst, best.held, drop, ...Object.keys(plain(ref.metrics)).map(ratio), ...d.tf, ...d.tf.map(x => x * d.ratio), ...d.ts, d.ratio, ...a.checks.flatMap(c => { const v = compileChecks([c])[0].value; return [v(ref.metrics), v(best.metrics)]; }), ref.metrics.tC_max / ref.metrics.tC_min, best.metrics.tC_max / best.metrics.tC_min, p.length ?? NaN, +p.format, ...Object.values(p.permit).flat(), ...p.limits.map(l => l.value), ...a.checks.map(c => c.limit), 32];
  let wrong = [];
  for (let i = 0; i < 2; i++) { const text = await llm.explain({ ...a, wrong }); wrong = strangeNumbers(text, facts); if (!wrong.length) return { text, verified: true }; }
  const f = (x, n = 1) => x.toFixed(n);
  return { verified: false, wrong, text: `${a.route.join(', ')} 전략으로 찾은 설계입니다. 포일 최대 눌림은 ${f(ref.metrics.worst_foil_MPa)}에서 ${f(best.metrics.worst_foil_MPa)} MPa로, 맨드릴 압력은 ${f(ref.metrics.mandrel_kPa, 0)}에서 ${f(best.metrics.mandrel_kPa, 0)} kPa로 바뀝니다. 물성을 바꿔 본 평균 개선은 ${f(best.score * 100, 0)}%입니다.` };
}
