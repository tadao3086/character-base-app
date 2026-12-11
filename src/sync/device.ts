import { openDB } from 'idb';
import type { SyncConfig, SyncSession, SyncSnapshot } from './types';

export interface DeviceState {
  config?: SyncConfig;
  session?: SyncSession;
  binding?: string;
  enabled: boolean;
  epoch: string;
  base: SyncSnapshot | null;
  lastSyncedAt?: number;
  remoteRevision?: number;
}
const blank = (): DeviceState => ({ enabled: false, epoch: crypto.randomUUID(), base: null });
let promise: ReturnType<typeof openDB> | undefined;
export const deviceDB = () => promise ??= openDB('character-base-cloud-sync', 1, {
  upgrade(db) { db.createObjectStore('private'); },
});
export async function readDevice(): Promise<DeviceState> {
  const db = await deviceDB();
  const tx = db.transaction('private', 'readwrite');
  let state = await tx.store.get('device') as DeviceState | undefined;
  if (!state) { state = blank(); await tx.store.put(state, 'device'); }
  await tx.done;
  return state;
}
/** Compare and replace under ONE IndexedDB lock, including other browser tabs. */
export async function updateDevice(epoch: string | null, change: (state: DeviceState) => DeviceState): Promise<boolean> {
  const db = await deviceDB();
  const tx = db.transaction('private', 'readwrite');
  const current = (await tx.store.get('device')) as DeviceState | undefined;
  const state = current ?? blank();
  if (epoch !== null && state.epoch !== epoch) { await tx.done; return false; }
  await tx.store.put(change(state), 'device');
  await tx.done;
  return true;
}
