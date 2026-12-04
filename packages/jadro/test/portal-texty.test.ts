// Texty stránky portálu: náhrada jazyka, dátumy, mesiace, dni v týždni a veľkosti súborov bez Intl.
// Portal texts: language fallback, dates, months, weekdays and file sizes without Intl.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { daysInMonth, formatDate, formatMonth, formatShortDate, formatSize, isoDate, parseDate, parseMonth, pick, plainText, typesetText, weekday } from '../src/portal/texty.ts';

describe('texty portálu / portal texts', () => {
  it('picks the page language or the default one with its code', () => {
    assert.deepEqual(pick({ sk: 'a', en: 'b' }, 'en', 'sk'), { value: 'b', lang: undefined });
    assert.deepEqual(pick({ sk: 'a' }, 'cs', 'sk'), { value: 'a', lang: 'sk' });
    assert.throws(() => pick({ en: 'b' }, 'cs', 'sk'), TypeError);
    // Zdedené kľúče sa nečítajú. / Inherited keys are ignored.
    assert.throws(() => pick(Object.create({ sk: 'zdedené' }) as { sk?: string }, 'sk', 'sk'), TypeError);
  });

  it('typesets short texts and flattens inline content', () => {
    assert.equal(typesetText('sk', 'Knihy a časopisy'), 'Knihy a časopisy');
    assert.equal(typesetText('en', 'a b'), 'a b');
    assert.equal(plainText([{ type: 'text', text: 'A' }, { type: 'break' }, { type: 'link', href: '/', content: [{ type: 'text', text: 'B' }] }]), 'A B');
  });

  it('parses only real dates and months', () => {
    assert.deepEqual(parseDate('2028-02-29'), { year: 2028, month: 2, day: 29 });
    for (const bad of ['2026-02-29', '2100-02-29', '2026-04-31', '2026-00-10', '2026-13-01', '0999-01-01', '2026-1-1', 7, undefined]) assert.equal(parseDate(bad), undefined, String(bad));
    assert.deepEqual(parseMonth('2027-02'), { year: 2027, month: 2 });
    for (const bad of ['2027-13', '2027-00', '999-01', '2027-2', null]) assert.equal(parseMonth(bad), undefined, String(bad));
    assert.equal(daysInMonth(2000, 2), 29);
    assert.equal(daysInMonth(2026, 11), 30);
    assert.equal(isoDate({ year: 2026, month: 3, day: 7 }), '2026-03-07');
  });

  it('computes weekdays with Monday first', () => {
    assert.equal(weekday(2026, 12, 1), 1, 'Tuesday');
    assert.equal(weekday(2027, 2, 1), 0, 'Monday');
    assert.equal(weekday(2026, 1, 1), 3, 'Thursday');
    assert.equal(weekday(2000, 1, 1), 5, 'Saturday');
    assert.equal(weekday(2023, 1, 1), 6, 'Sunday');
  });

  it('formats dates, months and sizes in each language', () => {
    const date = { year: 2026, month: 11, day: 28 };
    assert.equal(formatDate('sk', date), '28. novembra 2026');
    assert.equal(formatDate('cs', date), '28. listopadu 2026');
    assert.equal(formatDate('en', date), '28 November 2026');
    assert.equal(formatShortDate('sk', date), '28. 11.');
    assert.equal(formatShortDate('en', date), '28 Nov');
    assert.equal(formatMonth('cs', 2026, 12), 'prosinec 2026');
    assert.equal(formatSize('sk', 100), '1 kB');
    assert.equal(formatSize('sk', 524288), '512 kB');
    assert.equal(formatSize('sk', 1048576), '1 MB');
    assert.equal(formatSize('cs', 1258291), '1,2 MB');
    assert.equal(formatSize('en', 1258291), '1.2 MB');
  });
});
