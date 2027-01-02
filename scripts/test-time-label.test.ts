import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDuration, formatTimeLabel, parseTimeInput, parseTimeLabel } from '../lib/officers/time-label';

test('formatTimeLabel writes AM/PM once when both times share it', () => {
  assert.equal(formatTimeLabel('17:00', '18:30'), '5:00–6:30 PM');
  assert.equal(formatTimeLabel('11:00', '13:00'), '11:00 AM–1:00 PM');
  assert.equal(formatTimeLabel('12:00', null), '12:00 PM');
  assert.equal(formatTimeLabel('00:15'), '12:15 AM');
  assert.equal(formatTimeLabel(null, '10:00'), '');
});

test('parseTimeLabel reads picker labels and older hand-typed ones', () => {
  assert.deepEqual(parseTimeLabel('5:00–6:30 PM'), { start: '17:00', end: '18:30' });
  assert.deepEqual(parseTimeLabel('11:00AM - 12:00 PM'), { start: '11:00', end: '12:00' });
  assert.deepEqual(parseTimeLabel('8:00AM - 7:00 PM'), { start: '08:00', end: '19:00' });
  assert.deepEqual(parseTimeLabel('11:00–1:00 PM'), { start: '11:00', end: '13:00' });
  assert.deepEqual(parseTimeLabel('6pm to 8 pm'), { start: '18:00', end: '20:00' });
  assert.deepEqual(parseTimeLabel('5:00 PM'), { start: '17:00', end: null });
  for (const label of ['', 'TBA', 'All day', '5:00', '13:00 PM', '5:75 PM', '5–6']) {
    assert.equal(parseTimeLabel(label), null, label);
  }
});

test('every label the picker writes parses back to the same times', () => {
  for (let start = 0; start < 1440; start += 45) {
    for (const length of [0, 15, 60, 150]) {
      const startClock = `${String(Math.floor(start / 60)).padStart(2, '0')}:${String(start % 60).padStart(2, '0')}`;
      const endMinutes = start + length;
      if (endMinutes >= 1440) continue;
      const endClock = length
        ? `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`
        : null;
      assert.deepEqual(parseTimeLabel(formatTimeLabel(startClock, endClock)), { start: startClock, end: endClock });
    }
  }
});

test('parseTimeInput understands quick typing', () => {
  assert.equal(parseTimeInput('5'), '17:00');
  assert.equal(parseTimeInput('9'), '09:00');
  assert.equal(parseTimeInput('5:30p'), '17:30');
  assert.equal(parseTimeInput('530pm'), '17:30');
  assert.equal(parseTimeInput('17:30'), '17:30');
  assert.equal(parseTimeInput('12'), '12:00');
  assert.equal(parseTimeInput('noon'), '12:00');
  assert.equal(parseTimeInput('7a'), '07:00');
  // an end time reads as the next one after the start
  assert.equal(parseTimeInput('1', '11:00'), '13:00');
  assert.equal(parseTimeInput('11', '09:00'), '11:00');
  assert.equal(parseTimeInput('8', '18:00'), '20:00');
  for (const input of ['', 'soon', '25', '5:99', '13pm']) assert.equal(parseTimeInput(input), null, input);
});

test('formatDuration', () => {
  assert.equal(formatDuration(30), '30 min');
  assert.equal(formatDuration(60), '1 hr');
  assert.equal(formatDuration(90), '1.5 hrs');
  assert.equal(formatDuration(135), '2.25 hrs');
});
