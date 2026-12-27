// 시험 권취 보고서(엑셀)를 읽어 설계와 결과로 바꾼다. 양식은 열 이름으로 찾으므로 열 순서는 상관없다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readXlsx from 'read-excel-file/node';
import { evaluate, normalize, PRESET } from '../engine/design.js';
import { ROOT } from '../src/sandbox.js';

export const INBOX = path.join(ROOT, '시험보고서'), WAITING = path.join(ROOT, '대기');
export const COLUMNS = ['시험번호', '셀지름(mm)', '맨드릴지름(mm)', '양극코팅 한 면(µm)', '알루미늄박(µm)', '구리박(µm)', '분리막(µm)', '양극장력 안쪽(N)', '양극장력 12%(N)', '양극장력 45%(N)', '양극장력 바깥(N)', '음극/양극 장력비', '분리막장력 안쪽(N)', '분리막장력 12%(N)', '분리막장력 45%(N)', '분리막장력 바깥(N)', '전극 균열', '층 밀림', '분리막 손상', '비고'];
export const OUTCOME = { crack: '전극 균열', slip: '층 밀림', separator: '분리막 손상' };
const problems = {}, base = f => problems[f] ||= normalize({ format: f, objective: 'min_foil_compression' });
export function toDesign(r) { return { format: String(r['셀지름(mm)']), d: { n: 0, core: r['맨드릴지름(mm)'], coat: r['양극코팅 한 면(µm)'], cFoil: r['알루미늄박(µm)'], aFoil: r['구리박(µm)'], sep: r['분리막(µm)'], tf: [r['양극장력 안쪽(N)'], r['양극장력 12%(N)'], r['양극장력 45%(N)'], r['양극장력 바깥(N)']], ratio: r['음극/양극 장력비'], ts: [r['분리막장력 안쪽(N)'], r['분리막장력 12%(N)'], r['분리막장력 45%(N)'], r['분리막장력 바깥(N)']] } }; }
export const simulate = ({ format, d }) => PRESET[format] ? evaluate(base(format), d) : null; // 시험 조건을 엔진으로 계산
const mark = v => { const s = String(v ?? '').trim().toUpperCase(); return ['O', 'ㅇ', '있음', '발생', 'Y', '1', 'TRUE'].includes(s) ? true : ['X', '없음', '정상', 'N', '0', 'FALSE'].includes(s) ? false : null; };
export async function readReport(file) {
  const got = await readXlsx(file), rows = Array.isArray(got[0]) ? got : got[0].data, h = rows.findIndex(r => r.some(c => c === '시험번호')); if (h < 0) throw new Error(`${path.basename(file)}: '시험번호' 열이 없습니다`);
  const head = rows[h].map(c => String(c ?? '').trim()), missing = COLUMNS.slice(0, 16).filter(c => !head.includes(c)); if (missing.length) throw new Error(`${path.basename(file)}: 열이 없습니다 (${missing.join(', ')})`);
  const trials = [], skipped = [];
  for (const row of rows.slice(h + 1)) {
    if (row.every(c => c === null || c === '')) continue;
    const r = Object.fromEntries(head.map((k, i) => [k, row[i]])), x = toDesign(r), nums = [x.d.core, x.d.coat, x.d.cFoil, x.d.aFoil, x.d.sep, x.d.ratio, ...x.d.tf, ...x.d.ts], m = nums.every(v => typeof v === 'number' && v > 0) ? simulate(x) : null;
    if (!m) { skipped.push(String(r['시험번호'])); continue; }
    trials.push({ id: String(r['시험번호']), format: x.format, m, outcome: Object.fromEntries(Object.entries(OUTCOME).map(([k, c]) => [k, mark(r[c])])), note: String(r['비고'] ?? '').slice(0, 200) });
  }
  return { name: path.basename(file, '.xlsx'), memo: rows.slice(0, h).flat().filter(Boolean).map(String).join(' / ').slice(0, 500), trials, skipped };
}
export const hash = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
export const files = dir => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.xlsx') && !f.startsWith('~$')).sort().map(f => path.join(dir, f)) : [];
export const readAll = () => Promise.all(files(INBOX).map(readReport));
