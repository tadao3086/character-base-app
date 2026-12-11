import type { StoreName } from '../db/types';

export type SyncRow = Record<string, unknown>;
export interface FileRef { path: string; hash: string; mime: string; size: number }
export interface SyncSnapshot {
  formatVersion: number;
  stores: Partial<Record<StoreName, SyncRow[]>>;
  files: Record<string, { original: FileRef; thumb?: FileRef }>;
}
export interface CloudState { revision: number; snapshot: SyncSnapshot | null }
export interface SyncConfig { url: string; publicKey: string }
export interface SyncSession { access_token: string; refresh_token: string; expires_at: number; user: { id: string; email?: string } }
export interface CloudTransport {
  read(known?: CloudState): Promise<CloudState>;
  write(expectedRevision: number, snapshot: SyncSnapshot): Promise<CloudState>;
  upload(ref: FileRef, blob: Blob): Promise<void>;
  download(ref: FileRef): Promise<Blob>;
}
export interface MergeConflict { store: string; id: string }
export interface MergeResult { snapshot: SyncSnapshot | null; conflicts: MergeConflict[] }
export interface LocalCapture { snapshot: SyncSnapshot; blobs: Map<string, Blob>; deviceSettings?: SyncRow[] }
export interface SyncStatus {
  phase: 'off' | 'idle' | 'syncing' | 'synced' | 'conflict' | 'error';
  lastSyncedAt?: number;
  message?: string;
  conflicts?: MergeConflict[];
}
