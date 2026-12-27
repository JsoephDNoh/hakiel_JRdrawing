// 설계가 실제 권취에서 실패할지 판단하는 기준. 이 파일은 진화 대상이다. 에이전트가 스스로 고친다.
// value(m)이 limit을 넘으면(op가 '>='이면 못 미치면) 그 설계를 버린다. m은 엔진이 계산한 값이고, m.turn에는 겹마다의 배열이 있다.

// 유한하지 않은 값은 정해 둔 불합격 값으로 바꾼다.
const safe = (x, bad) => (Number.isFinite(x) ? x : bad);

export const criteria = [
  {
    // 근거: 보고서 01. 정상 최대 0.06034, 균열 최소 0.06057로 14건이 모두 갈린다.
    // 음극 코팅 두께만 쓰면 01-06(정상)과 01-08(균열)이 뒤집히므로 구리박을 포함한 전체 두께를 쓴다.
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
    // 근거: 보고서 02와 21 mm 실패. 밀린 겹의 최소 0.2015, 버틴 겹의 최대 0.1994.
    // 마찰계수 약 0.2에 해당한다. 압력은 맨드릴 제거 후가 아니라 감은 직후 값을 써야 갈린다.
    name: '겹별 장력 차이/마찰력',
    unit: '-',
    op: '<=',
    limit: 0.198,
    why: '나중에 더 세게 감긴 겹이 안쪽 겹을 조인다. 장력 차이가 마찰계수 x 압력 x 2*pi*반경*폭을 넘으면 층이 밀린다.',
    value(m) {
      const t = m.turn;
      if (!t || !t.tC_N || !t.tA_N || !t.tS_N || !t.P_wound_kPa || !t.r_mm) return 100;
      const n = t.tC_N.length;
      if (!n) return 100;
      const k = 2 * Math.PI * m.width_mm * 0.001; // kPa x mm x mm -> N
      let later = -Infinity; // 이 겹보다 나중에 감긴 겹들의 최대 장력
      let worst = 0;
      for (let i = n - 1; i >= 0; i--) {
        const sum = t.tC_N[i] + t.tA_N[i] + 2 * t.tS_N[i]; // 한 겹의 장력 합
        const extra = later - sum;
        if (extra > 0) {
          const hold = k * t.r_mm[i] * t.P_wound_kPa[i];
          const x = hold > 0 ? extra / hold : 100;
          if (!(x <= worst)) worst = x;
        }
        if (sum > later) later = sum;
      }
      return Math.min(100, safe(worst, 100));
    },
  },
  {
    // 안전 하한이며 실패 근거는 없다. 정상은 10.51(02-03)까지 확인했다.
    // 02-14는 9.43이었고 2겹만 밀렸을 뿐 첫 겹이 풀렸다는 보고는 없어 9.4로 둔다.
    // 바깥 겹은 끝단이라 압력이 원래 낮으므로 안쪽 절반만 본다.
    name: '맨드릴 제거 후 안쪽 층간 압력',
    unit: 'kPa',
    op: '>=',
    limit: 9.4,
    why: '맨드릴을 뺀 뒤 안쪽 압력이 사라지면 층이 서로 떨어져 풀린다.',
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
    // 근거: 보고서 03. 정상 최대 3.017(03-06), 손상 최소 4.041(03-03)로 16건이 모두 갈린다.
    // 그 사이는 시험이 없어 실제 한계를 모른다. 확인된 정상 쪽에 붙여 둔다.
    name: '분리막 권취 응력',
    unit: 'MPa',
    op: '<=',
    limit: 3.05,
    why: '분리막은 무른 고분자라 장력/(두께x폭)이 항복 수준을 넘으면 늘어나 기공이 닫힌다.',
    value(m) {
      const area = m.sep_um * m.width_mm; // um x mm
      if (!(area > 0)) return 1000;
      const wound = (1000 * m.tS_max) / area;
      return safe(Math.max(wound, m.sep_max_MPa), 1000);
    },
  },
];
