// 진화로 늘어나는 검사식을 실행 가능한 형태로 바꾼다. 식 해석은 expr.js가 맡아 임의 코드가 돌 수 없다.
import { compile } from './expr.js';
import { METRICS } from '../engine/design.js';
export const compileChecks = list => (list || []).map(c => {
  const { f } = compile(c.expr, Object.keys(METRICS)), s = Math.max(Math.abs(c.limit), 1e-6);
  return { ...c, value: f, v: m => { const x = f(m); return Number.isFinite(x) ? Math.max(0, c.op === '<=' ? (x - c.limit) / s : (c.limit - x) / s) : 1; } };
});
