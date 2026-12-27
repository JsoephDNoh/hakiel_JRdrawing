import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claude, explainError } from './llm.js';
import { findClaude } from './headless.js';
import { demo } from './demo.js';
import { openStore, lockedFilesChanged } from './evolve.js';
import { normalize, VARS, OBJECTIVES, X } from '../engine/design.js';
import { benchmark } from '../engine/benchmark.js';
import { search } from './search.js';
import { archive, evolve, bestOf, parentWeights, newReports } from '../dgm/loop.js';
import { improver } from '../dgm/improve.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), isDemo = process.argv.includes('--demo'), port = Number(process.env.PORT) || 4646;
const changed = lockedFilesChanged(), failed = benchmark().filter(b => !b.ok);
if (changed.length || failed.length) { console.error('잠긴 엔진이 고정 시험과 맞지 않아 시작하지 않습니다:', [...changed, ...failed.map(f => `${f.name} (${f.detail})`)].join(', ')); process.exit(1); }
// 따로 고르지 않으면 로그인된 Claude Code를 쓰고, 없으면 SDK를 쓴다
const via = process.argv.includes('--sdk') ? 'sdk' : process.argv.includes('--headless') || findClaude() ? 'headless' : 'sdk';
const llm = isDemo ? demo() : claude({ via }), store = openStore(path.join(root, isDemo ? 'knowledge-demo' : 'knowledge')); // 연습 결과가 실제 지식에 섞이지 않게 나눈다
const arc = archive(); const clients = new Set(); let running = false, stop = false;
const send = (type, data) => { const s = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(s); };
const knowledge = () => ({ strategies: store.strategies(), checks: store.checks(), pending: store.pending(), experience: store.experience().slice(-12).reverse(), count: store.experience().length });
const lineage = () => { const s = arc.load(), w = parentWeights(s); return { active: s.active, best: bestOf(s).id, gens: s.gens.map((g, i) => ({ ...g, weight: w[i] })), dropped: s.dropped, reports: s.reports, waiting: newReports(s).map(f => path.basename(f)) }; };
const problemView = (p, raw) => ({ raw, format: p.format, objective: OBJECTIVES[p.objective], length: p.length, summary: p.summary, assumptions: p.assumptions, questions: p.questions, fixed: Object.entries(p.fixed).map(([k, v]) => `${VARS[k][0]} ${v} ${VARS[k][1]}`), permit: Object.entries(p.permit).filter(([k]) => !(k in p.fixed)).map(([k, [a, b]]) => `${VARS[k][0]} ${+a.toFixed(1)}~${+b.toFixed(1)} ${VARS[k][1]}`), limits: p.limits });
const body = req => new Promise((ok, no) => { let s = ''; req.on('data', d => { s += d; if (s.length > 1e5) { no(new Error('요청이 너무 큽니다')); req.destroy(); } }); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { no(new Error('요청을 읽지 못했습니다')); } }); req.on('error', no); });

const api = {
  'POST /api/parse': async b => {
    if (typeof b.text !== 'string' || !b.text.trim()) throw new Error('요구를 적어 주세요');
    const raw = await llm.parse({ text: b.text.slice(0, 4000), previous: b.previous || null });
    if (!raw.format) return { need: ['셀 지름이 18, 21, 46 mm 가운데 무엇인가요?', ...raw.questions], raw };
    return { problem: problemView(normalize(raw), raw) };
  },
  'POST /api/search': async b => {
    if (running) throw new Error('이미 탐색 중입니다');
    const p = normalize(b.raw); running = true; stop = false;
    const s = arc.load();
    search({ p, llm, store, genDir: arc.genDir(s.active), generation: s.active, rounds: Math.min(8, Math.max(1, b.rounds | 0 || 3)), emit: send, stopped: () => stop }).catch(e => { console.error(e); send('failed', { message: explainError(e) }); }).finally(() => { running = false; send('knowledge', knowledge()); send('usage', llm.usage); });
    return { started: true };
  },
  'POST /api/evolve': async b => {
    if (running) throw new Error('다른 작업이 진행 중입니다'); if (isDemo) throw new Error('연습 모드에서는 진화할 수 없습니다. Claude가 코드를 고쳐야 합니다');
    running = true; stop = false; const im = improver({ via });
    evolve({ arc, improver: im, tries: Math.min(5, Math.max(1, b.tries | 0 || 2)), emit: (k, d) => send(k === 'status' ? 'estatus' : k, k === 'born' ? { id: d.gen.id, note: d.gen.note, alpha: d.gen.scores.alpha } : d), stopped: () => stop }).then(r => send('evolved', { born: r.born, best: r.best.id })).catch(e => { console.error(e); send('efailed', { message: explainError(e) }); }).finally(() => { running = false; for (const k of ['input', 'output', 'calls', 'usd']) llm.usage[k] += im.usage[k]; send('lineage', lineage()); send('usage', llm.usage); });
    return { started: true };
  },
  'POST /api/approve': async b => { if (running) throw new Error('작업이 끝난 뒤에 바꿔 주세요'); arc.approve(Number(b.id)); return lineage(); },
  'POST /api/stop': async () => { stop = true; return {}; },
  'POST /api/check': async b => { if (running) throw new Error('탐색이 끝난 뒤에 결정해 주세요'); store.decide(b.id, b.approve === true); return knowledge(); },
  'POST /api/rollback': async () => { if (running) throw new Error('탐색이 끝난 뒤에 되돌려 주세요'); store.rollback(); return knowledge(); },
  'GET /api/state': async () => ({ demo: isDemo, via: isDemo ? 'demo' : via, running, X, knowledge: knowledge(), lineage: lineage(), usage: llm.usage }),
};
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost'), json = (c, v) => { res.writeHead(c, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(v)); };
  if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) return json(403, { error: '이 컴퓨터에서만 쓸 수 있습니다' });
  if (req.method === 'POST' && !/^application\/json/.test(req.headers['content-type'] || '')) return json(415, { error: 'JSON만 받습니다' });
  if (url.pathname === '/api/events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(': ok\n\n'); clients.add(res); return req.on('close', () => clients.delete(res)); }
  const h = api[`${req.method} ${url.pathname}`];
  if (h) { try { json(200, await h(req.method === 'POST' ? await body(req) : {})); } catch (e) { json(400, { error: explainError(e) }); } return; }
  if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(path.join(root, 'public/index.html'))); }
  json(404, { error: '없는 주소입니다' });
}).listen(port, '127.0.0.1', () => console.log(`${isDemo ? '[연습 모드, Claude 아님] ' : via === 'headless' ? '[Claude Code 로그인 사용] ' : '[Claude API 사용] '}http://localhost:${port} 을 브라우저에서 열어 주세요.`));
