// 잠긴 파일입니다. 설계 문제 정의, 기준 설계, 채점, 기본 검사를 담으며 자기 진화 과정에서 바뀌지 않습니다.
import { windRoll, buildCell } from './hakiel.js';

const MAT = { eAl: 70, eCu: 110, eCc: 1, eAc: 1, eSep: 1, cA: 120, cB: 100, aA: 60, aB: 55, sA: 25, sB: 60, useStack: false, nu: 0 };
export const PRESET = {
  18: { can: 18, wall: .25, roll: 17, core: 3, width: 58, cFoil: 25, coat: 52.5, aFoil: 10, np: 82.5 / 52.5, sep: 11, tC: 5, tA: 5, tS: 1.5 },
  21: { can: 21, wall: .25, roll: 19.9, core: 4, width: 63, cFoil: 25, coat: 52.5, aFoil: 10, np: 82.5 / 52.5, sep: 11, tC: 5, tA: 5, tS: 1.5 },
  46: { can: 46, wall: .5, roll: 44.5, core: 5, width: 70, cFoil: 15, coat: 77.5, aFoil: 7, np: 125.5 / 77.5, sep: 11, tC: 7, tA: 7, tS: 2 },
};
const PERMIT = { // 사용자가 말하지 않았을 때 탐색이 움직일 수 있는 범위
  18: { core: [2.5, 4.5], cFoil: [12, 25], aFoil: [6, 12], sep: [9, 16], tC: [2, 7], tA: [2, 7], tS: [1, 2.5] },
  21: { core: [3, 5.5], cFoil: [12, 25], aFoil: [6, 12], sep: [9, 16], tC: [2, 7], tA: [2, 7], tS: [1, 2.5] },
  46: { core: [4, 8], cFoil: [12, 20], aFoil: [6, 10], sep: [9, 16], tC: [3, 10], tA: [3, 10], tS: [1.5, 3] },
};
export const VARS = { // 이름: [설명, 단위, 절대 하한, 절대 상한]
  core: ['맨드릴 지름', 'mm', 1, 20], coat: ['양극 코팅 한 면 두께', 'µm', 20, 250], cFoil: ['알루미늄박 두께', 'µm', 6, 40], aFoil: ['구리박 두께', 'µm', 4, 30],
  sep: ['분리막 두께', 'µm', 5, 40], tC: ['양극 장력', 'N', .5, 40], tA: ['음극 장력', 'N', .5, 40], tS: ['분리막 1장 장력', 'N', .1, 15],
};
export const METRICS = { // 검사식에서 쓸 수 있는 값
  worst_foil_MPa: '맨드릴 제거 후 포일 원주응력의 최솟값. 음수면 눌림', al_min_MPa: '알루미늄박 최솟값', cu_min_MPa: '구리박 최솟값', sep_max_MPa: '분리막 최대 인장',
  hoop_min_MPa: '한 겹 평균 원주응력 최솟값', mid_kPa: '롤 중간 압력', mandrel_kPa: '맨드릴이 받는 압력', kept_first: '두 번째 겹에 남는 장력 비율(0~1)',
  core_mm: '맨드릴 지름', od_mm: '젤리롤 외경', gap_mm: '캔과의 한쪽 틈', length_mm: '평균 전극 길이', turns: '겹수', cathode_um: '양극 전체 두께', anode_um: '음극 전체 두께',
  coat_um: '양극 코팅 한 면 두께', al_um: '알루미늄박 두께', cu_um: '구리박 두께', sep_um: '분리막 두께',
  width_mm: '전극 폭', tC_in: '양극 장력, 가장 안쪽(N)', tC_out: '양극 장력, 가장 바깥쪽(N)', tC_min: '양극 장력 최소', tC_max: '양극 장력 최대', tA_min: '음극 장력 최소', tA_max: '음극 장력 최대', tS_min: '분리막 장력 최소', tS_max: '분리막 장력 최대',
};
export const TURN = { // 겹마다의 값. 검사 기준 코드가 m.turn.이름[겹]으로 읽는다. 0번이 가장 안쪽
  r_mm: '겹의 반경', P_wound_kPa: '감은 직후 층간 압력', P_freed_kPa: '맨드릴 제거 후 층간 압력', tC_N: '감을 때 양극 장력', tA_N: '감을 때 음극 장력', tS_N: '감을 때 분리막 1장 장력', al_MPa: '알루미늄박 응력', cu_MPa: '구리박 응력', hoop_MPa: '한 겹 평균 원주응력',
};
export const OBJECTIVES = {
  min_foil_compression: '포일이 덜 눌리게', min_mandrel_pressure: '맨드릴이 받는 압력을 낮게', max_mid_pressure: '롤을 더 단단하게(중간 압력 높게)', max_coating: '코팅을 두껍게(용량 크게)',
};
export const X = [0, .12, .45, 1]; // 장력 구간의 기준 위치(안쪽 0, 바깥쪽 1)
const lerp = (k, x) => { let i = 0; while (i < X.length - 2 && x > X[i + 1]) i++; return k[i] + (k[i + 1] - k[i]) * (x - X[i]) / (X[i + 1] - X[i]); };
const clamp = (x, [a, b]) => Math.min(b, Math.max(a, x));

