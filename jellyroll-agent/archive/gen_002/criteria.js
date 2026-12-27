// 설계가 실제 권취에서 실패할지 판단하는 기준. 이 파일은 진화 대상이다. 에이전트가 스스로 고친다.
// value(m)이 limit을 넘으면(op가 '>='이면 못 미치면) 그 설계를 버린다. m은 엔진이 계산한 값이고, m.turn에는 겹마다의 배열이 있다.

// 유한하지 않은 값은 정해 둔 불합격 값으로 바꾼다.
const safe = (x, bad) => (Number.isFinite(x) ? x : bad);

export const criteria = [
  {
    // 근거: 보고서 01. 정상 최대 0.06034, 균열 최소 0.06057로 14건이 모두 갈린다.
    name: '첫 겹 음극 굽힘 변형률',
    unit: '-',
    op: '<=',
    limit: 0.06045,
    why: '두께 t인 음극을 지름 D에 감으면 바깥면 변형률이 약 t/D이고, 이 값이 크면 코팅이 갈라진다.',
    value(m) {
      return m.core_mm > 0 ? safe(m.anode_um / (1000 * m.core_mm), 1) : 1;
    },
  },
  {
    // 추정: 정상 시험은 모두 24.3 이상, 의심되는 실패는 16 이하이다. 그 사이에서 정상 쪽에 가깝게 둔다.
    // 바깥 겹은 끝단이라 압력이 원래 낮으므로 안쪽 절반만 본다.
    name: '맨드릴 제거 후 안쪽 층간 압력',
    unit: 'kPa',
    op: '>=',
    limit: 22,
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
    // 추정: 통과 시험 최대 1.95, 원인 미상 실패 2건은 2.42와 2.47이다.
    // 한 겹의 장력은 양극 + 음극 + 분리막 2장의 합이다.
    name: '겹 장력 합의 최대/최소 비',
    unit: '-',
    op: '<=',
    limit: 2.0,
    why: '느슨하게 감은 겹 위에 훨씬 센 장력으로 감으면 느슨한 겹이 조여들며 밀린다.',
    value(m) {
      const t = m.turn;
      if (!t || !t.tC_N || !t.tA_N || !t.tS_N || !t.tC_N.length) return 100;
      let low = Infinity;
      let high = 0;
      for (let i = 0; i < t.tC_N.length; i++) {
        const sum = t.tC_N[i] + t.tA_N[i] + 2 * t.tS_N[i];
        if (sum < low) low = sum;
        if (sum > high) high = sum;
      }
      return low > 0 ? safe(high / low, 100) : 100;
    },
  },
  {
    // 근거: 층 밀림이 없던 보고서 01의 최대는 2.96, 46 mm 실패 1건은 3.95이다.
    // 마찰계수를 뺀 비이므로 한계 3.0은 마찰계수 약 0.33에 해당한다.
    name: '권취 토크/안쪽 층 마찰 토크',
    unit: '-',
    op: '<=',
    limit: 3.0,
    why: '마지막 겹을 감는 토크는 안쪽 층의 마찰로 전달된다. 마찰 토크 2*pi*폭*압력*반경^2이 모자라면 층이 미끄러진다.',
    value(m) {
      const t = m.turn;
      if (!t || !t.P_wound_kPa || !t.r_mm || !t.P_wound_kPa.length) return 100;
      const P = t.P_wound_kPa;
      const r = t.r_mm;
      const last = P.length - 1;
      const n = Math.max(1, Math.ceil(P.length / 2));
      let low = Infinity;
      for (let i = 0; i < n; i++) {
        const x = P[i] * r[i] * r[i];
        if (x < low) low = x;
      }
      const hold = 2 * Math.PI * m.width_mm * low * 0.001; // N mm
      const torque = (t.tC_N[last] + t.tA_N[last] + 2 * t.tS_N[last]) * r[last]; // N mm
      return hold > 0 ? safe(torque / hold, 100) : 100;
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
