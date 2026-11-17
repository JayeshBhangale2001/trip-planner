import { describe, it, expect } from 'vitest';
import { formula } from './formula';
const context = {
  property: (name: string) => ({ Price: 20, Qty: 3, Done: true, Title: 'Travel' })[name] ?? null,
  now: new Date('2026-11-17T12:30:00Z'),
};
describe('bounded formula interpreter', () => {
  it.each([
    ['map([1,2,3], current * 2)', [2, 4, 6]],
    ['filter([1,2,3], current > 1)', [2, 3]],
    ['map([2,4], current + index)', [2, 5]],
    ['find([1,2,3], current > 1)', 2],
    ['some([1,2], current > 1)', true],
    ['every([1,2], current > 0)', true],
    ['flat([[1,2],[3]])', [1, 2, 3]],
    ['sort([3,1,2])', [1, 2, 3]],
    ['reverse([1,2])', [2, 1]],
    ['2 + 3 * 4', 14],
    ['(2 + 3) * 4', 20],
    ['2 ^ 3 ^ 2', 512],
    ['-2 + +4', 2],
    ['10 % 3', 1],
    ['prop("Price") * prop("Qty")', 60],
    ['if(prop("Done"), "Ready", 1/0)', 'Ready'],
    ['false and 1/0', false],
    ['true OR false', null],
    ['true || false && false', true],
    ['not false', true],
    ['!true', false],
    ['2 >= 2 and 3 != 4', true],
    ['2 < 1 or 4 <= 4', true],
    ['false ? 1/0 : 7', 7],
    ['ifs(false, 1, true, 2, 3)', 2],
    ['"Total: " + 60', 'Total: 60'],
    ['concat("a", "b", 1)', 'ab1'],
    ['lower("TRIP")', 'trip'],
    ['upper("trip")', 'TRIP'],
    ['trim(" trip ")', 'trip'],
    ['length("abc")', 3],
    ['contains([1,2,3], 2)', true],
    ['contains("travel", "ave")', true],
    ['startsWith("travel", "tr")', true],
    ['endsWith("travel", "el")', true],
    ['substring("travel", 1, 4)', 'rav'],
    ['replaceAll("a-a", "a", "b")', 'b-b'],
    ['replace("a-a", "a", "b")', 'b-a'],
    ['join(split("a,b", ","), " / ")', 'a / b'],
    ['unique([1,1,2])', [1, 2]],
    ['first([1,2])', 1],
    ['last([1,2])', 2],
    ['at([1,2], 1)', 2],
    ['sum([2,4,6])', 12],
    ['mean(2,4,6)', 4],
    ['min([2,4])', 2],
    ['max(2,4)', 4],
    ['round(1.2345,2)', 1.23],
    ['floor(2.9)', 2],
    ['ceil(2.1)', 3],
    ['abs(-4)', 4],
    ['sqrt(16)', 4],
    ['pow(2,3)', 8],
    ['empty([])', true],
    ['empty(0)', false],
    ['toNumber("42")', 42],
    ['format(false)', 'false'],
    ['today()', '2026-11-17'],
    ['now()', '2026-11-17T12:30:00.000Z'],
    ['dateBetween("2026-11-17", "2026-11-10", "days")', 7],
    ['dateAdd("2026-11-17", 2, "days")', '2026-11-19T00:00:00.000Z'],
    ['dateSubtract("2026-11-17", 1, "months")', '2026-10-17T00:00:00.000Z'],
    ['formatDate("2026-11-17", "DD/MM/YYYY")', '17/11/2026'],
    ['year("2026-11-17")', 2026],
    ['month("2026-11-17")', 11],
    ["'it\\'s fine'", "it's fine"],
    ['[1, true, null, "x"]', [1, true, null, 'x']],
    ['= prop("Qty") + 1', 4],
  ])('%s', (source, expected) => {
    if (expected === null && source === 'true OR false') {
      expect(() => formula(source, context)).toThrow();
      return;
    }
    expect(formula(source, context)).toEqual(expected);
  });
  it.each([
    'current',
    'map(1, current)',
    'window.location',
    'globalThis',
    'eval("alert(1)")',
    'constructor("return 1")',
    'prop("Price").constructor',
    '1/0',
    '1%',
    'if(',
    'unknown(1)',
    'toNumber("bad")',
    'parseDate("bad")',
    'dateAdd("2026-11-17", 1, "bogus")',
    'sqrt(-1)',
    '2 ** 3',
    '"unclosed',
  ])('rejects %s', (source) => expect(() => formula(source, context)).toThrow());
  it('bounds source, tokens and recursion', () => {
    expect(() => formula('1+'.repeat(3000), context)).toThrow();
    expect(() => formula('1+'.repeat(300) + '1', context)).toThrow();
    expect(() => formula('('.repeat(45) + '1' + ')'.repeat(45), context)).toThrow();
  });
});
