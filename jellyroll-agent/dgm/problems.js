// 잠긴 시험 문제. 보이는 문제는 실패 이유를 알려 주고, 숨긴 문제는 점수만 고르는 데 쓰고, 마지막 시험은 고르는 데도 쓰지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { normalize } from '../engine/design.js';
import { ROOT } from '../src/sandbox.js';
const L = { foil: 'min_foil_compression', mandrel: 'min_mandrel_pressure', tight: 'max_mid_pressure' };
const set = (group, list) => list.map(([format, length_mm, o]) => ({ id: `${format}mm-${length_mm}-${o}`, group, raw: { format, length_mm, objective: L[o], ranges: [], limits: [] } }));
export const PROBLEMS = [
  ...set('visible', [[46, 3300, 'foil'], [21, 890, 'foil'], [46, 3300, 'tight'], [18, 650, 'mandrel'], [46, 2900, 'mandrel']]),
  ...set('hidden', [[18, 650, 'foil'], [21, 890, 'tight'], [46, 3500, 'foil'], [21, 820, 'mandrel'], [18, 560, 'tight']]),
  ...set('exam', [[18, 560, 'foil'], [21, 950, 'foil'], [46, 3100, 'mandrel'], [46, 3000, 'tight'], [21, 850, 'mandrel'], [18, 620, 'tight']]),
];
export const problem = x => normalize(structuredClone(x.raw));
export const oracle = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'dgm/oracle.json'), 'utf8')); // 실패 조건을 다 알 때 얻는 최고 개선율
export const EVALS = 1500;
