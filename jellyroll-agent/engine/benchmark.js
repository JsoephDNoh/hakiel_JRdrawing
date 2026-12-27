// 잠긴 파일입니다. 엔진이 여전히 맞는지 확인하는 고정 시험 문제로, 자기 진화 과정에서 바뀌지 않습니다.
import { solveIncrement, windRoll } from './hakiel.js';
import { normalize } from './design.js';

export function benchmark() {
  const out = [], add = (name, ok, detail) => out.push({ name, ok, detail });
  { // 반경 강성이 일정할 때의 이론해 r^(-1±g)
    const rc = 2e-3, L = 6e-3, Et = 9e9, E = 1e8, g = Math.sqrt(Et / E), beta = Et / 2.8e11 - 1, M = 400;
    const y = solveIncrement(rc, L / M, M, new Float64Array(M + 1).fill(E), Et, beta, 0, 1), k = -((g - 1 - beta) / (-g - 1 - beta)), f = r => (r / rc) ** (g - 1) + k * (r / rc) ** (-g - 1);
    let e = 0; for (let i = 0; i <= M; i++) e = Math.max(e, Math.abs(y[i] - f(rc + i * L / M) / f(rc + L)));
    add('이론해와 비교', e < 1e-4, `최대 오차 ${e.toExponential(1)}`);
  }
  // Good(1993) 표 1의 종이와 필름. 기대값은 그림 1, 3에서 읽은 롤 중간 압력(kPa)이라 허용 오차를 8%로 둔다.
  const poly = (A, B, C, D) => P => { const p = Math.max(P / 1e3, 1e-3); return Math.max((A + B * p + C * p * p + D * p ** 3) * 1e3, 1); };
  for (const [name, h, Et, Er, N, want] of [['본드지', 89, 4.13, poly(14.74, 65.2, -.0628, 0), 350, 130], ['신문용지', 71, 3.37, poly(0, 50.6, -.0964, .0001), 350, 173], ['경량 코팅지', 50.8, 8.268, poly(0, 72.84, 0, 0), 350, 230], ['PET 442', 23.4, 4.13, poly(0, 390.3, .0325, -3.37e-5), 50, 245], ['PET S', 23.4, 4.13, poly(0, 186.94, .007, -2.53e-5), 50, 118]]) {
    const g = h < 30 ? 2 : 1, t = h * 1e-6 * g, o = windRoll({ rc: .04445, ro: .13335, h: t, Et: Et * 1e9, ErOf: Er, Ec: 11e9, nu: .01, tension: () => N / (h * 1e-6), loss: false, K: 1 });
    const got = o.wound.P[Math.round(.04445 / o.dr)] / 1e3;
    add(`논문 곡선, ${name}`, Math.abs(got / want - 1) < .08, `계산 ${got.toFixed(0)}, 논문 약 ${want} kPa`);
  }
  { const n = normalize({ format: 21, objective: 'min_foil_compression' }).ref.n; add('21700 겹수', Math.abs(n - 24.5) <= 1, `계산 ${n}겹, CT 실측 24.5겹`); }
  return out;
}
