// Claude가 맡는 네 가지 일: 요구 해석, 전략 제안, 비평, 설명. 응력 숫자는 만들지 않는다.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { METRICS, OBJECTIVES, VARS } from '../engine/design.js';
import { findClaude, headlessAsk } from './headless.js';

const MODEL = 'claude-opus-5-6';
const keys = o => Object.keys(o);
const Problem = z.object({
  format: z.union([z.literal(18), z.literal(21), z.literal(46)]).nullable().describe('셀 지름 mm. 말하지 않았으면 null'),
  objective: z.enum(keys(OBJECTIVES)), length_mm: z.number().nullable().describe('고정할 양극 합제 길이 mm. 말하지 않았으면 null'),
  ranges: z.array(z.object({ name: z.enum(keys(VARS)), lo: z.number().nullable(), hi: z.number().nullable() })).describe('사용자가 말한 고정값과 범위만. 고정이면 lo와 hi가 같다. 한쪽만 말했으면 다른 쪽은 null'),
  limits: z.array(z.object({ metric: z.enum(keys(METRICS)), op: z.enum(['<=', '>=']), value: z.number() })).describe('결과값에 대한 요구'),
  assumptions: z.array(z.string()).describe('네가 채운 가정'), questions: z.array(z.string()).describe('답에 따라 결과가 크게 달라지는 것만, 최대 2개'), summary: z.string().describe('이해한 문제를 한 문장으로'),
});
const Strategies = z.object({ strategies: z.array(z.object({
  name: z.string().describe('12자 안팎의 짧은 이름'), why: z.string().describe('왜 통할지 한 문장'),
  free: z.array(z.object({ name: z.enum(['core', 'coat', 'cFoil', 'aFoil', 'sep']), lo: z.number(), hi: z.number() })).describe('이 전략에서 움직일 치수'),
  foil_tension: z.enum(['constant', 'profile']), sep_tension: z.enum(['constant', 'profile']), shape: z.enum(['any', 'inner_low', 'outer_low']).describe('포일 장력을 구간별로 바꿀 때의 모양'), prior: z.number().describe('먼저 볼 가치 0~1'),
})) });
const Critique = z.object({
  verdicts: z.array(z.object({ id: z.number(), verdict: z.enum(['keep', 'drop', 'ask']), lesson: z.string().describe('다음 탐색에 남길 교훈 한두 문장. 따로 읽어도 뜻이 통하게 노드 번호 대신 전략 이름과 조건을 쓴다') })),
  new_check: z.object({ name: z.string(), expr: z.string(), op: z.enum(['<=', '>=']), limit: z.number(), unit: z.string(), why: z.string() }).nullable(),
});
const Explain = z.object({ text: z.string() });
const list = o => Object.entries(o).map(([k, v]) => `- ${k}: ${Array.isArray(v) ? `${v[0]} (${v[1]})` : v}`).join('\n');
const SYSTEM = `원통형 리튬이온 셀의 젤리롤을 감는 조건을 설계하는 시스템의 한 부분이다. 응력은 Hakiel 권취 모델 엔진이 계산하고, 숫자는 최적화기가 찾는다. 너는 요구를 해석하고, 설계 전략을 제안하고, 결과를 비평하고, 설명한다. 응력 숫자를 직접 추정하지 않는다.

엔진이 계산하는 것: 감는 동안의 장력 손실, 맨드릴 제거, 층간 압력, 알루미늄박과 구리박과 분리막의 원주응력.
엔진에 없는 것: 전극 굽힘, 층 미끄러짐, 주름과 좌굴, 탭, 충방전 팽창, 점탄성. 저압 눌림 강성은 불확실해서 표본마다 바꿔 가며 채점한다.

설계 변수
${list(VARS)}

결과값
${list(METRICS)}

목표
${list(OBJECTIVES)}

모든 글은 한국어 존댓말로, 짧고 분명하게 쓴다.`;
const clean = ({ metrics, ...n }) => { const { turn, ...m } = metrics || {}; return { ...n, metrics: Object.fromEntries(Object.entries(m).map(([k, v]) => [k, +v.toPrecision(4)])) }; };
const J = x => JSON.stringify(x, (k, v) => typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(4) : v);
const view = p => ({ format: p.format, objective: p.objective, length_mm: p.length, fixed: p.fixed, permit: p.permit, limits: p.limits });

