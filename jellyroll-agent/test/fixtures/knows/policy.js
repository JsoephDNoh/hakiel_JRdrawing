// 탐색 방침. 이 파일은 진화 대상이다. 에이전트가 스스로 고친다.
export const policy = {
  explore: 0.35, // 트리에서 덜 가 본 가지를 고르는 정도
  margin: 0,     // 기준값보다 얼마나 여유를 둘지. 0.05면 5%
};
// 문제 p를 풀 때 엔진이 시도할 전략(최대 3개). 계산량은 정해져 있어 전략이 많을수록 하나에 쓰는 양이 준다.
export function plan(p) {
  const free = ['core', 'cFoil', 'aFoil', 'sep', 'coat'].filter(k => !(k in p.fixed)).map(k => ({ name: k, lo: p.permit[k][0], hi: p.permit[k][1] }));
  return [{ name: '모든 변수를 함께', free, foil_tension: 'profile', sep_tension: 'profile', shape: 'any' }];
}
