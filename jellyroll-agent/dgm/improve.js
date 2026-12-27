// 자기 수정 단계. 부모 세대의 코드와 실패 기록을 Claude에게 주고 자식의 코드를 받는다. 이 절차 자체는 잠겨 있다.
import { z } from 'zod';
import { METRICS, TURN, OBJECTIVES } from '../engine/design.js';
import { asker } from '../src/llm.js';
import { brief } from './grade.js';
import { OUTCOME } from './reports.js';

const Child = z.object({ analysis: z.string().describe('실패 원인과 고친 이유. 물리로 설명. 5문장 이내'), note: z.string().describe('무엇을 할 수 있게 되었는지 한 문장, 60자 이내'), criteria_js: z.string().describe('criteria.js 전체'), policy_js: z.string().describe('policy.js 전체'), improver_md: z.string().describe('다음 세대의 자기 수정이 따를 조언. 15줄 이내') });
const list = o => Object.entries(o).map(([k, v]) => `- ${k}: ${v}`).join('\n');
const SYSTEM = `너는 다윈 괴델 머신의 자기 수정 단계다. 원통형 젤리롤 설계 에이전트의 코드를 고쳐 더 나은 자식 세대를 만든다.

에이전트는 Hakiel 응력 엔진으로 권취 조건을 최적화한다. 엔진은 층간 압력과 포일 응력은 계산하지만 실제 권취에서 일어나는 여러 실패는 모른다. 너는 시험 권취 보고서와 실패 기록에서 그 실패의 물리를 알아내 코드로 옮긴다.

고칠 수 있는 파일은 셋이다.
1. criteria.js: \`export const criteria = [{ name, unit, op: '<=' 또는 '>=', limit, why, value(m) }]\`. value(m)은 숫자 하나를 돌려준다. 기준을 어기는 설계는 버려진다.
2. policy.js: \`export const policy = { explore, margin }\`와 \`export function plan(p)\`. margin은 기준값보다 둘 여유(0~0.5). plan은 전략을 최대 3개 돌려주고, 전략은 { name, free: [{ name: core|cFoil|aFoil|sep|coat, lo, hi }], foil_tension: 'constant'|'profile', sep_tension: 'constant'|'profile', shape: 'any'|'inner_low'|'outer_low' }다. 계산량은 문제마다 고정이고 전략끼리 나눠 쓴다. p에는 permit(변수별 [하한, 상한]), fixed, length, objective, format이 있다.
3. improver.md: 다음 세대가 자기 수정을 할 때 읽을 조언. 네가 이번에 배운, 고치는 요령을 남긴다.

채점 방식
- 여러 설계 문제를 이 코드로 풀고 실제 권취 조건으로 시험한다. 시험에서 실패하면 0점, 통과하면 "가능한 최고 개선 대비 비율"이 점수다. 그래서 기준이 느슨해도, 지나치게 엄격해도 점수가 낮다.
- 숨긴 문제가 있다. 셀 지름, 전극 두께, 목표가 다르다. 보고서의 숫자만 맞추는 기준은 통하지 않으니 치수와 재료가 달라져도 성립하는 물리량으로 쓴다.
- 최적화기는 기준의 경계선까지 밀어붙인다. 경계값의 오차를 생각해 limit과 margin을 정한다.

코드 규칙
- 외부 모듈, 파일, 네트워크, 시간, 전역 객체를 쓰지 않는 순수 함수만 쓴다. import, require, process, eval, Function, constructor, prototype 같은 말은 주석에도 쓰지 않는다.
- value(m)은 한 문제에 천 번 넘게 불리므로 가볍게 쓰고, 0으로 나누기를 막고, 항상 유한한 숫자를 돌려준다.

m에 있는 값
${list(METRICS)}
m.turn에 있는 겹별 배열 (m.turn.이름[i], i=0이 가장 안쪽, 길이는 겹수)
${list(TURN)}

목표의 뜻
${list(OBJECTIVES)}

글은 한국어 존댓말로 짧게 쓴다.`;
const J = x => JSON.stringify(x);
export function improver({ via = 'headless', effort = 'high' } = {}) {
  const usage = { input: 0, output: 0, calls: 0, usd: 0 }, ask = asker({ via, effort, system: SYSTEM, usage, timeout: 600000 });
  return { usage, run: async ({ files, log, reports, dropped }) => ask(Child, `부모 세대의 코드를 고쳐라.

<부모가 남긴 조언>
${files['improver.md']}
</부모가 남긴 조언>

<criteria.js>
${files['criteria.js']}
</criteria.js>

<policy.js>
${files['policy.js']}
</policy.js>

<실패 기록>
보이는 문제: ${log.visible.map(v => '\n- ' + J(v)).join('')}
${log.hidden}
보고서 중 지금 기준이 잘못 판단한 시험 ${log.misjudged.length}건: ${log.misjudged.map(v => '\n- ' + J(v)).join('')}
</실패 기록>

<시험 권취 보고서>
${reports.map(r => `## ${r.name}\n${r.memo}\n` + r.trials.map(t => J({ id: t.id, 결과: Object.fromEntries(Object.entries(t.outcome).map(([k, v]) => [OUTCOME[k], v === null ? '확인 안 함' : v ? '발생' : '없음'])), 비고: t.note || undefined, 엔진계산: brief(t.m) })).join('\n')).join('\n\n')}
</시험 권취 보고서>${dropped ? `\n\n직전 자식은 실행할 수 없어 버려졌다: ${dropped}` : ''}`) };
}
