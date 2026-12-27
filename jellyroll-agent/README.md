# 젤리롤 설계 에이전트

말로 적은 요구를 Claude가 설계 문제로 바꾸고, Hakiel 응력 엔진으로 전략 트리를 탐색해 설계안을 찾는다.

## 실행

```
npm install
node src/server.js             # Claude 사용. 로그인된 Claude Code가 있으면 그것을 쓴다
node src/server.js --demo      # 연습 모드. Claude 없이 정해진 규칙이 답한다
node test/run.js               # 자동 시험. Claude 사용량이 들지 않는다
node test/experiment.js cold   # 실제 Claude로 한 번 풀어 점수를 잰다. Claude 사용량이 든다
```

브라우저에서 http://localhost:4646 을 연다. 이 컴퓨터에서만 접속된다.

## Claude 연결

방식은 둘이고, 하는 일은 같다. 모델은 모두 `claude-opus-5-6`이며 데이터 30일 보관이 필요하다.

| 방식 | 켜는 법 | 필요한 것 |
|---|---|---|
| headless (기본) | `--headless` | 로그인된 Claude Code. 창 없이 `claude -p`를 띄우며, 도구와 설정을 모두 끄고 빈 폴더에서 실행한다. 사용량은 그 로그인의 요금제에 잡힌다 |
| SDK | `--sdk` | Console 로그인이나 API 키. API 요금이 든다. Claude가 거절하면 다른 모델이 이어받도록(`fallbacks`) 켜 두었다 |

SDK용 로그인:

```
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

프롬프트는 `src/llm.js`, headless 실행은 `src/headless.js`에 있다. `ANTHROPIC_API_KEY`가 설정되어 있으면 headless도 그 키를 쓸 수 있다.

## 누가 무엇을 하나

| 일 | 담당 | 파일 |
|---|---|---|
| 요구 해석, 전략 제안, 비평, 설명 | Claude | `src/llm.js`, `src/headless.js` |
| 트리에서 다음 노드 고르기 | 코드 | `src/search.js` |
| 숫자 최적화, 물성을 바꿔 가며 채점 | 코드와 엔진 | `src/worker.js`, `engine/` |
| 지식 저장과 고정 시험 | 코드 | `src/evolve.js` |

## 진화하는 것과 잠긴 것

- 자동으로 쌓임: `knowledge/experience.jsonl`(경험), `knowledge/strategies.json`(전략)
- 고정 시험을 통과하고 사람이 승인해야 쌓임: `knowledge/checks.json`(검사식). 화면에서 되돌릴 수 있다.
- 잠김: `engine/` 전체. 파일이 바뀌면 `engine/lock.json`과 어긋나 서버가 시작되지 않는다. 사람이 일부러 고쳤다면 시험을 확인한 뒤 `node -e "import('./src/evolve.js').then(m => m.writeLock())"`로 다시 잠근다.

연습 모드의 지식은 `knowledge-demo/`에 따로 쌓인다.

## 지금까지 잰 효과 (2026-12-27, 실제 Claude)

목표는 포일 눌림 최소, 숫자는 기준 설계 대비 평균 개선율, 조건마다 3번씩. 추가 검사 두 가지(장력 비 2배 이하, 굽힘 5.34% 이하)는 모든 실행에 똑같이 적용했다.

| 문제 | 조건 | 1단계 뒤 | 트리 최고 | 다듬은 뒤 |
|---|---|---|---|---|
| 46 mm, 3300 mm | 지식 없음 | 34~38% | 40~48% | 재지 않음 |
| 46 mm, 3300 mm | 같은 문제의 지식 있음 | 49~50% | 50~51% | 재지 않음 |
| 46 mm, 3300 mm | LLM 없는 최적화 | | 52% | |
| 21 mm, 890 mm | 지식 없음 | 38~39% | 39~41% | 40~42% |
| 21 mm, 890 mm | 46 mm에서 배운 지식 있음 | 37~42% | 38~42% | 41~42% |
| 21 mm, 890 mm | LLM 없는 최적화 | | 39~41% | |

- 같은 문제에서는 쌓인 지식이 도움이 됐다. 다른 규격으로 옮겼을 때는 차이가 보이지 않았다.
- 점수만 보면 LLM 없는 최적화와 비슷하다. LLM이 더한 것은 엔진에 없는 위험을 찾아 만든 검사식이다.

## 한계

- 저압 눌림 강성과 장력 기본값은 가정이다. 결과는 절대값보다 설계끼리의 비교로 본다.
- 양극 합제 길이는 평균 감김 길이로 계산한다. 양극과 음극의 길이 차이, 탭, 여유 길이는 따로 다루지 않는다.
- 층 미끄러짐, 주름, 충방전 팽창은 엔진에 없다.
