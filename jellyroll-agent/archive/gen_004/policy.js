// 탐색 방침. 이 파일은 진화 대상이다. 에이전트가 스스로 고친다.
export const policy = {
  explore: 0.35, // 트리에서 덜 가 본 가지를 고르는 정도
  margin: 0.005, // 한계값을 이미 정상 쪽에 두었으므로 여유는 0.5%만 둔다
};

// 균열 한계: 음극 전체 두께(um) <= 60.6 x 맨드릴 지름(mm). criteria.js의 0.06045보다 조금 느슨하게 둔다.
const CRACK = 60.6;
// 음극 코팅 두 면의 합 / 양극 코팅 한 면. 보고서에서 3.14~3.24이고, 가능한 설계를 자르지 않게 작은 값을 쓴다.
const ANODE_PER_COAT = 3.1;

// 변수의 [하한, 상한]. 고정된 변수는 그 값 하나로 본다.
function rangeOf(p, k) {
  const fixed = p.fixed || {};
  if (k in fixed) return [Number(fixed[k]), Number(fixed[k])];
  const r = p.permit && p.permit[k];
  return r ? [r[0], r[1]] : [NaN, NaN];
}

// 어떤 조합으로도 첫 겹이 갈라지는 맨드릴과 코팅 범위를 미리 뺀다.
function freeVars(p) {
  const fixed = p.fixed || {};
  const core = rangeOf(p, 'core');
  const coat = rangeOf(p, 'coat');
  const foil = rangeOf(p, 'aFoil');
  const coreNeed = (ANODE_PER_COAT * coat[0] + foil[0]) / CRACK; // 가장 얇은 음극도 이보다 가는 맨드릴에서는 갈라진다
  const coatMost = (CRACK * core[1] - foil[0]) / ANODE_PER_COAT; // 가장 굵은 맨드릴에서도 이보다 두꺼우면 갈라진다
  return ['core', 'cFoil', 'aFoil', 'sep', 'coat'].filter(k => !(k in fixed)).map(k => {
    let lo = p.permit[k][0];
    let hi = p.permit[k][1];
    // 비교가 거짓이면(값이 없거나 범위 밖이면) 허용 범위를 그대로 쓴다.
    if (k === 'core' && coreNeed > lo && coreNeed < hi) lo = coreNeed;
    if (k === 'coat' && coatMost > lo && coatMost < hi) hi = coatMost;
    return { name: k, lo, hi };
  });
}

// 문제 p를 풀 때 엔진이 시도할 전략(최대 3개). 계산량은 정해져 있어 전략이 많을수록 하나에 쓰는 양이 준다.
// 분리막 장력은 응력 한계 때문에 바꿀 폭이 좁다. 일정하게 두고 계산량을 포일 장력과 치수에 쓴다.
export function plan(p) {
  const free = freeVars(p);
  const both = { name: '치수와 포일 장력 분포를 함께', free, foil_tension: 'profile', sep_tension: 'constant', shape: 'any' };
  const flat = { name: '일정 장력으로 치수에 집중', free, foil_tension: 'constant', sep_tension: 'constant', shape: 'any' };
  // 코팅 최대화는 치수가 답을 정한다. 일정 장력은 층이 거의 밀리지 않아 통과하는 설계를 찾기 쉽다.
  if (p.objective === 'max_coating') return [flat, both];
  // 중간 압력은 전체 장력이 클수록 높다. 변수가 적은 일정 장력도 함께 찾는다.
  if (p.objective === 'max_mid_pressure') return [both, flat];
  // 맨드릴 압력은 안쪽 겹 장력이 좌우하므로 안쪽이 약한 분포만 찾는다.
  if (p.objective === 'min_mandrel_pressure') return [{ ...both, name: '안쪽을 약하게 감는 분포', shape: 'inner_low' }];
  return [both];
}
