// 실제 Claude로 같은 문제를 풀어, 쌓인 지식이 도움이 되는지 잰다. Claude 사용량이 든다.
// node test/experiment.js <이름> [지식 폴더 또는 -] [단계 수] [셀 지름] [합제 길이]
// 지식 폴더를 주면 복사본에서 시작한다. 점수를 공정하게 비교하려고 추가 검사는 모든 실행에서 똑같이 고정하고 새 검사는 받지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalize } from '../engine/design.js';
import { claude } from '../src/llm.js';
import { openStore } from '../src/evolve.js';
import { search } from '../src/search.js';
import { archive } from '../dgm/loop.js';

export const CHECKS = [{ id: 'fix1', name: '양극 장력 최대/최소 비', expr: 'tC_max/tC_min', op: '<=', limit: 2, unit: '배', why: '층 미끄러짐 방지', key: 'tC_max/tC_min' }, { id: 'fix2', name: '전극 굽힘 변형률', expr: 'anode_um/(core_mm*1000)*100', op: '<=', limit: 5.34, unit: '%', why: '안쪽 전극 균열 방지', key: 'anode_um/(core_mm*1000)*100' }];
const [tag = 'cold', from = '', rounds = '2', format = '46', length = '3300'] = process.argv.slice(2), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jellyroll-exp-'));
if (from && from !== '-') for (const f of ['experience.jsonl', 'strategies.json']) fs.copyFileSync(path.join(from, f), path.join(dir, f));
fs.writeFileSync(path.join(dir, 'checks.json'), JSON.stringify(CHECKS));
const p = normalize({ format: +format, objective: 'min_foil_compression', length_mm: +length, ranges: [], limits: [] }), llm = claude({ via: 'headless' }), t = Date.now(), best = []; let round = 0;
const r = await search({ p, llm, store: openStore(dir), genDir: archive().activeDir(), rounds: +rounds, newChecks: false, emit: (k, d) => { if (k === 'status' && d.round) round = d.round; if (k === 'node' && d.feasible && d.id && !d.polish) best[round] = Math.max(best[round] ?? 0, d.score); } });
const tree = r.nodes.filter(n => n.strategy && !n.polish && n.feasible).sort((a, b) => b.score - a.score)[0], b = r.nodes[r.best], pct = x => (x * 100).toFixed(1) + '%';
console.log(`[${tag}] 1단계 ${pct(best[1] ?? 0)}, 트리 최고 ${pct(tree?.score ?? 0)}, 다듬은 뒤 ${pct(b?.score ?? 0)}, 포일 ${b?.metrics.worst_foil_MPa.toFixed(2)} MPa, 설명 대조 ${r.verified}${r.wrong ? ' ' + r.wrong : ''}, 호출 ${llm.usage.calls}번, 정가 환산 $${llm.usage.usd.toFixed(2)}, ${Math.round((Date.now() - t) / 1000)}초\n` + r.nodes.slice(1).map(n => `   ${'  '.repeat(n.depth - 1)}${n.strategy.name}: ${pct(n.score)} ${n.feasible ? '' : '(위반 ' + n.violations.join(', ') + ')'} [${n.strategy.free.map(f => f.name).join('+') || '치수 고정'}, 포일 ${n.strategy.foil_tension}/${n.strategy.shape}, 분리막 ${n.strategy.sep_tension}]`).join('\n'));
