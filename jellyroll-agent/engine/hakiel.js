// 잠긴 파일입니다. jellyroll-sim/index.html의 계산 엔진과 같으며, 자기 진화 과정에서 바뀌지 않습니다.
/* 권취 응력 계산 엔진 (Hakiel 1987 + Good의 장력 손실 보정 + 맨드릴 제거)
   단위는 모두 SI(m, Pa). 압력 P는 압축이 양수, 원주응력 S는 인장이 양수. */

// 압력 증분 방정식  r²y'' + 3r y' − (Et/Er − 1) y = 0  을 유한차분으로 푼다.
// 안쪽: beta가 있으면 r y' = beta·y (코어 강성), 없으면 y = inner. 바깥쪽: y = outer.
function solveIncrement(rc, dr, M, Er, Et, beta, inner, outer) {
  const a = new Float64Array(M + 1), b = new Float64Array(M + 1), c = new Float64Array(M + 1), d = new Float64Array(M + 1);
  for (let i = 0; i < M; i++) {
    const r = rc + i * dr, p = r * r / (dr * dr), q = 1.5 * r / dr;
    a[i] = p - q; b[i] = -2 * p + 1 - Et / Er[i]; c[i] = p + q;
  }
  if (beta === null) { a[0] = 0; b[0] = 1; c[0] = 0; d[0] = inner; }
  else { b[0] -= a[0] * 2 * dr * beta / rc; c[0] += a[0]; a[0] = 0; } // 가상 절점으로 2차 정확도 유지
  a[M] = 0; b[M] = 1; d[M] = outer;
  for (let i = 1; i <= M; i++) { const m = a[i] / b[i - 1]; b[i] -= m * c[i - 1]; d[i] -= m * d[i - 1]; }
  const y = new Float64Array(M + 1);
  y[M] = d[M] / b[M];
  for (let i = M - 1; i >= 0; i--) y[i] = (d[i] - c[i] * y[i + 1]) / b[i];
  return y;
}

/* q: { rc 코어 반경, ro 목표 바깥 반경, h 한 겹 두께, Et 원주 탄성계수, ErOf(P) 반경 탄성계수 함수,
        Ec 코어 강성, nu, tension(x) 0~1 위치별 권취 응력, loss 장력 손실 보정 여부, K 겹당 격자 수 } */
function windRoll(q) {
  const { rc, h, Et, ErOf, Ec, nu, tension, loss } = q, K = q.K || 12;
  const n = Math.floor((q.ro - rc) / h + 1e-6);
  if (!(n >= 3)) throw new Error('turns');
  const dr = h / K, N = n * K, R = i => rc + i * dr;
  const P = new Float64Array(N + 1), S = new Float64Array(N), T0 = new Float64Array(n), WIT = new Float64Array(n);
  const Er = new Float64Array(N + 1);
  const secant = (p, dp) => 6 / (1 / ErOf(p) + 4 / ErOf(p + dp / 2) + 1 / ErOf(p + dp)); // 증분 구간의 평균 강성
  const beta = Et / Ec - 1 + nu;
  const add = (y, M) => {
    for (let i = 0; i < M; i++) S[i] -= (R(i + 1) * y[i + 1] - R(i) * y[i]) / dr; // 평형식
    for (let i = 0; i <= M; i++) P[i] += y[i];
  };
  let unconverged = 0;
  for (let j = 0; j < n; j++) {
    const M = j * K, s = R(M), Tw = tension(n > 1 ? j / (n - 1) : 0);
    let w = Tw;
    if (j === 0) {
      if (loss) w = Tw / (1 + Et * h / (rc * Ec));
      P[0] = w * h / rc;
    } else {
      let y = new Float64Array(M + 1), ok = false;
      for (let it = 0; it < 60 && !ok; it++) {
        for (let i = 0; i < M; i++) Er[i] = secant(P[i], y[i]);
        const u = solveIncrement(rc, dr, M, Er, Et, beta, 0, 1);
        if (loss) {
          const g = M > 1 ? (3 * u[M] - 4 * u[M - 1] + u[M - 2]) / (2 * dr) : (u[M] - u[M - 1]) / dr;
          w = Tw / (1 + h / s * (1 - nu + s * g)); // WIT = Tw + Et·u/s 를 닫힌 형태로 정리
        }
        const top = w * h / s; let err = 0;
        for (let i = 0; i <= M; i++) { const v = u[i] * top; err = Math.max(err, Math.abs(v - y[i])); y[i] = v; }
        ok = err <= 1e-7 * top;
      }
      if (!ok) unconverged++;
      add(y, M);
    }
    T0[j] = Tw; WIT[j] = w;
    for (let i = M; i < M + K; i++) S[i] = w;
    for (let i = M + 1; i <= M + K; i++) P[i] = w * (R(M + K) - R(i)) / R(i);
  }
  const wound = { P: P.slice(), S: S.slice() };
  // 맨드릴 제거: 안쪽 면의 압력을 여러 단계로 나누어 0까지 뺀다.
  const steps = 60, core = P[0];
  for (let k = 0; k < steps; k++) {
    let y = new Float64Array(N + 1);
    for (let it = 0; it < 6; it++) {
      for (let i = 0; i < N; i++) Er[i] = secant(P[i], y[i]);
      y = solveIncrement(rc, dr, N, Er, Et, null, -core / steps, 0);
    }
    add(y, N);
  }
  return { n, K, N, dr, rc, h, Et, nu, ro: R(N), wound, freed: { P, S }, T0, WIT, unconverged };
}

