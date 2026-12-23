import { expect, it } from 'vitest';
import { toCsv } from '../src/csv';

it('writes CSV that Excel reads as text, without running formulas', () => {
  expect(toCsv([['नाम', 'Reason'], ['Kumar, "Ravi"', '=1+1'], [80, null]])).toBe('\uFEFFनाम,Reason\r\n"Kumar, ""Ravi""",\'=1+1\r\n80,\r\n');
  expect(toCsv([[-5]])).toBe('\uFEFF-5\r\n');
});
