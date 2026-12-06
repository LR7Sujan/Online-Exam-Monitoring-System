import { useAuthStore } from '../store/authStore';
import type { ViolationCode } from '../types/domain';
import type { ViolationReportResponse } from '../hooks/useProctoring';

const API_BASE = import.meta.env.VITE_API_URL ?? '/api';
const IDB_NAME = 'proctoriq_violation_queue';
const IDB_VERSION = 2;
const IDB_STORE = 'pending_violations';
const IDB_SNAPSHOT_STORE = 'pending_snapshots';
const DEBOUNCE_MS = 3000;

export type SnapshotStatus =
  | 'CAPTURED'
  | 'CAMERA_UNAVAILABLE'
  | 'CAPTURE_FAILED'
  | 'UPLOAD_FAILED'
  | 'NOT_APPLICABLE';

export interface QueuedSnapshotItem {
  idempotencyKey: string;
  logId: number;
  snapshot?: string | null;
  snapshotStatus?: SnapshotStatus;
  createdAt: string;
}

export interface QueuedViolationItem {
  idempotencyKey: string;
  sessionId: number;
  code: ViolationCode;
  clientTimestamp: string;
  evidenceMeta: Record<string, unknown>;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'idempotencyKey' });
      }
      if (!db.objectStoreNames.contains(IDB_SNAPSHOT_STORE)) {
        db.createObjectStore(IDB_SNAPSHOT_STORE, { keyPath: 'idempotencyKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function enqueueViolation(item: QueuedViolationItem): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('[ViolationReporter] IndexedDB enqueue failed:', err);
  }
}

async function getQueuedViolations(sessionId?: number): Promise<QueuedViolationItem[]> {
  try {
    const db = await openQueueDb();
    const items = await new Promise<QueuedViolationItem[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result as QueuedViolationItem[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return sessionId ? items.filter((i) => i.sessionId === sessionId) : items;
  } catch {
    return [];
  }
}

async function removeQueuedViolation(idempotencyKey: string): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(idempotencyKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}

async function enqueueSnapshot(item: QueuedSnapshotItem): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_SNAPSHOT_STORE, 'readwrite');
      tx.objectStore(IDB_SNAPSHOT_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('[ViolationReporter] IndexedDB snapshot enqueue failed:', err);
  }
}

async function getQueuedSnapshots(): Promise<QueuedSnapshotItem[]> {
  try {
    const db = await openQueueDb();
    const items = await new Promise<QueuedSnapshotItem[]>((resolve, reject) => {
      const tx = db.transaction(IDB_SNAPSHOT_STORE, 'readonly');
      const req = tx.objectStore(IDB_SNAPSHOT_STORE).getAll();
      req.onsuccess = () => resolve((req.result as QueuedSnapshotItem[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items;
  } catch {
    return [];
  }
}

async function removeQueuedSnapshot(idempotencyKey: string): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_SNAPSHOT_STORE, 'readwrite');
      tx.objectStore(IDB_SNAPSHOT_STORE).delete(idempotencyKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}

export class ViolationReporter {
  private lastSentByCode = new Map<string, number>();
  private lastIncidentByGroup = new Map<string, number>();
  private isFlushing = false;

  public reset(): void {
    this.lastSentByCode.clear();
    this.lastIncidentByGroup.clear();
  }

  /**
   * Deduplicate correlated events within the same incident window (e.g., blur+visibilitychange within 1000ms,
   * or keydown+copy within 350ms). Returns true if this event is a duplicate of a just-reported incident.
   */
  public isDuplicateIncident(groupKey: string, windowMs: number): boolean {
    const now = Date.now();
    const last = this.lastIncidentByGroup.get(groupKey) ?? 0;
    if (last > 0 && now - last < windowMs) {
      return true;
    }
    this.lastIncidentByGroup.set(groupKey, now);
    return false;
  }

  /**
   * Checks 3s per-code debounce ONLY after a send has already occurred.
   * The FIRST event of a code is never debounced.
   */
  public shouldSuppressRepeat(code: ViolationCode): boolean {
    const now = Date.now();
    const lastTs = this.lastSentByCode.get(code) ?? 0;
    if (lastTs > 0 && now - lastTs < DEBOUNCE_MS) {
      return true;
    }
    return false;
  }

  public markSent(code: ViolationCode): void {
    this.lastSentByCode.set(code, Date.now());
  }

  /**
   * Send violation using fetch(..., { keepalive: true }) with navigator.sendBeacon fallback.
   * Queues to IndexedDB if offline or network fails, preserving original idempotencyKey and clientTimestamp.
   */
  public async send(
    sessionId: number,
    code: ViolationCode,
    evidenceMeta: Record<string, unknown>,
    options: { beaconOnUnload?: boolean; snapshotStatus?: SnapshotStatus | null } = {}
  ): Promise<{ ok: boolean; data?: ViolationReportResponse; queued?: boolean }> {
    const token = useAuthStore.getState().token;
    const idempotencyKey = generateIdempotencyKey();
    const clientTimestamp =
      typeof evidenceMeta.timestamp === 'string'
        ? evidenceMeta.timestamp
        : new Date().toISOString();

    const bodyObj = {
      code,
      idempotencyKey,
      clientTimestamp,
      ...(options.snapshotStatus ? { snapshotStatus: options.snapshotStatus } : {}),
      evidenceMeta: {
        ...evidenceMeta,
        timestamp: clientTimestamp,
      },
    };
    const bodyJson = JSON.stringify(bodyObj);
    const url = `${API_BASE}/sessions/${sessionId}/violation`;

    if (options.beaconOnUnload && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        if (typeof fetch === 'function') {
          void fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
              'Idempotency-Key': idempotencyKey,
            },
            body: bodyJson,
            keepalive: true,
          }).catch(() => {});
          return { ok: true };
        }
        const blob = new Blob([bodyJson], { type: 'application/json' });
        navigator.sendBeacon(url, blob);
        return { ok: true };
      } catch {
        // Fall through to standard keepalive fetch / queue
      }
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await enqueueViolation({ idempotencyKey, sessionId, code, clientTimestamp, evidenceMeta });
      return { ok: false, queued: true };
    }

    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'Idempotency-Key': idempotencyKey,
        },
        body: bodyJson,
        keepalive: true,
      });

      const envelope = (await resp.json().catch(() => null)) as {
        success?: boolean;
        data?: ViolationReportResponse;
      } | null;

      if (!resp.ok || !envelope?.success || !envelope.data) {
        if (resp.status >= 500 || resp.status === 0) {
          await enqueueViolation({ idempotencyKey, sessionId, code, clientTimestamp, evidenceMeta });
          return { ok: false, queued: true };
        }
        return { ok: false };
      }

      return { ok: true, data: envelope.data };
    } catch {
      await enqueueViolation({ idempotencyKey, sessionId, code, clientTimestamp, evidenceMeta });
      return { ok: false, queued: true };
    }
  }

  public async flushOfflineQueue(
    sessionId: number,
    onRecoveredResponse?: (data: ViolationReportResponse) => void
  ): Promise<void> {
    if (this.isFlushing) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    this.isFlushing = true;
    try {
      const items = await getQueuedViolations(sessionId);
      const token = useAuthStore.getState().token;
      for (const item of items) {
        try {
          const resp = await fetch(`${API_BASE}/sessions/${item.sessionId}/violation`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
              'Idempotency-Key': item.idempotencyKey,
            },
            body: JSON.stringify({
              code: item.code,
              idempotencyKey: item.idempotencyKey,
              clientTimestamp: item.clientTimestamp,
              evidenceMeta: item.evidenceMeta,
            }),
            keepalive: true,
          });
          if (resp.ok) {
            const env = (await resp.json().catch(() => null)) as {
              success?: boolean;
              data?: ViolationReportResponse;
            } | null;
            await removeQueuedViolation(item.idempotencyKey);
            if (env?.success && env.data && !env.data.ignored && !env.data.debounced && onRecoveredResponse) {
              onRecoveredResponse(env.data);
            }
          } else if (resp.status >= 400 && resp.status < 500) {
            await removeQueuedViolation(item.idempotencyKey);
          }
        } catch {
          // Remain in IndexedDB for next reconnect
          break;
        }
      }
    } finally {
      this.isFlushing = false;
    }
  }

  private async patchSnapshotWithRetry(
    logId: number,
    payload: { snapshot?: string | null; snapshotStatus?: SnapshotStatus },
    idempotencyKey: string
  ): Promise<{ ok: boolean; snapshotUrl?: string | null; retryable?: boolean }> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, retryable: true };
    }
    try {
      const token = useAuthStore.getState().token;
      const resp = await fetch(`${API_BASE}/logs/${logId}/snapshot`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(payload),
      });
      const env = (await resp.json().catch(() => null)) as {
        success?: boolean;
        data?: { snapshotUrl?: string | null };
      } | null;
      if (resp.ok && env?.success) {
        return { ok: true, snapshotUrl: env.data?.snapshotUrl ?? null };
      }
      if (resp.status >= 500 || resp.status === 0) {
        return { ok: false, retryable: true };
      }
      return { ok: false, retryable: false };
    } catch {
      return { ok: false, retryable: true };
    }
  }

  public uploadSnapshotInBackground(
    logId: number,
    snapshot: Promise<string | null> | string | null | undefined,
    onUploaded?: (snapshotUrl: string | null, snapshotStatus?: SnapshotStatus) => void,
    hadCamera = true
  ): void {
    void (async () => {
      const idempotencyKey = generateIdempotencyKey();
      try {
        const snap =
          snapshot === null || snapshot === undefined
            ? null
            : typeof snapshot === 'string'
              ? snapshot
              : await snapshot;

        if (!snap) {
          if (!hadCamera) {
            return;
          }
          const statusRes = await this.patchSnapshotWithRetry(
            logId,
            { snapshotStatus: 'CAPTURE_FAILED' },
            idempotencyKey
          );
          if (statusRes.ok) {
            onUploaded?.(null, 'CAPTURE_FAILED');
          } else if (statusRes.retryable) {
            await enqueueSnapshot({
              idempotencyKey,
              logId,
              snapshotStatus: 'CAPTURE_FAILED',
              createdAt: new Date().toISOString(),
            });
          }
          return;
        }

        const res = await this.patchSnapshotWithRetry(
          logId,
          { snapshot: snap, snapshotStatus: 'CAPTURED' },
          idempotencyKey
        );
        if (res.ok) {
          onUploaded?.(res.snapshotUrl ?? null, 'CAPTURED');
          return;
        }
        if (res.retryable) {
          await enqueueSnapshot({
            idempotencyKey,
            logId,
            snapshot: snap,
            snapshotStatus: 'CAPTURED',
            createdAt: new Date().toISOString(),
          });
          onUploaded?.(null, 'UPLOAD_FAILED');
        }
      } catch (err) {
        console.warn('[ViolationReporter] Background snapshot upload failed:', err);
      }
    })();
  }

  public async flushOfflineSnapshotQueue(
    onUploaded?: (logId: number, snapshotUrl: string | null, snapshotStatus?: SnapshotStatus) => void
  ): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const items = await getQueuedSnapshots();
    for (const item of items) {
      const res = await this.patchSnapshotWithRetry(
        item.logId,
        {
          ...(item.snapshot ? { snapshot: item.snapshot } : {}),
          ...(item.snapshotStatus ? { snapshotStatus: item.snapshotStatus } : {}),
        },
        item.idempotencyKey
      );
      if (res.ok) {
        await removeQueuedSnapshot(item.idempotencyKey);
        onUploaded?.(item.logId, res.snapshotUrl ?? null, item.snapshotStatus ?? 'CAPTURED');
      } else if (!res.retryable) {
        await removeQueuedSnapshot(item.idempotencyKey);
      } else {
        break;
      }
    }
  }
}

export const violationReporter = new ViolationReporter();
