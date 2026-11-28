import { useCallback, useEffect, useRef, useState } from 'react';
import { clearRecovery, getProject, getRecovery, logActivity, putRecovery, saveProject } from './db';
import { useHistory } from './history';
import { useAuth } from './auth';
import type { ProjectRecord } from './types';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

// Loads a project, tracks undo history, writes a crash-recovery draft on every
// change, and autosaves (debounced) when enabled in settings.
export function useProject<T>(projectId: string, makeThumb: () => Promise<string | undefined>) {
  const { user } = useAuth();
  const [meta, setMeta] = useState<ProjectRecord | null>(null);
  const [error, setError] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [recovery, setRecovery] = useState<{ data: T; at: number } | null>(null);
  const hist = useHistory<T>(null as unknown as T);
  const loaded = useRef(false);
  const saved = useRef<T | null>(null);
  const thumbRef = useRef(makeThumb);
  thumbRef.current = makeThumb;

  useEffect(() => {
    if (!user) return;
    (async () => {
      const p = await getProject(user.id, projectId);
      if (!p) { setError('This project does not exist or belongs to another account.'); return; }
      setMeta(p);
      hist.reset(p.data as T);
      saved.current = p.data as T;
      loaded.current = true;
      const r = await getRecovery(user.id, projectId);
      if (r && r.at > p.updatedAt + 1000) setRecovery({ data: r.data as T, at: r.at });
      else if (r) clearRecovery(projectId);
    })().catch((e) => setError(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, user?.id]);

  const save = useCallback(async (opts?: { silentActivity?: boolean }) => {
    if (!user || !meta || !loaded.current) return;
    const doc = hist.doc;
    setSaveState('saving');
    try {
      const thumbnail = (await thumbRef.current().catch(() => undefined)) ?? meta.thumbnail;
      const d = doc as unknown as { width: number; height: number };
      const rec: ProjectRecord = { ...meta, data: doc as ProjectRecord['data'], width: d.width, height: d.height, thumbnail, updatedAt: Date.now() };
      await saveProject(rec);
      setMeta(rec);
      saved.current = doc;
      await clearRecovery(projectId);
      if (!opts?.silentActivity) logActivity(user.id, `Saved “${meta.name}”`);
      setSaveState('saved');
    } catch (e) {
      console.error(e);
      setSaveState('error');
    }
  }, [user, meta, hist.doc, projectId]);

  // Recovery draft + autosave
  useEffect(() => {
    if (!loaded.current || !user || hist.doc === saved.current) return;
    setSaveState('dirty');
    const r = setTimeout(() => putRecovery(user.id, projectId, hist.doc).catch(() => {}), 250);
    const a = user.settings.autosave ? setTimeout(() => save({ silentActivity: true }), 1800) : undefined;
    return () => { clearTimeout(r); if (a) clearTimeout(a); };
  }, [hist.doc, user, projectId, save]);

  // Warn before leaving with unsaved changes
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (saveState === 'dirty' || saveState === 'saving') { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', h);
    return () => removeEventListener('beforeunload', h);
  }, [saveState]);

  const rename = useCallback(async (name: string) => {
    if (!meta) return;
    const rec = { ...meta, name, data: hist.doc as ProjectRecord['data'], updatedAt: Date.now() };
    await saveProject(rec);
    setMeta(rec);
  }, [meta, hist.doc]);

  return {
    ...hist, meta, error, saveState, save, rename,
    recovery,
    restoreRecovery: () => { if (recovery) { hist.set(recovery.data); setRecovery(null); } },
    discardRecovery: () => { setRecovery(null); clearRecovery(projectId); },
    ready: !!meta && hist.doc != null,
  };
}
