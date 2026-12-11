import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readDevice, updateDevice } from '../src/sync/device';

test('device identity is stable across initial reads', async () => {
  const a = await readDevice();
  const b = await readDevice();
  assert.equal(a.epoch, b.epoch);
  assert.equal(a.enabled, false);
});
test('logout during initial recovery cannot be undone by a stale enable', async () => {
  const beforeRecovery = await readDevice();
  await updateDevice(null, (current) => ({ ...current, enabled: false, session: undefined, epoch: 'logged-out' }));
  assert.equal(await updateDevice(beforeRecovery.epoch, (current) => ({ ...current, enabled: true })), false);
  const actual = await readDevice();
  assert.equal(actual.enabled, false);
  assert.equal(actual.epoch, 'logged-out');
});
test('sync completion or token refresh cannot overwrite a pause in another tab', async () => {
  await updateDevice(null, (current) => ({ ...current, enabled: true, epoch: 'running' }));
  const stale = await readDevice();
  await updateDevice(null, (current) => ({ ...current, enabled: false, epoch: 'paused' }));
  assert.equal(await updateDevice(stale.epoch, (current) => ({ ...current, lastSyncedAt: 999, enabled: true })), false);
  assert.equal((await readDevice()).enabled, false);
  assert.notEqual((await readDevice()).lastSyncedAt, 999);
});
