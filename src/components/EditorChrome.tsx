import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, CloudOff, Loader2, Music, Plus, Redo2, Save, Undo2, Upload } from 'lucide-react';
import { Button, Dropzone, IconBtn, Logo, cx, useToast } from './ui';
import { navigate } from '../lib/router';
import { listMedia } from '../lib/db';
import { fmtBytes, fmtTime, importFiles } from '../lib/media';
import { useLocalWorkspace } from '../lib/localWorkspace';
import type { MediaRecord } from '../lib/types';
import type { SaveState } from '../lib/useProject';
import { ThemeToggle } from './Theme';

export function TopBar({ name, onRename, back, saveState, onSave, canUndo, canRedo, undo, redo, children }: {
  name: string; onRename: (n: string) => void; back: string; saveState: SaveState; onSave: () => void;
  canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void; children?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(name);
  useEffect(() => setVal(name), [name]);
  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b border-white/5 bg-ink-900 px-2 sm:gap-2 sm:px-3">
      <IconBtn title="Back to dashboard" className="h-8 w-8 shrink-0" onClick={() => navigate(back)}><ArrowLeft size={18} /></IconBtn>
      <Logo size={24} />
      {editing ? (
        <input autoFocus value={val} maxLength={80} onChange={(e) => setVal(e.target.value)}
          onBlur={() => { setEditing(false); if (val.trim() && val !== name) onRename(val.trim()); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setVal(name); setEditing(false); } }}
          className="w-48 max-w-[23vw] rounded-md bg-ink-800 px-2 py-1 text-sm text-white outline-none ring-1 ring-accent-400/50 sm:max-w-none" />
      ) : (
        <button onClick={() => setEditing(true)} className="min-w-0 max-w-[23vw] truncate rounded-md px-1.5 py-1 text-sm text-white hover:bg-white/5 sm:max-w-[30vw] sm:px-2" title="Rename">{name}</button>
      )}
      <span className="hidden items-center gap-1 text-xs text-zinc-500 sm:flex" aria-live="polite">
        {saveState === 'saved' && <><Check size={13} className="text-emerald-400" /> Saved</>}
        {saveState === 'saving' && <><Loader2 size={13} className="animate-spin" /> Saving…</>}
        {saveState === 'dirty' && <>Unsaved changes</>}
        {saveState === 'error' && <><CloudOff size={13} className="text-red-400" /> Save failed — storage may be full</>}
      </span>
      <div className="ml-0 flex shrink-0 items-center sm:ml-2">
        <IconBtn title="Undo (Ctrl+Z)" className="h-8 w-8" disabled={!canUndo} onClick={undo}><Undo2 size={17} /></IconBtn>
        <IconBtn title="Redo (Ctrl+Shift+Z)" className="h-8 w-8" disabled={!canRedo} onClick={redo}><Redo2 size={17} /></IconBtn>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
        <ThemeToggle />
        <Button size="sm" variant="ghost" className="px-2 sm:px-3" onClick={onSave} disabled={saveState === 'saving'}><Save size={14} /> <span className="hidden sm:inline">Save</span></Button>
        {children}
      </div>
    </header>
  );
}

export function RecoveryBanner({ at, onRestore, onDiscard }: { at: number; onRestore: () => void; onDiscard: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-amber-500/20 bg-amber-950/40 px-4 py-2 text-sm text-amber-100">
      Unsaved changes from {new Date(at).toLocaleString()} were recovered.
      <Button size="sm" variant="primary" onClick={onRestore}>Restore</Button>
      <Button size="sm" variant="ghost" onClick={onDiscard}>Discard</Button>
    </div>
  );
}

export function MediaPanel({ kinds, onAdd, accept }: { kinds: MediaRecord['kind'][]; onAdd: (m: MediaRecord) => void; accept: string }) {
  const { workspace } = useLocalWorkspace();
  const toast = useToast();
  const [items, setItems] = useState<MediaRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => { setItems((await listMedia(workspace.id)).filter((m) => kinds.includes(m.kind))); }, [workspace.id, kinds.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { refresh(); }, [refresh]);
  const onFiles = async (f: FileList) => {
    setBusy(true);
    const added = await importFiles(workspace.id, f, kinds, (m) => toast(m, 'error'));
    setBusy(false);
    await refresh();
    if (added.length) toast(`Imported ${added.length} file${added.length > 1 ? 's' : ''}`, 'success');
  };
  return (
    <div className="space-y-3">
      <Dropzone accept={accept} onFiles={onFiles} className="px-3 py-5 text-center">
        {busy ? <Loader2 className="mx-auto animate-spin text-accent-300" size={20} /> : <Upload className="mx-auto text-accent-300" size={20} />}
        <p className="mt-1 text-xs text-zinc-400">{busy ? 'Importing…' : 'Drop files or click to import'}</p>
      </Dropzone>
      <div className="grid grid-cols-2 gap-2">
        {items.map((m) => (
          <div key={m.id} draggable onDragStart={(e) => { e.dataTransfer.setData('application/x-er-media', m.id); e.dataTransfer.effectAllowed = 'copy'; }}
            className="group relative overflow-hidden rounded-lg border border-white/5 bg-ink-800">
            <div className="checker grid aspect-video place-items-center">
              {m.thumbnail ? <img src={m.thumbnail} alt="" className="h-full w-full object-cover" draggable={false} /> : <Music size={18} className="text-zinc-500" />}
            </div>
            <div className="truncate px-1.5 py-1 text-[10px] text-zinc-300" title={m.name}>{m.name}</div>
            <div className="px-1.5 pb-1 text-[9px] text-zinc-500">{m.duration ? fmtTime(m.duration) : `${m.width}×${m.height}`} · {fmtBytes(m.size)}</div>
            <button onClick={() => onAdd(m)} className={cx('absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-md bg-accent-500 text-white opacity-0 shadow transition group-hover:opacity-100 focus:opacity-100')} title="Add to project" aria-label={`Add ${m.name}`}>
              <Plus size={14} />
            </button>
          </div>
        ))}
      </div>
      {!items.length && <p className="text-center text-xs text-zinc-500">No {kinds.join('/')} files yet.</p>}
    </div>
  );
}

export function PanelTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-500">{children}</h3>;
}
