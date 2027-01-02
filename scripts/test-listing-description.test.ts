import assert from 'node:assert/strict';
import { test } from 'node:test';
import { descriptionParagraphs } from '../lib/officers/description';
import { listingHref, listingsHref, listingStatus } from '../src/app/(workspace)/officers/listing-status';

test('descriptionParagraphs turns editor Markdown into plain paragraphs', () => {
  const markdown = [
    '## What to expect',
    '',
    'A **hands-on** session with [slides](https://example.com) and `code`.',
    '',
    '- Bring a laptop',
    '- [ ] Install Python',
    '',
    '> Pizza provided',
    '',
    '---',
  ].join('\n');
  assert.deepEqual(descriptionParagraphs(markdown), [
    'What to expect',
    'A hands-on session with slides and code.',
    'Bring a laptop\nInstall Python',
    'Pizza provided',
  ]);
});

test('descriptionParagraphs keeps plain-text descriptions as they were', () => {
  assert.deepEqual(descriptionParagraphs('First line\nsecond line\r\n\r\nNext paragraph'), [
    'First line\nsecond line',
    'Next paragraph',
  ]);
  assert.equal(descriptionParagraphs('   \n\n  '), undefined);
});

test('listingStatus: drafts, live listings and ones whose last day has passed', () => {
  const base = { kind: 'event' as const, published: true, start_date: '2027-01-10', end_date: null };
  assert.equal(listingStatus({ ...base, published: false }, '2027-01-01'), 'Draft');
  assert.equal(listingStatus(base, '2027-01-10'), 'Published');
  assert.equal(listingStatus(base, '2027-01-11'), 'Past');
  assert.equal(listingStatus({ ...base, end_date: '2027-01-12' }, '2027-01-11'), 'Published');
  assert.equal(
    listingStatus({ kind: 'opportunity', published: true, start_date: null, end_date: '2027-01-01' }, '2027-01-02'),
    'Closed'
  );
  assert.equal(
    listingStatus({ kind: 'opportunity', published: true, start_date: null, end_date: null }, '2030-01-01'),
    'Published'
  );
});

test('listing page links', () => {
  assert.equal(listingHref('event', 12), '/dashboard/events/12');
  assert.equal(listingHref('opportunity', 'new'), '/dashboard/opportunities/new');
  assert.equal(listingsHref('event'), '/dashboard');
  assert.equal(listingsHref('opportunity'), '/dashboard?view=opportunities');
});
