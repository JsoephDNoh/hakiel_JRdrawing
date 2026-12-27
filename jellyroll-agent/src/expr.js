// 검사식 전용 계산기. LLM이 쓴 식을 JavaScript로 실행하지 않고, 허용한 변수와 사칙연산만 해석한다.
const FUN = { min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt, log: Math.log, exp: Math.exp };

export function compile(src, allowed) {
  if (typeof src !== 'string' || src.length > 200) throw new Error('식이 비었거나 너무 깁니다');
  const tok = src.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|[A-Za-z_]\w*|[-+*/^(),]|\S/gi) || [];
  const used = new Set();
  let i = 0;
  const eat = t => { if (tok[i] !== t) throw new Error(`'${t}'가 있어야 할 자리입니다`); i++; };
  const atom = () => {
    const t = tok[i++];
    if (t === undefined) throw new Error('식이 중간에 끝났습니다');
    if (/^\d/.test(t)) { const v = Number(t); return () => v; }
    if (t === '(') { const e = sum(); eat(')'); return e; }
    if (t === '-') { const e = power(); return m => -e(m); }
    if (/^[A-Za-z_]/.test(t)) {
      if (tok[i] === '(') {
        if (!Object.hasOwn(FUN, t)) throw new Error(`쓸 수 없는 함수: ${t}`);
        i++; const args = [sum()];
        while (tok[i] === ',') { i++; args.push(sum()); }
        eat(')'); return m => FUN[t](...args.map(a => a(m)));
      }
      if (!allowed.includes(t)) throw new Error(`모르는 변수: ${t}`);
      used.add(t); return m => m[t];
    }
    throw new Error(`쓸 수 없는 기호: ${t}`);
  };
  const power = () => { const a = atom(); if (tok[i] === '^') { i++; const b = power(); return m => a(m) ** b(m); } return a; };
  const chain = (next, ops) => () => {
    let a = next();
    while (Object.hasOwn(ops, tok[i] ?? "")) { const f = ops[tok[i++]], l = a, r = next(); a = m => f(l(m), r(m)); }
    return a;
  };
  const prod = chain(power, { '*': (x, y) => x * y, '/': (x, y) => x / y });
  const sum = chain(prod, { '+': (x, y) => x + y, '-': (x, y) => x - y });
  const f = sum();
  if (i < tok.length) throw new Error(`식을 끝까지 읽지 못했습니다: ${tok[i]}`);
  if (!used.size) throw new Error('변수가 하나도 없습니다');
  return { f, used: [...used], key: tok.join('') };
}