// 연결 방식은 둘이다. headless: 로그인된 Claude Code를 띄운다. sdk: Anthropic API를 직접 부른다.
export function asker({ via = 'sdk', model = MODEL, effort = 'medium', system = SYSTEM, usage, timeout }) {
  if (via === 'headless') { const bin = findClaude(); if (!bin) throw new Error('Claude Code(claude)를 찾지 못했습니다. 설치하거나 --sdk로 실행해 주세요.'); return headlessAsk({ bin, model, system, effort, usage, ...(timeout ? { timeout } : {}) }); }
  let client;
  return async (schema, prompt) => {
    client ||= new Anthropic();
    for (let i = 0; ; i++) {
      const r = await client.beta.messages.parse({ model, max_tokens: 16000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort, format: betaZodOutputFormat(schema) }, system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], messages: [{ role: 'user', content: prompt }] });
      usage.calls++; usage.input += r.usage.input_tokens + (r.usage.cache_read_input_tokens || 0) + (r.usage.cache_creation_input_tokens || 0); usage.output += r.usage.output_tokens;
      if (r.stop_reason === 'end_turn' && r.parsed_output) return r.parsed_output;
      if (r.stop_reason === 'schema_enforcement_failed' && i === 0) continue;
      throw new Error(r.stop_reason === 'refusal' ? 'Claude가 이 요청에 답하지 않았습니다.' : `Claude의 답을 쓸 수 없습니다(${r.stop_reason}).`);
    }
  };
}
export function claude({ via = 'sdk', model = MODEL, effort = 'medium' } = {}) {
  const usage = { input: 0, output: 0, calls: 0, usd: 0 }, ask = asker({ via, model, effort, usage });
  return {
    demo: false, via, usage,
    parse: ({ text, previous }) => ask(Problem, `사용자의 말을 설계 문제로 바꿔라. 말하지 않은 값은 만들지 말고 null이나 빈 목록으로 두고, 중요한 가정은 assumptions에 적어라. "파이"는 지름이다.${previous ? `\n\n직전 문제가 있다. 사용자가 바꾼 부분만 고치고 나머지는 유지하라.\n${J(previous)}` : ''}\n\n<사용자>\n${text}\n</사용자>`),
    propose: async ({ p, node, path, tried, know, checks, criteria = [] }) => (await ask(Strategies, `아래 노드에서 이어질 설계 전략을 서로 다른 방향으로 3개 제안하라. 이미 시도한 조합(free, foil_tension, sep_tension, shape)은 피하고, 부모 전략의 장점은 이어받아라. 사용자가 고정한 변수는 건드리지 마라. 숫자 최적화는 엔진이 하므로 방향과 범위만 정하라.\n\n문제: ${J(view(p))}\n현재 노드: ${J(clean(node))}\n여기까지의 전략: ${J(path)}\n이미 시도함: ${J(tried.map(t => ({ name: t.name, score: t.score, feasible: t.feasible, lesson: t.lesson })))}\n적용 중인 추가 검사: ${J(checks.map(({ name, expr, op, limit }) => ({ name, expr, op, limit })))}\n시험 권취에서 배운 실패 기준: ${J(criteria)}\n과거에 통한 전략: ${J(know.strategies)}\n과거의 교훈: ${J(know.lessons)}`)).strategies,
    critique: ({ p, ref, kids, checks, criteria = [] }) => ask(Critique, `각 노드를 비평하라. 볼 것: 허용 범위 끝에 붙은 값, 엔진에 없는 물리를 악용한 답, 실제 권취기로 만들 수 있는지. 점수는 기준 설계 대비 평균 개선율이다. verdict는 keep(더 판다), drop(접는다), ask(사용자에게 물어야 한다).\n엔진에 없는 물리 때문에 걸러야 할 설계가 보이면 new_check에 검사식 하나를 제안하라. 식에는 결과값 이름과 숫자, + - * / ^, min max abs sqrt log exp만 쓸 수 있고, 기준 설계는 통과해야 한다. 필요 없으면 null.\n\n문제: ${J(view(p))}\n기준 설계: ${J(clean(ref))}\n노드: ${J(kids.map(clean))}\n이미 있는 추가 검사: ${J(checks.map(({ name, expr, op, limit }) => ({ name, expr, op, limit })))}\n시험 권취에서 배운 실패 기준(이미 적용됨): ${J(criteria)}`),
    explain: async ({ p, ref, best, route, checks, criteria = [], wrong }) => (await ask(Explain, `최종 설계를 사용자에게 설명하라. 4~6문장. 무엇을 어떻게 바꿨는지, 왜 나아졌는지, 나빠진 점과 확인하지 못한 위험을 포함하라. 숫자는 아래 자료에 있는 값을 반올림해서만 쓰고, 차이나 비율을 새로 계산하지 마라. 자료의 score, worst, held는 비율이므로 백분율로 써도 된다.${wrong.length ? `\n직전 설명의 다음 숫자는 자료에 없다: ${wrong.join(', ')}. 빼거나 고쳐라.` : ''}\n\n문제: ${J(view(p))}\n기준 설계: ${J(clean(ref))}\n최종 설계: ${J(clean(best))}\n전략 경로: ${J(route)}\n추가 검사: ${J(checks.map(c => c.name))}\n시험 권취에서 배운 실패 기준(최종 설계는 모두 통과): ${J(criteria.map(c => c.name))}`)).text,
  };
}
export function explainError(e) {
  if (e instanceof Anthropic.AuthenticationError || /api key|apiKey|authToken|credential/i.test(e.message || '')) return 'Claude에 로그인되어 있지 않습니다. README의 "Claude 연결"을 따라 주세요.';
  if (e instanceof Anthropic.RateLimitError) return 'Claude 사용 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요.';
  if (e instanceof Anthropic.APIConnectionError) return 'Claude에 연결하지 못했습니다. 네트워크를 확인해 주세요.';
  if (e instanceof Anthropic.APIError) return `Claude API 오류 ${e.status ?? ''}: ${e.message}`;
  return e.message;
}
