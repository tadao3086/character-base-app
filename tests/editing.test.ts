import test from 'node:test';
import assert from 'node:assert/strict';
import { holdPendingEdit, hasPendingEdits } from '../src/sync/editing';
test('incoming sync waits for every pending auto-save, including failed saves', () => {
  assert.equal(hasPendingEdits(), false);
  const first = holdPendingEdit(), second = holdPendingEdit();
  assert.equal(hasPendingEdits(), true);
  first(); first();
  assert.equal(hasPendingEdits(), true);
  second();
  assert.equal(hasPendingEdits(), false);
});
