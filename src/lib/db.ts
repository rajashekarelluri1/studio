import { openDB, type IDBPDatabase } from 'idb';
import type { ActivityRecord, ExportRecord, MediaRecord, ProjectMeta, ProjectRecord, User } from './types';

// All data lives in IndexedDB on this device. Every query is scoped by userId so
// one account can never list or open another account's projects, media or exports.

interface Session { token: string; userId: string; expires: number }

let dbp: Promise<IDBPDatabase> | null = null;

// If the browser blocks IndexedDB (some private modes and sandboxed frames),
// fall back to an in-memory implementation and tell the UI storage is temporary.
export let storageIsTemporary = false;
async function ensureIDB() {
  try {
    await new Promise<void>((res, rej) => {
      const r = indexedDB.open('elluri-probe');
      r.onsuccess = () => { r.result.close(); res(); };
      r.onerror = () => rej(r.error);
      setTimeout(() => rej(new Error('timeout')), 4000);
    });
  } catch {
    const fake = await import('fake-indexeddb');
    const g = globalThis as unknown as Record<string, unknown>;
    g.indexedDB = fake.indexedDB;
    g.IDBKeyRange = fake.IDBKeyRange;
    storageIsTemporary = true;
    dispatchEvent(new CustomEvent('er-toast', { detail: { kind: 'error', text: 'This browser view blocks local storage, so projects will only last until you close the page.' } }));
  }
}

function db() {
  if (!dbp) {
    dbp = ensureIDB().then(() => openDB('elluri-studio', 1, {
      upgrade(d) {
        const users = d.createObjectStore('users', { keyPath: 'id' });
        users.createIndex('email', 'email', { unique: true });
        d.createObjectStore('sessions', { keyPath: 'token' });
        const p = d.createObjectStore('projects', { keyPath: 'id' });
        p.createIndex('userId', 'userId');
        const pm = d.createObjectStore('projectMeta', { keyPath: 'id' });
        pm.createIndex('userId', 'userId');
        const m = d.createObjectStore('media', { keyPath: 'id' });
        m.createIndex('userId', 'userId');
        const e = d.createObjectStore('exports', { keyPath: 'id' });
        e.createIndex('userId', 'userId');
        const a = d.createObjectStore('activity', { keyPath: 'id' });
        a.createIndex('userId', 'userId');
        d.createObjectStore('recovery', { keyPath: 'id' });
      },
    }));
  }
  return dbp;
}

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

// ---- users & sessions ----
export async function getUserByEmail(email: string) {
  return (await db()).getFromIndex('users', 'email', email.toLowerCase()) as Promise<User | undefined>;
}
export async function getUser(id: string) {
  return (await db()).get('users', id) as Promise<User | undefined>;
}
export async function putUser(u: User) {
  await (await db()).put('users', u);
}
export async function putSession(s: Session) {
  await (await db()).put('sessions', s);
}
export async function getSession(token: string) {
  return (await db()).get('sessions', token) as Promise<Session | undefined>;
}
export async function deleteSession(token: string) {
  await (await db()).delete('sessions', token);
}

// ---- projects ----
// Metadata (with thumbnail) is stored separately from the heavy document so the
// dashboard loads quickly without deserialising every project.
export async function listProjects(userId: string): Promise<ProjectMeta[]> {
  const all = (await (await db()).getAllFromIndex('projectMeta', 'userId', userId)) as ProjectMeta[];
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function getProject(userId: string, id: string): Promise<ProjectRecord | undefined> {
  const p = (await (await db()).get('projects', id)) as ProjectRecord | undefined;
  return p && p.userId === userId ? p : undefined;
}
export async function saveProject(p: ProjectRecord) {
  const d = await db();
  const existing = (await d.get('projects', p.id)) as ProjectRecord | undefined;
  if (existing && existing.userId !== p.userId) throw new Error('Access denied');
  const tx = d.transaction(['projects', 'projectMeta'], 'readwrite');
  const { data: _data, ...meta } = p;
  await Promise.all([tx.objectStore('projects').put(p), tx.objectStore('projectMeta').put(meta), tx.done]);
}
export async function deleteProject(userId: string, id: string) {
  const d = await db();
  const p = (await d.get('projectMeta', id)) as ProjectMeta | undefined;
  if (!p || p.userId !== userId) return;
  const tx = d.transaction(['projects', 'projectMeta', 'recovery'], 'readwrite');
  await Promise.all([
    tx.objectStore('projects').delete(id), tx.objectStore('projectMeta').delete(id),
    tx.objectStore('recovery').delete(id), tx.done,
  ]);
}

// ---- crash recovery drafts (written on every change, before autosave) ----
export async function putRecovery(userId: string, id: string, data: unknown) {
  await (await db()).put('recovery', { id, userId, data, at: Date.now() });
}
export async function getRecovery(userId: string, id: string) {
  const r = (await (await db()).get('recovery', id)) as { userId: string; data: unknown; at: number } | undefined;
  return r && r.userId === userId ? r : undefined;
}
export async function clearRecovery(id: string) {
  await (await db()).delete('recovery', id);
}

// ---- media ----
export async function listMedia(userId: string): Promise<MediaRecord[]> {
  const all = (await (await db()).getAllFromIndex('media', 'userId', userId)) as MediaRecord[];
  return all.sort((a, b) => b.createdAt - a.createdAt);
}
export async function getMedia(userId: string, id: string) {
  const m = (await (await db()).get('media', id)) as MediaRecord | undefined;
  return m && m.userId === userId ? m : undefined;
}
export async function putMedia(m: MediaRecord) {
  await (await db()).put('media', m);
}
export async function deleteMedia(userId: string, id: string) {
  const m = await getMedia(userId, id);
  if (m) await (await db()).delete('media', id);
}

// ---- exports ----
export async function listExports(userId: string): Promise<Omit<ExportRecord, 'blob'>[]> {
  const all = (await (await db()).getAllFromIndex('exports', 'userId', userId)) as ExportRecord[];
  return all.sort((a, b) => b.createdAt - a.createdAt);
}
export async function getExport(userId: string, id: string) {
  const e = (await (await db()).get('exports', id)) as ExportRecord | undefined;
  return e && e.userId === userId ? e : undefined;
}
export async function putExport(e: ExportRecord) {
  await (await db()).put('exports', e);
}
export async function deleteExport(userId: string, id: string) {
  const e = await getExport(userId, id);
  if (e) await (await db()).delete('exports', id);
}

// ---- activity ----
export async function logActivity(userId: string, text: string) {
  try {
    await (await db()).put('activity', { id: uid(), userId, text, at: Date.now() });
  } catch { /* non-critical */ }
}
export async function listActivity(userId: string, limit = 12): Promise<ActivityRecord[]> {
  const all = (await (await db()).getAllFromIndex('activity', 'userId', userId)) as ActivityRecord[];
  return all.sort((a, b) => b.at - a.at).slice(0, limit);
}

export async function clearUserData(userId: string) {
  const d = await db();
  for (const store of ['projects', 'projectMeta', 'media', 'exports', 'activity'] as const) {
    const keys = await d.getAllKeysFromIndex(store, 'userId', userId);
    const tx = d.transaction(store, 'readwrite');
    await Promise.all([...keys.map((k) => tx.store.delete(k)), tx.done]);
  }
}
