// 잠긴 채점 기준. 에이전트에게는 보이지 않는 "실제 권취" 역할이다.
// 실측이 없어 공학적으로 그럴듯하게 정한 가상의 실패 조건이며, 기준값은 실제 재료의 값이 아니다.
const line = t => t.tC_N.map((x, i) => x + t.tA_N[i] + 2 * t.tS_N[i]);
export const MODES = {
  crack: { name: '전극 균열', see: '맨드릴 쪽 첫 겹 음극 코팅에 균열', value: m => 100 * (m.anode_um / 2) / (m.core_mm * 500 + m.anode_um / 2), limit: 5.7 },
  slip: { name: '층 밀림', see: '나중에 감긴 바깥 겹이 안쪽 겹을 조이며 층이 밀림', limit: 1,
    turns: m => { const t = m.turn, N = line(t).map(x => x / m.width_mm * 1e3); return N.map((x, i) => i < N.length - 3 ? (Math.max(...N.slice(i)) - x) / (2 * Math.PI * .2 * t.r_mm[i] * Math.max(t.P_wound_kPa[i], .1)) : 0); }, value: m => Math.max(...MODES.slip.turns(m)) },
  separator: { name: '분리막 손상', see: '분리막이 늘어나 기공이 닫힘(통기도 불량)', value: m => Math.max(...m.turn.tS_N) / (m.width_mm * m.sep_um) * 1e3, limit: 4 },
};
export function trial(m) {
  const out = {};
  for (const k in MODES) { const M = MODES[k], x = M.value(m), fail = x > M.limit; out[k] = { fail, x }; if (fail && M.turns) { const bad = M.turns(m).map((v, i) => v > M.limit ? i + 1 : 0).filter(Boolean); out[k].where = `${bad[0]}~${bad.at(-1)}겹`; } }
  return out;
}
export const failed = m => Object.values(trial(m)).some(r => r.fail);
