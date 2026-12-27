// Claude Code를 창 없이 띄워(claude -p) 묻는다. 이미 로그인된 Claude Code를 쓰므로 API 키가 필요 없다.
// 도구, 설정, MCP를 모두 끄고 빈 폴더에서 실행해 파일이나 명령에 손댈 수 없게 한다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

export function findClaude() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const win = process.platform === 'win32';
  for (const d of (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean)) {
    for (const f of win ? ['claude.exe', 'node_modules/@anthropic-ai/claude-code/bin/claude.exe'] : ['claude']) { const p = path.join(d, f); if (fs.existsSync(p)) return p; }
  }
  return null;
}
// 다른 Claude Code 안에서 실행됐을 때 그 세션의 정보가 새 프로세스로 넘어가지 않게 한다. 로그인과 플랫폼 설정은 남긴다.
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_CODE_(?!OAUTH|USE_|SKIP_|GIT_BASH).*)$/.test(k)));
let home;
export function headlessAsk({ bin, pre = [], model, system, effort = 'medium', timeout = 240000, usage }) {
  const once = (schema, prompt) => new Promise((ok, no) => {
    home ||= fs.mkdtempSync(path.join(os.tmpdir(), 'jellyroll-claude-'));
    const { $schema, ...json } = z.toJSONSchema(schema), args = [...pre, '-p', '--output-format', 'json', '--json-schema', JSON.stringify(json), '--model', model, '--effort', effort, '--tools', '', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--system-prompt', system];
    const c = spawn(bin, args, { cwd: home, env: cleanEnv(), windowsHide: true }); let out = '', err = '', late = false;
    const timer = setTimeout(() => { late = true; c.kill(); }, timeout);
    c.stdout.setEncoding('utf8').on('data', d => out += d); c.stderr.setEncoding('utf8').on('data', d => err += d);
    c.on('error', e => { clearTimeout(timer); no(new Error(`Claude Code를 실행하지 못했습니다: ${e.message}`)); });
    c.on('close', code => {
      clearTimeout(timer); if (late) return no(new Error('Claude가 제한 시간 안에 답하지 않았습니다.'));
      let j; try { j = JSON.parse(out); } catch { return no(new Error(`Claude Code가 오류로 끝났습니다(${code}): ${(err || out).trim().slice(0, 300)}`)); }
      usage.calls++; usage.usd += j.total_cost_usd || 0; for (const m of Object.values(j.modelUsage || {})) { usage.input += (m.inputTokens || 0) + (m.cacheReadInputTokens || 0) + (m.cacheCreationInputTokens || 0); usage.output += m.outputTokens || 0; }
      if (j.is_error) return no(new Error(/log ?in|authenticat|oauth/i.test(j.result || '') ? 'Claude Code에 로그인되어 있지 않습니다. 터미널에서 claude를 실행해 로그인해 주세요.' : `Claude Code 오류: ${String(j.result || j.subtype).slice(0, 300)}`));
      const r = schema.safeParse(j.structured_output); r.success ? ok(r.data) : no(Object.assign(new Error('Claude의 답이 정해진 형식과 다릅니다.'), { retry: true }));
    });
    c.stdin.on('error', () => {}); c.stdin.end(prompt);
  });
  return async (schema, prompt) => { try { return await once(schema, prompt); } catch (e) { if (!e.retry) throw e; return once(schema, prompt); } };
}