// LLM이 정리한 문제를 검사하고 빈칸을 기본값으로 채운다. 물리적으로 말이 안 되는 값은 여기서 막는다.
export function normalize(raw) {
  const errs = [], fmt = String(raw.format);
  if (!PRESET[fmt]) throw new Error('셀 지름은 18, 21, 46 mm 가운데 하나여야 합니다.');
  if (!OBJECTIVES[raw.objective]) throw new Error('목표를 알 수 없습니다.');
  const p = { format: fmt, objective: raw.objective, length: raw.length_mm ?? null, fixed: {}, permit: structuredClone(PERMIT[fmt]), limits: [], assumptions: [...(raw.assumptions || [])], questions: raw.questions || [], summary: raw.summary || '' };
  if (p.length !== null && !(p.length >= 100 && p.length <= 20000)) errs.push(`합제 길이 ${p.length} mm는 100~20000 mm를 벗어납니다`);
  for (const { name, lo, hi } of raw.ranges || []) {
    const s = VARS[name]; if (!s) { errs.push(`모르는 변수 ${name}`); continue; }
    const base = p.permit[name] || [s[2], s[3]], a = lo ?? Math.min(base[0], hi), b = hi ?? Math.max(base[1], lo);
    if (!(a >= s[2] && b <= s[3] && a <= b)) { errs.push(`${s[0]} ${a}~${b} ${s[1]}는 허용 범위(${s[2]}~${s[3]})를 벗어납니다`); continue; }
    p.permit[name] = [a, b]; if (a === b) p.fixed[name] = a;
  }
  for (const l of raw.limits || []) { if (!(l.metric in METRICS) || !['<=', '>='].includes(l.op) || !Number.isFinite(l.value)) errs.push(`해석할 수 없는 한계 조건: ${l.metric}`); else p.limits.push(l); }
  if (errs.length) throw new Error(errs.join('. '));
  p.coatFixed = 'coat' in p.fixed;
  p.ref = refDesign(p);
  p.permit.coat ||= p.objective === 'max_coating' ? [p.ref.coat, VARS.coat[3]] : [p.ref.coat * .99, p.ref.coat * 1.1];
  p.assumptions.push(...p.ref.notes);
  return p;
}
// 겹수 n과 맨드릴 지름을 정하면 길이 식에서 나머지 하나(코팅 또는 맨드릴)가 정확히 정해진다. 길이는 mm.
export function geometry(p, d) {
  const q = PRESET[p.format], t0 = (d.cFoil + d.aFoil + 2 * d.sep) / 1e3, k = (2 + 2 * q.np) / 1e3, L = p.length && p.length / Math.PI;
  let { n, core, coat } = d, h;
  if (L && !p.coatFixed) { n = Math.round(n); h = (L - n * core) / (n * n); coat = (h - t0) / k; }
  else if (L) { n = Math.round(n); h = t0 + coat * k; core = (L - n * n * h) / n; }
  else { h = t0 + coat * k; n = Math.floor((q.roll - core) / 2 / h); }
  return { n, core, coat, h, od: core + 2 * n * h, length: Math.PI * (n * core + n * n * h), ok: h > t0 && coat > 5 && core > .5 && n >= 4 };
}
function refDesign(p) {
  const q = PRESET[p.format], pick = k => p.permit[k] ? clamp(q[k], p.permit[k]) : q[k], notes = [];
  const d = { core: pick('core'), coat: p.fixed.coat ?? q.coat, cFoil: pick('cFoil'), aFoil: pick('aFoil'), sep: pick('sep'), tf: Array(4).fill(pick('tC')), ratio: pick('tA') / pick('tC'), ts: Array(4).fill(pick('tS')), n: 0 };
  if (p.length) {
    let best = null;
    for (let n = 4; n < 250; n++) {
      const g = geometry(p, { ...d, n }); if (!g.ok || g.od > q.roll) continue;
      const miss = p.coatFixed ? Math.abs(g.core - clamp(g.core, p.permit.core)) * 10 + Math.abs(g.core - q.core) : Math.abs(g.coat - q.coat) + Math.max(0, q.roll - 1.2 - g.od) * 5;
      if (!best || miss < best.miss) best = { ...g, miss };
    }
    if (!best) throw new Error(`전극 길이 ${p.length} mm는 ${p.format} mm 셀에 들어가지 않습니다`);
    if (p.coatFixed && Math.abs(best.core - clamp(best.core, p.permit.core)) > .01) throw new Error(`길이 ${p.length} mm와 코팅 ${d.coat} µm를 함께 고정하면 맨드릴이 ${best.core.toFixed(1)} mm가 되어 허용 범위를 벗어납니다`);
    Object.assign(d, { n: best.n, core: best.core, coat: best.coat });
    if (Math.abs(best.coat / q.coat - 1) > .03) notes.push(`이 길이를 넣으려면 양극 코팅 한 면이 ${best.coat.toFixed(1)} µm여야 합니다(기본 ${q.coat} µm)`);
  } else d.n = geometry(p, d).n;
  return { ...d, notes };
}

