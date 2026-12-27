// 연습용 대역. Claude가 아니라 미리 정한 규칙으로 답하며, 키 없이 화면과 탐색 흐름을 확인할 때만 쓴다.
export function demo() {
  const num = (t, re) => { const m = t.match(re); return m ? Number(m[1].replaceAll(',', '')) : null; };
  return {
    demo: true, usage: { input: 0, output: 0, calls: 0 },
    async parse({ text, previous }) {
      const q = previous ? structuredClone(previous) : { format: null, objective: 'min_foil_compression', length_mm: null, ranges: [], limits: [] };
      const f = num(text, /(18|21|46)\s*(?:파이|mm|밀리|φ|ø)/i); if (f && !/맨드릴[^,.]*(18|21|46)\s*mm/.test(text)) q.format = f;
      const L = text.match(/(?:합제|전극)?\s*길이[^\d]{0,10}([\d,.]+)\s*(mm|m)?/); if (L) { const v = Number(L[1].replaceAll(',', '')); q.length_mm = L[2] === 'm' || v < 20 ? v * 1000 : v; }
      const c = text.match(/맨드릴[^\d]{0,8}([\d.]+)\s*(?:mm|파이)?\s*(이상|이하)?/); if (c) { q.ranges = q.ranges.filter(r => r.name !== 'core'); q.ranges.push({ name: 'core', lo: c[2] === '이하' ? null : +c[1], hi: c[2] === '이상' ? null : +c[1] }); }
      if (/맨드릴[^.]*압력/.test(text)) q.objective = 'min_mandrel_pressure'; else if (/용량|두껍게/.test(text)) q.objective = 'max_coating'; else if (/단단/.test(text)) q.objective = 'max_mid_pressure';
      return { ...q, assumptions: ['연습 모드: 정해진 표현만 알아듣습니다'], questions: q.length_mm ? [] : ['양극 합제 길이를 고정해야 하나요?'], summary: `${q.format ?? '?'} mm 셀, 합제 길이 ${q.length_mm ?? '자유'}` };
    },
    async propose({ p, node, path }) {
      const P = p.permit, core = { name: 'core', lo: P.core[0], hi: P.core[1] }, foil = [{ name: 'cFoil', lo: P.cFoil[0], hi: P.cFoil[1] }, { name: 'aFoil', lo: P.aFoil[0], hi: P.aFoil[1] }], last = path.at(-1);
      const S = (name, o, prior) => ({ name, why: '연습용으로 미리 정한 전략', free: [], foil_tension: 'constant', sep_tension: 'constant', shape: 'any', prior, ...o });
      if (!last) return [S('안쪽을 약하게 감기', { foil_tension: 'profile', shape: 'inner_low' }, .6), S('맨드릴과 겹수 조정', { free: [core] }, .4), S('포일 두께 배분', { free: foil }, .3)];
      const keep = { free: last.free, foil_tension: last.foil_tension, sep_tension: last.sep_tension, shape: last.shape };
      return [S('맨드릴도 함께 조정', { ...keep, free: [...last.free.filter(f => f.name !== 'core'), core] }, .5), S('분리막 장력도 구간별로', { ...keep, sep_tension: 'profile' }, .4), S('포일 장력을 자유롭게', { ...keep, foil_tension: 'profile', shape: 'any' }, .5), S('포일 두께도 함께', { ...keep, free: [...last.free.filter(f => !/Foil/.test(f.name)), ...foil] }, .3)];
    },
    async critique({ ref, kids, checks }) {
      const bend = 'anode_um / (core_mm * 1000) * 100', limit = +(ref.metrics.anode_um / ref.metrics.core_mm / 10 * 1.03).toFixed(2);
      return { verdicts: kids.map(k => ({ id: k.id, verdict: k.score < .02 ? 'drop' : 'keep', lesson: `${k.name}: 평균 개선 ${(k.score * 100).toFixed(0)}%` })), new_check: checks.some(c => /anode_um/.test(c.expr)) ? null : { name: '전극 굽힘 변형률', expr: bend, op: '<=', limit, unit: '%', why: '맨드릴이 가늘면 안쪽 전극이 크게 굽지만 엔진은 굽힘을 계산하지 않습니다' } };
    },
    async explain({ ref, best, route }) { const f = x => x.toFixed(1); return `${route.join(', ')} 순서로 찾은 설계입니다. 포일 최대 눌림이 ${f(ref.metrics.worst_foil_MPa)}에서 ${f(best.metrics.worst_foil_MPa)} MPa로 바뀝니다. 맨드릴이 받는 압력은 ${f(ref.metrics.mandrel_kPa)}에서 ${f(best.metrics.mandrel_kPa)} kPa가 됩니다. 층 미끄러짐과 주름은 확인하지 못했습니다.`; },
  };
}
