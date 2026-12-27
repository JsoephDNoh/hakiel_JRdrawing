// node test/run.js         모든 시험을 서로 다른 프로세스로 동시에 돌린다
// node test/run.js 이름     하나만 돌린다
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { normalize, evaluate, METRICS } from '../engine/design.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), GEN0 = path.join(ROOT, 'archive/gen_000'), KNOWS = path.join(ROOT, 'test/fixtures/knows');
const child = (files = {}) => { const d = tmp(); fs.cpSync(GEN0, d, { recursive: true }); for (const f in files) fs.writeFileSync(path.join(d, f), files[f]); return d; };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jellyroll-')), raw = o => ({ format: 46, objective: 'min_foil_compression', length_mm: 3300, ranges: [], limits: [], ...o });
const tests = {
  async engine() { const { benchmark } = await import('../engine/benchmark.js'), { lockedFilesChanged } = await import('../src/evolve.js'); for (const b of benchmark()) { console.log(`   ${b.name}: ${b.detail}`); assert(b.ok, b.name); } assert.deepEqual(lockedFilesChanged(), []); },
  async problem() {
    const p = normalize(raw()), m = evaluate(p, p.ref); assert(Math.abs(m.length_mm - 3300) < .01); assert(m.od_mm <= 44.5);
    const q = normalize(raw({ ranges: [{ name: 'core', lo: 6, hi: 6 }] })); assert.equal(q.ref.core, 6);
    const c = normalize(raw({ ranges: [{ name: 'coat', lo: 77.5, hi: 77.5 }] })), cm = evaluate(c, c.ref); assert(Math.abs(cm.coat_um - 77.5) < 1e-6 && Math.abs(cm.length_mm - 3300) < .01, '코팅과 길이를 함께 고정');
    assert.throws(() => normalize(raw({ length_mm: 5 })), /벗어납니다/); assert.throws(() => normalize(raw({ ranges: [{ name: 'core', lo: 90, hi: 90 }] })), /허용 범위/); assert.throws(() => normalize(raw({ format: 32 })), /18, 21, 46/);
    for (const format of [18, 21, 46]) { const r = normalize(raw({ format, length_mm: null })); assert(evaluate(r, r.ref)); }
  },
  async guards() {
    const { compile } = await import('../src/expr.js'), { gate, openStore } = await import('../src/evolve.js'), { cleanStrategies, strangeNumbers } = await import('../src/search.js'), V = Object.keys(METRICS);
    assert.equal(compile('anode_um / (core_mm*1000) * 100', V).f({ anode_um: 250, core_mm: 5 }), 5); assert.equal(compile('2 + 3*core_mm^2 - -1', V).f({ core_mm: 2 }), 15);
    for (const e of ['process.exit()', 'constructor', 'core_mm constructor 2', 'min(core_mm', '1+2', 'core_mm;1', '__proto__', 'toString(core_mm)', '']) assert.throws(() => compile(e, V), undefined, e);
    const p = normalize(raw()), ref = evaluate(p, p.ref), ok = { expr: 'anode_um/(core_mm*1000)*100', op: '<=', limit: 5.4 };
    assert(gate(ok, [], [], ref).ok); assert(!gate({ ...ok, limit: 3 }, [], [], ref).ok, '기준 설계도 못 넘는 값'); assert(!gate({ ...ok, expr: 'core_mm*0' }, [], [], ref).ok, '변하지 않는 식'); assert(!gate({ ...ok, limit: 9 }, [], [{ ...ok, key: gate(ok, [], [], ref).key }], ref).ok, '느슨한 복제');
    const s = openStore(tmp()), item = { ...ok, id: 'a', name: '굽힘', key: gate(ok, [], [], ref).key }; s.propose(item); assert.equal(s.checks().length, 0, '승인 전에는 저장되지 않음'); s.decide('a', true); assert.equal(s.checks().length, 1); s.rollback(); assert.equal(s.checks().length, 0);
    const fixed = normalize(raw({ ranges: [{ name: 'core', lo: 5, hi: 5 }] })), got = cleanStrategies([{ name: '<b>x</b>', free: [{ name: 'core', lo: 3, hi: 4 }, { name: 'evil', lo: 0, hi: 1 }], foil_tension: 'profile', shape: 'inner_low', prior: 99 }, { free: [], foil_tension: 'profile', shape: 'inner_low' }], fixed, new Set()); assert.equal(got.length, 1); assert.deepEqual(got[0].free, []); assert.equal(got[0].prior, 1);
    assert.deepEqual(strangeNumbers('코팅 77.9 µm', [77.84818]), [], '4자리로 넘긴 값을 다시 반올림해도 통과'); assert.deepEqual(strangeNumbers('눌림이 -6.7에서 -3.0 MPa, 45% 개선, 압력 999 kPa', [-6.74, -3.01, .452]), ['999']);
  },
  async evolve() { // 한 번 배운 것이 다음 탐색에 실제로 쓰이는지
    const { search } = await import('../src/search.js'), { demo } = await import('../src/demo.js'), { openStore } = await import('../src/evolve.js'), dir = tmp(), store = openStore(dir), p = normalize(raw({ format: 21, length_mm: null })), opt = { p, store, genDir: GEN0, rounds: 2, evals: 250, sampleCount: 4 };
    const a = await search({ ...opt, llm: demo() }); assert(a.best > 0 && a.nodes[a.best].feasible); assert.equal(store.experience().length, a.nodes.filter(n => n.strategy && !n.polish).length); assert(a.nodes[a.best].score >= Math.max(...a.nodes.filter(n => n.strategy && !n.polish && n.feasible).map(n => n.score)) - .03, '다듬기가 결과를 나쁘게 하지 않음'); assert(store.strategies().length > 0); assert.equal(store.pending().length, 1); store.decide(store.pending()[0].id, true);
    let seen; const spy = demo(), old = spy.propose; spy.propose = x => { seen ||= x; return old(x); }; const b = await search({ ...opt, llm: spy });
    assert(seen.know.strategies.length > 0 && seen.know.lessons.length > 0, '과거 지식이 제안에 전달됨'); assert.equal(seen.checks.length, 1, '승인한 검사식이 적용됨'); const c = store.checks()[0]; for (const n of b.nodes.filter(n => n.feasible)) assert(n.metrics.anode_um / n.metrics.core_mm / 10 <= c.limit * 1.013); assert(store.strategies().some(s => s.uses > 1));
  },
  async claude() { // 가짜 API 서버로 실제 SDK 요청의 모양과 실패 처리를 확인한다. Claude의 답의 질은 확인하지 못한다.
    const got = [], replies = [{ stop_reason: 'schema_enforcement_failed', text: null }, { stop_reason: 'end_turn', text: JSON.stringify({ ...raw(), assumptions: [], questions: [], summary: 's' }) }, { stop_reason: 'refusal', text: null }];
    const srv = http.createServer((q, r) => { let s = ''; q.on('data', d => s += d).on('end', () => { got.push({ url: q.url, beta: q.headers['anthropic-beta'], body: JSON.parse(s) }); const a = replies.shift(); r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: a.text ? [{ type: 'text', text: a.text }] : [], stop_reason: a.stop_reason, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } })); }); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r)); process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${srv.address().port}`; process.env.ANTHROPIC_API_KEY = 'test-only';
    const { claude } = await import('../src/llm.js'), c = claude(), out = await c.parse({ text: '46파이' }); assert.equal(out.format, 46); assert.equal(got.length, 2, '형식 실패는 한 번 다시 시도');
    const b = got[0].body, text = JSON.stringify(b.output_config.format); assert.equal(b.model, 'claude-opus-5-6'); assert.equal(b.fallbacks, 'default'); assert.match(got[0].beta, /server-side-fallback-2026-07-01/); assert.equal(b.output_config.format.type, 'json_schema'); assert(!('temperature' in b) && !('thinking' in b) && !('tool_choice' in b));
    for (const k of ['"oneOf"', '"not"', '"minimum"', '"maximum"', '"nullable"', '"$ref":"http']) assert(!text.includes(k), `지원하지 않는 키워드 ${k}`);
    (function walk(x) { if (!x || typeof x !== 'object') return; assert(!('anyOf' in x && ('type' in x || 'properties' in x)), 'anyOf와 type을 함께 쓸 수 없음'); if (x.type === 'object') assert.equal(x.additionalProperties, false); Object.values(x).forEach(walk); })(b.output_config.format.schema);
    await assert.rejects(c.parse({ text: 'x' }), /답하지 않았습니다/); srv.close();
  },
  async headless() { // 가짜 claude 실행 파일로 인자, 환경 정리, 재시도, 오류 처리를 확인한다
    const { headlessAsk } = await import('../src/headless.js'), { z } = await import('zod'), dir = tmp(), js = path.join(dir, 'fake.cjs'), log = path.join(dir, 'log');
    fs.writeFileSync(js, `const fs=require('fs');let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const n=fs.existsSync(${JSON.stringify(log)})?fs.readFileSync(${JSON.stringify(log)},'utf8').split('\\n').length-1:0;fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({a:process.argv.slice(2),s,leak:process.env.CLAUDE_CODE_MESSAGING_TOKEN||null})+'\\n');console.log(JSON.stringify(s==='로그인'?{is_error:true,result:'Please log in'}:{is_error:false,structured_output:n?{x:1}:{y:1},total_cost_usd:.5,modelUsage:{m:{inputTokens:3,outputTokens:2}}}))})`);
    process.env.CLAUDE_CODE_MESSAGING_TOKEN = 'secret'; const usage = { calls: 0, usd: 0, input: 0, output: 0 }, ask = headlessAsk({ bin: process.execPath, pre: [js], model: 'm', system: '여러 줄\n"따옴표"', usage }), S = z.object({ x: z.number() });
    assert.deepEqual(await ask(S, '한글 질문'), { x: 1 }); assert.deepEqual(usage, { calls: 2, usd: 1, input: 6, output: 4 }, '형식이 틀리면 한 번 다시 묻는다');
    const [one] = fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l)), at = k => one.a[one.a.indexOf(k) + 1]; assert.equal(one.s, '한글 질문'); assert.equal(one.leak, null, '바깥 세션 정보가 넘어가지 않음'); assert.equal(at('--tools'), '', '도구 없음'); assert(one.a.includes('--safe-mode') && one.a.includes('--strict-mcp-config')); assert.equal(at('--system-prompt'), '여러 줄\n"따옴표"');
    await assert.rejects(ask(S, '로그인'), /로그인되어 있지 않습니다/); await assert.rejects(headlessAsk({ bin: path.join(dir, '없음.exe'), model: 'm', system: '', usage })(S, 'x'), /실행하지 못했습니다/);
  },
  async sandbox() { // 진화한 코드가 할 수 있는 일의 한계
    const { sandbox, unsafe } = await import('../src/sandbox.js');
    for (const bad of ['import fs from "fs"; export const criteria = [];', 'export const criteria = [{ name: "a", limit: 1, value: m => process.env }];', 'export const criteria = [{ name: "a", limit: 1, value: m => m["const" + "ructor"] }]; // constructor'.replace(' // constructor', '; eval("1")'), 'while(true){} export const criteria = [];']) assert(unsafe(child({ 'criteria.js': bad })), bad);
    assert.equal(unsafe(GEN0), null); assert.equal(unsafe(KNOWS), null);
    const run = async (value, job = 'judge') => { const b = sandbox(child({ 'criteria.js': `export const criteria = [{ name: 'a', limit: 1, value: ${value} }];` }), 1); try { return await b.do(job, { list: [{ core_mm: 5 }] }, 3000); } finally { b.close(); } };
    // 글자 검사를 피해 전역에 닿더라도 권한이 없어 아무것도 못 한다
    const reach = `m => { const g = (() => {})['const' + 'ructor']('return this')(); return `, end = ` }`;
    assert.match((await run(`${reach} g['pro' + 'cess'].getBuiltinModule('fs').readFileSync(${JSON.stringify(path.join(ROOT, 'dgm/truth.js'))}).length;${end}`))[0][0].error, /Access|permission|denied/i, '채점기를 읽지 못함');
    assert.match((await run(`${reach} g['pro' + 'cess'].getBuiltinModule('fs').writeFileSync('x', 'y');${end}`))[0][0].error, /Access|permission|denied/i); assert.match((await run(`${reach} g['pro' + 'cess'].getBuiltinModule('child_process').spawnSync('whoami').pid;${end}`))[0][0].error, /Access|permission|denied/i);
    await assert.rejects(run('m => { let i = 1; while (i) i++; return i; }'), /제한 시간/); const odd = await run('m => NaN'); assert.equal(odd[0][0].fail, true, '숫자가 아니면 통과시키지 않음');
    await assert.rejects((async () => { const b = sandbox(child({ 'criteria.js': 'export const criteria = [{ name: "a" }];' }), 1); try { await b.do('describe'); } finally { b.close(); } })(), /criteria는/);
  },
  async grader() { // 모르면 0점, 알면 높은 점수, 겁만 많으면 낮은 점수
    const { grade } = await import('../dgm/grade.js'), sh = v => v.toFixed(2), only = ['visible', 'hidden'];
    const [zero, full, timid] = await Promise.all([grade(GEN0, { lanes: 5, only }), grade(KNOWS, { lanes: 5, only }), grade(child({ 'criteria.js': "export const criteria = [{ name: '무조건 약하게', limit: 1.02, value: m => m.tC_max / m.tC_min }, { name: '분리막', limit: 1.6, value: m => m.tS_max * 1000 / m.width_mm / m.sep_um }];" }), { lanes: 5, only })]);
    console.log(`   모름 ${sh(zero.alpha)}, 다 앎 ${sh(full.alpha)}, 지나치게 엄격 ${sh(timid.alpha)}`); assert(zero.alpha < .15 && full.alpha > .9 && timid.alpha < full.alpha - .1); assert.equal(full.spot.failures, 1); assert.equal(zero.spot.failures, 0);
  },
  async loop() { // Claude 대신 정해진 자식을 내는 대역으로 진화 고리의 규칙을 확인한다
    const { archive, evolve, parentWeights, pickParent, bestOf } = await import('../dgm/loop.js'), { readReport, files, WAITING } = await import('../dgm/reports.js'), dir = tmp(); fs.cpSync(GEN0, path.join(dir, 'gen_000'), { recursive: true });
    const s = { gens: [{ id: 0, parent: null, scores: { alpha: .2 } }, { id: 1, parent: 0, scores: { alpha: .8 } }, { id: 2, parent: 0, scores: { alpha: .8 } }, { id: 3, parent: 1, scores: { alpha: .1 } }] }, w = parentWeights(s); assert(w[2] > w[1] && w[1] > w[0] && w.every(x => x > 0), '점수가 높고 자식이 적을수록 잘 뽑히고, 낮아도 0은 아님'); assert.equal(pickParent(s, 0).id, 0); assert.equal(pickParent(s, .999999).id, 3);
    const reports = [await readReport(files(WAITING)[1])]; assert.equal(reports[0].trials.length, 18); assert(reports[0].trials.some(t => t.outcome.slip) && reports[0].trials.some(t => !t.outcome.slip));
    const arc = archive(dir), good = f => fs.readFileSync(path.join(KNOWS, f), 'utf8'), seen = [], kids = [{ criteria_js: 'import "fs";', policy_js: good('policy.js') }, { criteria_js: good('criteria.js'), policy_js: good('policy.js') }];
    const r = await evolve({ arc, reports, tries: 3, random: () => 0, improver: { run: async x => { seen.push(x); return { analysis: '이유', note: '배움', improver_md: '조언', ...kids[seen.length - 1] }; } } });
    assert.deepEqual(r.born, [2], '실행 못 할 자식은 버리고, 충분히 좋아지면 멈춤'); assert.equal(r.state.dropped.length, 1); assert.match(seen[1].dropped, /import/); assert.equal(bestOf(r.state).id, 2); assert.equal(arc.load().active, 0, '사람이 승인하기 전에는 운영 세대가 바뀌지 않음'); arc.approve(2); assert.equal(arc.load().active, 2);
    const told = JSON.stringify(seen[0]); assert(/층 밀림/.test(told)); assert(!/oracle|exam|마지막 시험/.test(told), '마지막 시험은 알려 주지 않음'); assert(told.includes('원인 미상'), '보고서가 없는 실패는 이유를 알려 주지 않음');
  },
  async compare() { // LLM 없이 모든 변수를 한꺼번에 푼 최적화와 같은 계산량으로 비교
    const { solve } = await import('../src/worker.js'), p = normalize(raw()), F = (k, [lo, hi]) => ({ name: k, lo, hi });
    const all = { free: ['core', 'cFoil', 'aFoil'].map(k => F(k, p.permit[k])), foil_tension: 'profile', sep_tension: 'profile', shape: 'any' }, check = [{ name: '굽힘', expr: 'anode_um/(core_mm*1000)*100', op: '<=', limit: 5.34 }], seed = Number(process.argv[3]) || 1;
    const r = solve({ p, strategy: all, start: [], checks: check, seed, evals: 9000, sampleCount: 32, sampleSeed: 77 }); console.log(`   LLM 없이 9,000번 계산(시작점 ${seed}): 평균 개선 ${(r.score * 100).toFixed(1)}%, 포일 눌림 ${r.metrics.worst_foil_MPa.toFixed(2)} MPa, 가능한 설계 ${r.feasible}`);
  },
};
const pick = process.argv[2];
if (pick) { await tests[pick](); }
else {
  const me = fileURLToPath(import.meta.url), r = await Promise.all(Object.keys(tests).filter(k => k !== 'compare').map(k => new Promise(done => { const t = Date.now(), c = spawn(process.execPath, [me, k]); let o = ''; c.stdout.on('data', d => o += d); c.stderr.on('data', d => o += d); c.on('close', code => done({ k, code, o, s: ((Date.now() - t) / 1e3).toFixed(1) })); })));
  for (const x of r) console.log(`${x.code ? '실패' : '통과'} ${x.k} (${x.s}초)\n${x.o.trimEnd()}`); process.exitCode = r.some(x => x.code) ? 1 : 0;
}
