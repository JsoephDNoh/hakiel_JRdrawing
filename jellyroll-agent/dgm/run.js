// 진화를 손으로 돌리는 명령
//   node dgm/run.js status          지금까지의 세대와 점수
//   node dgm/run.js evolve [횟수]    시험보고서 폴더의 보고서로 진화한다 (Claude 사용)
//   node dgm/run.js approve 세대     그 세대를 운영에 쓴다
//   node dgm/run.js scenario [횟수]  대기 폴더의 보고서를 하나씩 넣으며 진화하는 시나리오 (Claude 사용)
//   node dgm/run.js reset           0세대로 되돌린다. 이전 기록은 백업 폴더로 옮긴다
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../src/sandbox.js';
import { lockedFilesChanged } from '../src/evolve.js';
import { archive, evolve, bestOf, parentWeights, newReports } from './loop.js';
import { improver } from './improve.js';
import { findClaude } from '../src/headless.js';
import { files, INBOX, WAITING } from './reports.js';

const [cmd = 'status', arg] = process.argv.slice(2).filter(a => !a.startsWith('--')), arc = archive(), p = x => (x * 100).toFixed(0).padStart(3) + '%';
const changed = lockedFilesChanged(); if (changed.length) { console.error('잠긴 파일이 바뀌어 멈춥니다:', changed.join(', ')); process.exit(1); }
const table = s => { const w = parentWeights(s), b = bestOf(s); console.log('세대  부모  고르는 점수(보이는/숨긴)  마지막 시험  실패를 실패로  정상을 정상으로  다음 부모 확률  한 줄 설명'); s.gens.forEach((g, i) => { const q = g.scores; console.log(`${String(g.id).padStart(3)}   ${g.parent ?? '-'}     ${q ? `${p(q.alpha)} (${p(q.visible)}/${p(q.hidden)})          ${p(q.exam)}        ${p(q.spot.failures)}          ${p(q.spot.passes)}           ${p(w[i])}` : '아직 채점 전'}   ${g.note}${g.id === s.active ? '  [운영 중]' : ''}${g.id === b.id && q ? '  [최고점]' : ''}`); }); for (const d of s.dropped) console.log(`버린 자식 ${d.id} (부모 ${d.parent}): ${d.reason}`); };
const emit = (k, d) => { if (k === 'status') console.log(`  ${d.try ? `[${d.try}/${d.tries}] ` : ''}${d.text}`); if (k === 'report') console.log(`새 보고서: ${d.name} (${d.trials}건)`); if (k === 'dropped') console.log(`  버림: ${d.reason}`); if (k === 'born') console.log(`  ${d.gen.id}세대 탄생: ${p(d.parentAlpha)} -> ${p(d.gen.scores.alpha)}, 마지막 시험 ${p(d.gen.scores.exam)}. ${d.gen.note}`); };
const via = process.argv.includes('--sdk') || !findClaude() ? 'sdk' : 'headless';
if (cmd === 'status') { const s = arc.load(); table(s); const n = newReports(s); console.log(n.length ? `새 보고서 ${n.length}개: node dgm/run.js evolve` : '새 보고서 없음'); }
else if (cmd === 'evolve') { const im = improver({ via }), r = await evolve({ arc, improver: im, tries: +arg || 3, emit }); table(r.state); console.log(`Claude 호출 ${im.usage.calls}번, 정가 환산 $${im.usage.usd.toFixed(2)}`); if (r.best.id !== r.state.active) console.log(`${r.best.id}세대가 최고점입니다. 운영에 쓰려면: node dgm/run.js approve ${r.best.id}`); }
else if (cmd === 'approve') { const g = arc.approve(Number(arg)); console.log(`${g.id}세대를 운영에 씁니다: ${g.note}`); }
else if (cmd === 'scenario') { const im = improver({ via }); for (const f of files(WAITING)) { const to = path.join(INBOX, path.basename(f)); if (fs.existsSync(to)) continue; fs.copyFileSync(f, to); console.log(`\n=== ${path.basename(f)} 도착`); const r = await evolve({ arc, improver: im, tries: +arg || 2, emit }); table(r.state); } console.log(`\nClaude 호출 ${im.usage.calls}번, 정가 환산 $${im.usage.usd.toFixed(2)}`); }
else if (cmd === 'reset') { const to = path.join(ROOT, '백업', new Date().toISOString().replace(/[:.]/g, '-')); fs.mkdirSync(to, { recursive: true }); fs.cpSync(arc.dir, path.join(to, 'archive'), { recursive: true }); for (const f of files(INBOX)) fs.renameSync(f, path.join(to, path.basename(f))); for (const d of fs.readdirSync(arc.dir)) if (d !== 'gen_000') fs.rmSync(path.join(arc.dir, d), { recursive: true, force: true }); console.log(`0세대로 되돌렸습니다. 이전 기록: ${path.relative(ROOT, to)}`); }
else { console.error('모르는 명령입니다. status, evolve, approve, scenario, reset 가운데 하나를 쓰세요.'); process.exit(1); }