export const NOMINAL = { soft: 1, eC: 1, eA: 1, eS: 1 }; // soft: 저압 눌림 강성 배율, e*: 장력 오차 배율
export function evaluate(p, d, s = NOMINAL, K = 12) {
  const q = PRESET[p.format], g = geometry(p, d);
  if (!g.ok) return null;
  const v = { ...MAT, width: q.width, cA: MAT.cA * s.soft, aA: MAT.aA * s.soft, sA: MAT.sA * s.soft, cFoil: d.cFoil, cCoat: g.coat, aFoil: d.aFoil, aCoat: g.coat * q.np, sep: d.sep, core: g.core, roll: g.od + 1e-6, tC: 1, tA: 1, tS: 1 };
  const c = buildCell(v), w = q.width / 1e3, f = x => ({ c: lerp(d.tf, x) * s.eC / w, a: lerp(d.tf, x) * d.ratio * s.eA / w, s: lerp(d.ts, x) * s.eS / w });
  let o; try { o = windRoll({ ...c, Ec: 280e9, nu: 0, loss: true, K, tension: x => { const t = f(x); return (t.c + t.a + 2 * t.s) / c.h; } }); } catch { return null; }
  let al = 1e9, cu = 1e9, sep = -1e9, hoop = 1e9; const turn = Object.fromEntries(Object.keys(TURN).map(k => [k, []]));
  for (let j = 0; j < o.n; j++) {
    const t = f(j / (o.n - 1)); let S = 0; for (let i = j * K; i < (j + 1) * K; i++) S += o.freed.S[i] / K;
    const de = (S - o.T0[j]) / o.Et, A = v.eAl * 1e3 * (t.c / c.webs.c.k + de), C = v.eCu * 1e3 * (t.a / c.webs.a.k + de), Z = v.eSep * 1e3 * (t.s / c.webs.s.k + de);
    al = Math.min(al, A); cu = Math.min(cu, C); sep = Math.max(sep, Z); hoop = Math.min(hoop, S / 1e6);
    const put = { r_mm: (o.rc + (j + .5) * o.h) * 1e3, P_wound_kPa: o.wound.P[j * K + (K >> 1)] / 1e3, P_freed_kPa: o.freed.P[j * K + (K >> 1)] / 1e3, tC_N: t.c * w, tA_N: t.a * w, tS_N: t.s * w, al_MPa: A, cu_MPa: C, hoop_MPa: S / 1e6 }; for (const k in put) turn[k].push(put[k]);
  }
  const R = d.ratio, m = {
    worst_foil_MPa: Math.min(al, cu), al_min_MPa: al, cu_min_MPa: cu, sep_max_MPa: sep, hoop_min_MPa: hoop, mid_kPa: o.freed.P[o.N >> 1] / 1e3, mandrel_kPa: o.wound.P[0] / 1e3, kept_first: o.WIT[1] / o.T0[1],
    core_mm: g.core, od_mm: o.ro * 2e3, gap_mm: q.can / 2 - q.wall - o.ro * 1e3, length_mm: g.length, turns: o.n, cathode_um: d.cFoil + 2 * g.coat, anode_um: d.aFoil + 2 * g.coat * q.np, coat_um: g.coat, al_um: d.cFoil, cu_um: d.aFoil, sep_um: d.sep, width_mm: q.width,
    tC_in: d.tf[0], tC_out: d.tf[3], tC_min: Math.min(...d.tf), tC_max: Math.max(...d.tf), tA_min: Math.min(...d.tf) * R, tA_max: Math.max(...d.tf) * R, tS_min: Math.min(...d.ts), tS_max: Math.max(...d.ts),
  };
  if (!Object.values(m).every(Number.isFinite) || o.unconverged) return null;
  m.turn = turn;
  return m;
}
// 기준 설계보다 얼마나 나아졌는지. 0이면 같고 0.4면 40% 개선.
export function gain(p, m, ref) {
  if (p.objective === 'min_foil_compression') return (m.worst_foil_MPa - ref.worst_foil_MPa) / Math.max(1, Math.abs(ref.worst_foil_MPa));
  if (p.objective === 'min_mandrel_pressure') return 1 - m.mandrel_kPa / ref.mandrel_kPa;
  if (p.objective === 'max_mid_pressure') return m.mid_kPa / ref.mid_kPa - 1;
  return m.coat_um / ref.coat_um - 1;
}
const over = (x, hi) => Math.max(0, (x - hi) / Math.max(Math.abs(hi), 1e-6)), under = (x, lo) => Math.max(0, (lo - x) / Math.max(Math.abs(lo), 1e-6));
export function baseChecks(p) {
  const q = PRESET[p.format], P = p.permit, list = [
    { name: '젤리롤이 캔에 들어감', v: m => over(m.od_mm, q.roll) * 20 },
    { name: '캔을 충분히 채움', v: m => under(m.od_mm, q.roll - 1.2) * 20 },
    { name: '맨드릴 지름 범위', v: m => over(m.core_mm, P.core[1]) + under(m.core_mm, P.core[0]) },
    { name: '코팅 두께 유지', v: m => over(m.coat_um, P.coat[1]) + under(m.coat_um, P.coat[0]) },
    { name: '양극 장력 범위', v: m => over(m.tC_max, P.tC[1]) + under(m.tC_min, P.tC[0]) },
    { name: '음극 장력 범위', v: m => over(m.tA_max, P.tA[1]) + under(m.tA_min, P.tA[0]) },
    { name: '분리막 장력 범위', v: m => over(m.tS_max, P.tS[1]) + under(m.tS_min, P.tS[0]) },
  ];
  if (p.objective !== 'min_mandrel_pressure' || !p.limits.some(l => l.metric === 'mid_kPa')) list.push({ name: '롤이 헐거워지지 않음', v: (m, ref) => under(m.mid_kPa, ref.mid_kPa * .995) });
  for (const l of p.limits) list.push({ name: `요구 조건: ${METRICS[l.metric]} ${l.op} ${l.value}`, v: m => l.op === '<=' ? over(m[l.metric], l.value) : under(m[l.metric], l.value) });
  return list;
}
