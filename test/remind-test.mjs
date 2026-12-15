import assert from 'node:assert/strict';
import { todayIn, dueWords, reminderText } from '../src/remind.js';
import { parseJSON } from '../src/util.js';

// 05:35 UTC is 08:35 in Istanbul (UTC+3, no DST) → same calendar day; 22:30 UTC is already tomorrow there.
assert.equal(todayIn('Europe/Istanbul', new Date('2026-11-09T05:35:00Z')), '2026-11-09');
assert.equal(todayIn('Europe/Istanbul', new Date('2026-11-09T22:30:00Z')), '2026-11-10');
assert.equal(todayIn('America/New_York', new Date('2026-11-09T03:30:00Z')), '2026-11-08');
assert.equal(todayIn('', new Date('2026-11-09T05:35:00Z')), '2026-11-09');

const words = [
  { id: 'a', term: 'perennial', due: '2026-11-03', createdAt: '2026-10-30T10:08:33Z' },
  { id: 'b', term: 'طعن (ta\'n)', due: '2026-11-01', createdAt: '2026-10-30T10:09:54Z' },
  { id: 'c', term: 'later', due: '2026-12-01', createdAt: '2026-10-30T10:00:00Z' },
  { id: 'd', term: 'nodue', createdAt: '2026-11-01T00:00:00Z' },
  { id: 'e', term: 'ممرّ (memer)', due: '2026-11-03', createdAt: '2026-10-30T10:08:03Z' },
  { id: 'f', term: 'congregation', due: '2026-11-09', createdAt: '2026-10-30T10:11:51Z' },
];
const due = dueWords(words, '2026-11-09');
assert.deepEqual(due.map((w) => w.id).sort(), ['a', 'b', 'd', 'e', 'f']);
assert.equal(reminderText(due), 'Good morning! 5 words to review today: nodue, طعن (ta\'n), ممرّ (memer)…');
assert.equal(reminderText([words[0]]), 'Good morning! 1 word to review today: perennial');
assert.equal(reminderText(due.slice(0, 3)), 'Good morning! 3 words to review today: nodue, طعن (ta\'n), perennial');
assert.deepEqual(dueWords(null, '2026-11-09'), []);

assert.deepEqual(parseJSON('{"a":1}'), { a: 1 });
assert.deepEqual(parseJSON('```json\n[{"x":"y"}]\n```'), [{ x: 'y' }]);
assert.deepEqual(parseJSON('Sure! Here it is: {"en":"a","tr":"b"} hope that helps'), { en: 'a', tr: 'b' });
assert.equal(parseJSON('no json here'), undefined);
assert.equal(parseJSON(''), undefined);
console.log('remind + parseJSON OK');
import { timeIn, remindDue, validTime } from '../src/remind.js';
assert.equal(timeIn('Europe/Istanbul', new Date('2026-11-14T05:35:00Z')), '08:35');
assert.equal(timeIn('Europe/Berlin', new Date('2026-11-14T07:35:00Z')), '08:35');
assert.equal(remindDue('08:35', '08:35', null, 'd'), true); assert.equal(remindDue('08:30', '08:35', null, 'd'), false); assert.equal(remindDue('09:00', '08:35', 'd', 'd'), false);
assert.ok(validTime('07:05') && !validTime('7:05') && !validTime('24:00'));
console.log('time helpers OK');

// evening review: added today (in the phone's time zone), missed today, or due and not reviewed yet
{
  const { eveningWords, eveningText } = await import('../src/remind.js');
  const ws = [
    { id: 'n', term: 'neu', createdAt: '2026-11-09T20:00:00Z', due: '2026-11-10' },            // 23:00 Istanbul: added today
    { id: 'y', term: 'gestern', createdAt: '2026-11-08T20:59:00Z', due: '2026-11-10' },        // 23:59 the day before
    { id: 'm', term: 'verpasst', createdAt: '2026-10-01T10:00:00Z', due: '2026-11-10', lastReview: '2026-11-09', lastResult: 'miss' },
    { id: 'k', term: 'gewusst', createdAt: '2026-10-01T10:00:00Z', due: '2026-11-12', lastReview: '2026-11-09', lastResult: 'ok' },
    { id: 'o', term: 'offen', createdAt: '2026-10-01T10:00:00Z', due: '2026-11-08', lastReview: '2026-11-05', lastResult: 'ok' },
  ];
  assert.deepEqual(eveningWords(ws, '2026-11-09', 'Europe/Istanbul').map((w) => w.id).sort(), ['m', 'n', 'o']);
  assert.match(eveningText(eveningWords(ws, '2026-11-09', 'Europe/Istanbul')), /^Good evening! 2 minutes before bed: 3 words from today: /);
  assert.equal(eveningText([ws[0]]), 'Good evening! 2 minutes before bed: 1 word from today: neu');
}
