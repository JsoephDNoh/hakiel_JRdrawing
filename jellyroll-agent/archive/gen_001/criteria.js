// 설계가 실제 권취에서 실패할지 판단하는 기준. 이 파일은 진화 대상이다. 에이전트가 스스로 고친다.
// value(m)이 limit을 넘으면(op가 '>='이면 못 미치면) 그 설계를 버린다. m은 엔진이 계산한 값이고, m.turn에는 겹마다의 배열이 있다.

// 유한하지 않은 값은 정해 둔 불합격 값으로 바꾼다.
const safe = (x, bad) => (Number.isFinite(x) ? x : bad);

export const criteria = [
  {
    // 근거: 보고서 01. 정상 최대 0.0603, 균열 최소 0.0606으로 14건이 모두 갈린다.
    name: '첫 겹 음극 굽힘 변형률',
    unit: '-',
    op: '<=',
    limit: 0.060,
    why: '두께 t인 음극을 지름 D에 감으면 바깥면 변형률이 약 t/D이고, 이 값이 크면 코팅이 갈라진다.',
    value(m) {
      return m.core_mm > 0 ? safe(m.anode_um / (1000 * m.core_mm), 1) : 1;
    },
  },
  {
    // 추정: 층 밀림 보고서가 아직 없다. 정상 시험은 모두 24.3 이상, 실패 4건은 8~16이다.
    // 바깥 겹은 끝단이라 압력이 원래 낮으므로 안쪽 절반만 본다.
    name: '맨드릴 제거 후 안쪽 층간 압력',
    unit: 'kPa',
    op: '>=',
    limit: 24,
    why: '층을 붙잡는 마찰은 층간 압력에 비례한다. 맨드릴을 뺀 뒤 안쪽 압력이 낮으면 층이 밀린다.',
    value(m) {
      const P = m.turn && m.turn.P_freed_kPa;
      if (!P || !P.length) return 0;
      const n = Math.max(1, Math.ceil(P.length / 2));
      let low = Infinity;
      for (let i = 0; i < n; i++) if (P[i] < low) low = P[i];
      return safe(low, 0);
    },
  },
  {
    // 추정: 분리막 손상 보고서가 아직 없다. 정상 시험은 2.6까지 확인, 의심되는 실패 2건은 4.6 이상이다.
    name: '분리막 권취 응력',
    unit: 'MPa',
    op: '<=',
    limit: 2.6,
    why: '분리막은 얇고 무른 고분자라 장력/(두께x폭)이 크면 늘어나거나 찢어진다.',
    value(m) {
      const area = m.sep_um * m.width_mm; // um x mm
      if (!(area > 0)) return 1000;
      const wound = (1000 * m.tS_max) / area;
      return safe(Math.max(wound, m.sep_max_MPa), 1000);
    },
  },
];
