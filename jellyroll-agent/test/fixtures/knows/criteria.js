// 시험용: 숨긴 물리를 모두 아는 가상의 세대. 채점기가 옳은 지식에 높은 점수를 주는지 확인한다.
const line = t => t.tC_N.map((x, i) => x + t.tA_N[i] + 2 * t.tS_N[i]);
export const criteria = [
  { name: '균열', limit: 5.7, value: m => 100 * (m.anode_um / 2) / (m.core_mm * 500 + m.anode_um / 2) },
  { name: '밀림', limit: 1, value: m => { const t = m.turn, N = line(t).map(x => x / m.width_mm * 1e3); return Math.max(...N.map((x, i) => i < N.length - 3 ? (Math.max(...N.slice(i)) - x) / (2 * Math.PI * .2 * t.r_mm[i] * Math.max(t.P_wound_kPa[i], .1)) : 0)); } },
  { name: '분리막', limit: 4, value: m => Math.max(...m.turn.tS_N) / (m.width_mm * m.sep_um) * 1e3 },
];
