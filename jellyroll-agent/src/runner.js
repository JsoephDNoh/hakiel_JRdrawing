// 진화한 코드를 실행하는 유일한 곳. sandbox.js가 권한을 뺀 프로세스로 띄운다(파일 쓰기, 다른 프로그램, 네트워크, 채점기 읽기 모두 불가).
import { pathToFileURL } from 'node:url';
import { solve, score, criteriaChecks } from './worker.js';

const at = f => pathToFileURL(`${process.argv[2]}/${f}`).href;
const { criteria } = await import(at('criteria.js')), { policy, plan } = await import(at('policy.js')), agent = { criteria, policy };
const num = (x, lo, hi, d) => Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
const strategies = p => { const l = plan(structuredClone(p)); if (!Array.isArray(l) || !l.length) throw new Error('plan(p)가 전략을 돌려주지 않습니다'); return l.slice(0, 3).map(s => ({ name: String(s.name || '전략').slice(0, 40), free: (s.free || []).filter(f => p.permit[f.name] && !(f.name in p.fixed) && f.lo <= f.hi), foil_tension: s.foil_tension === 'profile' ? 'profile' : 'constant', sep_tension: s.sep_tension === 'profile' ? 'profile' : 'constant', shape: ['inner_low', 'outer_low'].includes(s.shape) ? s.shape : 'any' })); };
const jobs = {
  solve: j => solve(j, agent), score: j => score(j, agent),
  describe: () => ({ criteria: criteria.map(({ name, op = '<=', limit, unit = '', why = '' }) => ({ name: String(name), op, limit, unit: String(unit), why: String(why) })), policy: { explore: num(policy.explore, 0, 3, .35), margin: num(policy.margin, 0, .5, 0) } }),
  plan: j => strategies(j.p),
  // 기준이 각 설계를 어떻게 보는지. 값, 통과 여부, 오류를 돌려준다.
  judge: j => { const c = criteriaChecks(criteria, 0); return j.list.map(m => criteria.map((k, i) => { let x = null, error; try { x = k.value(m); } catch (e) { error = e.message; } return { name: k.name, x, error, fail: c[i].v(m) > 0 }; })); },
  // 채점용: LLM 없이 이 세대의 기준과 방침만으로 문제를 끝까지 푼다
  answer: j => { const l = strategies(j.p); let best = null; for (const [i, strategy] of l.entries()) { const r = solve({ p: j.p, strategy, start: best ? [best.design] : [], checks: [], seed: 31 + i, evals: Math.floor(j.evals / l.length), sampleCount: 1, sampleSeed: 1 }, agent); if (!best || (r.feasible && !best.feasible) || (r.feasible === best.feasible && r.nominal > best.nominal)) best = r; } return { design: best.design, feasible: best.feasible, violations: best.violations }; },
};
if (!Array.isArray(criteria) || criteria.some(c => typeof c.value !== 'function' || !Number.isFinite(c.limit) || !['<=', '>=', undefined].includes(c.op))) throw new Error('criteria는 { name, op, limit, unit, why, value(m) } 목록이어야 합니다');
process.on('message', ({ id, type, job }) => { let r; try { r = { id, ok: true, value: jobs[type](job) }; } catch (e) { r = { id, ok: false, error: e.message }; } process.send(r); });
process.send({ ready: true });
