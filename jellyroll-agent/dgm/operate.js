// 운영 시나리오: 말로 적은 요구를 한 세대로 끝까지 풀고, 나온 설계를 숨긴 실패 조건으로 시험한다 (Claude 사용).
// node dgm/operate.js <세대> ["요구"]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalize } from '../engine/design.js';
import { claude } from '../src/llm.js';
import { openStore } from '../src/evolve.js';
import { search } from '../src/search.js';
import { findClaude } from '../src/headless.js';
import { archive } from './loop.js';
import { trial, MODES } from './truth.js';

const arc = archive(), id = Number(process.argv[2] ?? arc.load().active), text = process.argv[3] || '46파이 고정, 양극 합제 길이는 3300 mm 고정. 맨드릴 뺐을 때 안쪽 포일이 덜 눌리게 해줘.', llm = claude({ via: findClaude() ? 'headless' : 'sdk' }), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jellyroll-op-'));
const p = normalize(await llm.parse({ text })), r = await search({ p, llm, store: openStore(dir), genDir: arc.genDir(id), generation: id, rounds: 2 }), b = r.nodes[r.best], line = [];
line.push(`[${id}세대] ${text}`, `  해석: ${p.summary}`); for (const n of r.nodes.slice(1)) line.push(`  ${'  '.repeat(n.depth - 1)}${n.strategy.name}: ${n.feasible ? (n.score * 100).toFixed(0) + '%' : '버림 (' + n.violations.join(', ') + ')'}`);
if (b) { const m = b.metrics, t = trial(m), bad = Object.keys(t).filter(k => t[k].fail); line.push(`  최종: 평균 개선 ${(b.score * 100).toFixed(0)}%, 포일 ${m.worst_foil_MPa.toFixed(2)} MPa, 맨드릴 ${m.core_mm.toFixed(2)} mm, 양극장력 ${b.design.tf.map(x => x.toFixed(1)).join('/')} N`, `  가상 시험 권취: ${bad.length ? '실패. ' + bad.map(k => `${MODES[k].name} ${t[k].where || ''}`).join(', ') : '통과'}`, `  설명: ${r.text}`); } else line.push('  ' + r.text);
line.push(`  Claude 호출 ${llm.usage.calls}번, 정가 환산 $${llm.usage.usd.toFixed(2)}`); console.log(line.join('\n')); fs.rmSync(dir, { recursive: true });
