// Runs against the database in .env.local (the Neon dev branch), never production.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { headlineYear, getTown } from '../src/sentiment.js';

after(() => pool.end());

test('the headline permit year skips a year with too few permits to mean anything', () => {
  const y = (report_year, permits) => ({ report_year, permits });
  assert.equal(headlineYear([y(2025, 4), y(2024, 42)]).report_year, 2024);
  assert.equal(headlineYear([y(2025, 30), y(2024, 42)]).report_year, 2025);
  assert.equal(headlineYear([y(2025, 4), y(2024, 6)]).report_year, 2025, 'with no full year, the latest is shown with its count');
  assert.equal(headlineYear([]), null);
});

test('a town Paydirt has not read is a 404, not an empty page', async () => {
  await assert.rejects(getTown('00000:NOWHERE'), (e) => e.status === 404);
});
