// 진화 고리: 부모 선택, 자기 수정, 채점, 보관. 다윈 괴델 머신 논문의 순서를 따르며 이 절차는 진화하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, FILES, unsafe } from '../src/sandbox.js';
import { grade, failureLog } from './grade.js';
import { readReport, readAll, files, hash, INBOX } from './reports.js';

export const GOOD = .95; // 이 점수를 넘으면 더 고치지 않는다
export function archive(dir = path.join(ROOT, 'archive')) {
  const at = f => path.join(dir, f), genDir = id => at(`gen_${String(id).padStart(3, '0')}`);
  const save = s => { fs.writeFileSync(at('archive.json.tmp'), JSON.stringify(s, null, 1) + '\n'); fs.renameSync(at('archive.json.tmp'), at('archive.json')); };
  const load = () => { try { return JSON.parse(fs.readFileSync(at('archive.json'), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; return { active: 0, reports: [], gens: [{ id: 0, parent: null, note: '처음 에이전트. 엔진 밖의 실패를 모른다', at: new Date().toISOString(), reports: [] }], dropped: [] }; } };
  const read = id => Object.fromEntries(FILES.map(f => [f, fs.readFileSync(path.join(genDir(id), f), 'utf8')]));
  return { dir, at, genDir, save, load, read, activeDir: () => genDir(load().active),
    approve(id) { const s = load(), g = s.gens.find(x => x.id === id); if (!g) throw new Error(`${id}세대는 보관소에 없습니다`); if (unsafe(genDir(id))) throw new Error('이 세대의 코드는 안전 검사를 통과하지 못합니다'); s.active = id; s.approvedAt = new Date().toISOString(); save(s); return g; } };
}
const alpha = g => g.scores?.alpha ?? 0;
export const bestOf = s => s.gens.reduce((a, b) => alpha(b) > alpha(a) || (alpha(b) === alpha(a) && spot(b) > spot(a)) ? b : a);
const spot = g => ((g.scores?.spot.failures ?? 0) + (g.scores?.spot.passes ?? 0)) / 2;
// 논문 부록 C.2: 점수가 높을수록, 자식이 적을수록 잘 뽑힌다. 점수가 낮아도 확률은 0이 아니다.
export function parentWeights(s) { const w = s.gens.map(g => 1 / (1 + Math.exp(-10 * (alpha(g) - .5))) / (1 + s.gens.filter(c => c.parent === g.id).length)), sum = w.reduce((a, b) => a + b, 0); return w.map(x => x / sum); }
export function pickParent(s, r = Math.random()) { const w = parentWeights(s); let i = 0; while (i < w.length - 1 && (r -= w[i]) > 0) i++; return s.gens[i]; }
export const newReports = s => files(INBOX).filter(f => !s.reports.some(r => r.hash === hash(f)));

export async function evolve({ arc = archive(), improver, tries = 3, reports, random = Math.random, emit = () => {}, stopped = () => false }) {
  const s = arc.load(); reports ||= await readAll();
  for (const f of newReports(s)) { const r = await readReport(f); s.reports.push({ name: r.name, hash: hash(f), at: new Date().toISOString(), trials: r.trials.length }); emit('report', { name: r.name, trials: r.trials.length, skipped: r.skipped }); }
  if (!reports.length) throw new Error('시험보고서 폴더에 보고서가 없습니다');
  if (!s.gens[0].scores) { emit('status', { text: '0세대를 채점하는 중' }); s.gens[0].scores = slim(await grade(arc.genDir(0))); }
  arc.save(s); let dropped = null; const born = [];
  for (let t = 1; t <= tries && !stopped(); t++) {
    if (alpha(bestOf(s)) >= GOOD) { emit('status', { text: '이미 충분히 좋은 세대가 있습니다' }); break; }
    const parent = pickParent(s, random()); emit('status', { try: t, tries, text: `${parent.id}세대를 부모로 골라 실패를 분석하는 중` });
    const log = await failureLog(arc.genDir(parent.id), await grade(arc.genDir(parent.id), { only: ['visible', 'hidden'] }), reports), usd = improver.usage?.usd ?? 0;
    emit('status', { try: t, tries, text: `Claude가 ${parent.id}세대의 코드를 고치는 중` });
    const c = await improver.run({ files: arc.read(parent.id), log, reports, dropped }), id = Math.max(...s.gens.map(g => g.id), ...s.dropped.map(d => d.id), 0) + 1, dir = arc.genDir(id), cost = +((improver.usage?.usd ?? 0) - usd).toFixed(3);
    fs.mkdirSync(dir, { recursive: true }); for (const [f, text] of [['criteria.js', c.criteria_js], ['policy.js', c.policy_js], ['improver.md', c.improver_md]]) fs.writeFileSync(path.join(dir, f), text.trimEnd() + '\n');
    emit('status', { try: t, tries, text: `${id}세대를 채점하는 중` });
    let scores; dropped = unsafe(dir); if (!dropped) try { scores = await grade(dir); if (scores.answers.every(a => a.reason === 'error')) dropped = scores.answers[0].error; } catch (e) { dropped = e.message; }
    if (dropped) { s.dropped.push({ id, parent: parent.id, reason: dropped, at: new Date().toISOString() }); arc.save(s); fs.rmSync(dir, { recursive: true, force: true }); emit('dropped', { id, reason: dropped }); continue; }
    const g = { id, parent: parent.id, note: c.note.slice(0, 120), analysis: c.analysis.slice(0, 1500), at: new Date().toISOString(), reports: reports.map(r => r.name), usd: cost, scores: slim(scores) };
    s.gens.push(g); arc.save(s); born.push(id); emit('born', { gen: g, parentAlpha: alpha(parent) });
  }
  return { state: s, born, best: bestOf(s) };
}
const slim = g => ({ alpha: +g.alpha.toFixed(3), visible: +g.visible.toFixed(3), hidden: +g.hidden.toFixed(3), exam: +g.exam.toFixed(3), spot: g.spot, answers: g.answers.map(({ id, group, score, reason, bad }) => ({ id, group, score, reason, bad: bad?.map(b => b.mode) })) });
