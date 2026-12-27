// 탐색 방침. 이 파일은 진화 대상이다. 에이전트가 스스로 고친다.
export const policy = {
  explore: 0.35, // 트리에서 덜 가 본 가지를 고르는 정도
  margin: 0.005, // 한계값을 이미 정상 쪽에 두었으므로 여유는 0.5%만 둔다
};
// 문제 p를 풀 때 엔진이 시도할 전략(최대 3개). 계산량은 정해져 있어 전략이 많을수록 하나에 쓰는 양이 준다.
// 분리막 장력은 응력 한계 때문에 바꿀 폭이 좁다. 일정하게 두고 계산량을 포일 장력과 치수에 쓴다.
export function plan(p) {
  const free = ['core', 'cFoil', 'aFoil', 'sep', 'coat'].filter(k => !(k in p.fixed)).map(k => ({ name: k, lo: p.permit[k][0], hi: p.permit[k][1] }));
  return [{ name: '치수와 포일 장력 분포를 함께', free, foil_tension: 'profile', sep_tension: 'constant', shape: 'any' }];
}
