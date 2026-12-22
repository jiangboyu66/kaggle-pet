import test from 'node:test';
import assert from 'node:assert/strict';
import { signAppeal, readAppeal, greetingName } from '../site/js/core/appeal.js';

test('a signed link reads back, and a changed or expired one is refused', async () => {
  const payload = { appealId: 'ap1', donorId: 'd1', billId: 'b1', ladder: [2000, 2500, 3000], expires: 2_000_000 };
  const token = await signAppeal(payload, 'secret');
  assert.deepEqual(await readAppeal(token, 'secret', 1_000_000), payload);
  await assert.rejects(readAppeal(token, 'other secret', 1_000_000), /changed/);
  const [body, sig] = token.split('.');
  await assert.rejects(readAppeal(body.slice(0, -2) + 'AA.' + sig, 'secret', 1_000_000), /changed/);
  await assert.rejects(readAppeal(token, 'secret', 2_000_001), /expired/);
  await assert.rejects(readAppeal(body, 'secret', 1_000_000), /incomplete/);
  await assert.rejects(readAppeal('', 'secret', 1_000_000), /incomplete/);
});

test('a donor is greeted by the whole name, and only when it reads like a name', () => {
  // The first word alone would greet these people as “Tan”, “Encik”, “Dr.” and “Muthu”.
  for (const name of ['Tan Mei Ling', 'Encik Ahmad bin Ali', 'Dr. Siti Aminah', 'Muthu a/l Raman', 'Nurul ’Ain', 'O’Brien-Lee', 'José', '陈美玲']) assert.equal(greetingName(name), name);
  assert.equal(greetingName('  Tan   Mei\tLing '), 'Tan Mei Ling');
  for (const notAName of ['', ' ', 'A', 'D-0042', 'X1', '12345', 'ali@example.com', 'Tan <b>', 'x'.repeat(61), null, undefined, '.. //']) assert.equal(greetingName(notAName), '', String(notAName));
});