/* 셀 입력값(화면 단위: mm, µm, GPa, MPa, N) → 권취 모델 입력 → 결과 */
function buildCell(v) {
  const u = 1e-6, w = v.width * 1e-3;
  const webs = {
    c: { t: (v.cFoil + 2 * v.cCoat) * u, k: (v.eAl * v.cFoil + v.eCc * 2 * v.cCoat) * 1e3, f: v.tC / w, n: 1 },
    a: { t: (v.aFoil + 2 * v.aCoat) * u, k: (v.eCu * v.aFoil + v.eAc * 2 * v.aCoat) * 1e3, f: v.tA / w, n: 1 },
    s: { t: v.sep * u, k: v.eSep * v.sep * 1e3, f: v.tS / w, n: 2 },
  }; // t 두께, k 면내 강성(N/m), f 단위폭 장력(N/m), n 한 겹에 들어가는 장수
  const sum = k => Object.values(webs).reduce((a, x) => a + x.n * x[k], 0);
  const h = sum('t'), Et = sum('k') / h, line = sum('f');
  const part = [[webs.c.t / h, v.cA, v.cB], [webs.a.t / h, v.aA, v.aB], [2 * webs.s.t / h, v.sA, v.sB]];
  const ErOf = v.useStack
    ? P => (v.stA + v.stB * Math.max(P, 0) / 1e6) * 1e6
    : P => { let q = 0; const p = Math.max(P, 0) / 1e6; for (const [f, A, B] of part) q += f / (A + B * p); return 1e6 / q; };
  return { webs, h, Et, line, ErOf, rc: v.core / 2e3, ro: v.roll / 2e3 };
}
function simulate(v, K) {
  const c = buildCell(v), Tw = c.line / c.h;
  const o = windRoll({ ...c, Ec: v.eMandrel * 1e9, nu: v.nu, loss: v.loss, K: K || 12, tension: x => Tw * (1 - v.taper / 100 * x) });
  const turns = [];
  const mean = (S, j) => { let q = 0; for (let i = j * o.K; i < (j + 1) * o.K; i++) q += S[i]; return q / o.K; };
  for (let j = 0; j < o.n; j++) {
    const row = { j: j + 1, r: o.rc + (j + .5) * o.h, wit: o.WIT[j] / o.T0[j] };
    for (const s of ['wound', 'freed']) {
      const S = mean(o[s].S, j), P = o[s].P[j * o.K + (o.K >> 1)], de = (S + o.nu * P - o.T0[j]) / o.Et; // 감긴 뒤의 원주 변형률 변화
      const e0 = x => x.f * (1 - v.taper / 100 * (o.n > 1 ? j / (o.n - 1) : 0)) / x.k;
      row[s] = { P, S, al: v.eAl * 1e9 * (e0(c.webs.c) + de), cu: v.eCu * 1e9 * (e0(c.webs.a) + de), sep: v.eSep * 1e9 * (e0(c.webs.s) + de) };
    }
    turns.push(row);
  }
  const squeezed = turns.filter(t => t.freed.S < 0);
  return { o, c, turns, Tw, len: Math.PI * (o.ro ** 2 - o.rc ** 2) / o.h, gap: v.can / 2e3 - v.wall / 1e3 - o.ro,
    pCore: o.wound.P[0], pMid: turns[o.n >> 1].wound.P, pMidFreed: turns[o.n >> 1].freed.P, kept: turns.reduce((a, t) => a + t.wit, 0) / o.n,
    sMin: Math.min(...turns.map(t => t.freed.S)), squeezed: squeezed.length, minP: Math.min(...o.freed.P) };
}
export { solveIncrement, windRoll, buildCell, simulate };
