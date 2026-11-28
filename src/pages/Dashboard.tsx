import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Clapperboard, Copy, Download, FolderOpen, Home, Image as ImageIcon, LayoutTemplate, LogOut, Menu, Music, Pencil, Plus, Settings,
  Trash2, Upload, User as UserIcon, Film, HardDrive, Clock, X,
} from 'lucide-react';
import { Brand, Button, Dropzone, Field, Footer, IconBtn, Modal, cx, inputCls, useToast } from '../components/ui';
import { useAuth, validatePassword } from '../lib/auth';
import { navigate } from '../lib/router';
import {
  clearUserData, deleteExport, deleteMedia, deleteProject, getExport, listActivity, listExports, listMedia, listProjects,
} from '../lib/db';
import { createPhotoProject, createVideoProject, duplicateProject, renameProject, type TemplateStyle } from '../lib/projects';
import { SOCIAL_SIZES, VIDEO_ASPECTS } from '../lib/presets';
import { downloadBlob, fmtBytes, fmtTime, importFiles, timeAgo } from '../lib/media';
import type { ActivityRecord, ExportRecord, MediaRecord, ProjectKind, ProjectMeta } from '../lib/types';
import { ThemeToggle } from '../components/Theme';

const NAV = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'video', label: 'Video Editing', icon: Clapperboard },
  { id: 'photo', label: 'Photo Editing', icon: ImageIcon },
  { id: 'projects', label: 'My Projects', icon: FolderOpen },
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'media', label: 'Media Library', icon: HardDrive },
  { id: 'exports', label: 'Exported Files', icon: Download },
  { id: 'profile', label: 'Profile', icon: UserIcon },
  { id: 'settings', label: 'Settings', icon: Settings },
];

type ExportMeta = Omit<ExportRecord, 'blob'>;

export default function Dashboard({ section }: { section: string }) {
  const { user, logout } = useAuth();
  const toast = useToast();
  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [media, setMedia] = useState<MediaRecord[]>([]);
  const [exportsList, setExports] = useState<ExportMeta[]>([]);
  const [activity, setActivity] = useState<ActivityRecord[]>([]);
  const [newKind, setNewKind] = useState<ProjectKind | null>(null);
  const [mobileNav, setMobileNav] = useState(false);

  const refresh = useCallback(async () => {
    if (!user) return;
    const [p, m, e, a] = await Promise.all([listProjects(user.id), listMedia(user.id), listExports(user.id), listActivity(user.id)]);
    setProjects(p); setMedia(m); setExports(e); setActivity(a);
  }, [user]);
  useEffect(() => { refresh().catch((e) => toast(String(e), 'error')); }, [refresh, toast]);

  if (!user) return null;
  const open = (p: ProjectMeta) => navigate(`/${p.kind}/${p.id}`);

  const content = (() => {
    switch (section) {
      case 'video': return <ProjectGrid title="Video Editing" subtitle="Cut, grade and title your footage on a multi-track timeline." items={projects.filter((p) => p.kind === 'video')} onOpen={open} onNew={() => setNewKind('video')} refresh={refresh} />;
      case 'photo': return <ProjectGrid title="Photo Editing" subtitle="Retouch photos and design social graphics with layers." items={projects.filter((p) => p.kind === 'photo')} onOpen={open} onNew={() => setNewKind('photo')} refresh={refresh} />;
      case 'projects': return <ProjectGrid title="My Projects" subtitle="Every project you've created, most recent first." items={projects} onOpen={open} onNew={() => setNewKind('photo')} refresh={refresh} showKind />;
      case 'templates': return <Templates />;
      case 'media': return <MediaLibrary media={media} refresh={refresh} />;
      case 'exports': return <Exports items={exportsList} refresh={refresh} />;
      case 'profile': return <Profile projects={projects} media={media} exportsList={exportsList} />;
      case 'settings': return <SettingsPanel refresh={refresh} />;
      default: return <HomePanel projects={projects} media={media} exportsList={exportsList} activity={activity} onOpen={open} onNew={setNewKind} />;
    }
  })();

  const sidebar = (
    <nav className="flex h-full flex-col gap-1 p-3">
      <div className="mb-5 px-2 pt-2"><Brand small /></div>
      {NAV.map((n) => (
        <a key={n.id} href={`#/app/${n.id}`} onClick={() => setMobileNav(false)}
          className={cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition', section === n.id ? 'bg-accent-500/15 text-white' : 'text-zinc-400 hover:bg-white/5 hover:text-white')}>
          <n.icon size={17} className={section === n.id ? 'text-accent-300' : ''} /> {n.label}
        </a>
      ))}
      <div className="mt-auto rounded-xl border border-white/5 bg-ink-850 p-3">
        <div className="truncate text-sm text-white">{user.name}</div>
        <div className="truncate text-xs text-zinc-500">{user.email}</div>
        <ThemeToggle />
        <Button size="sm" variant="ghost" className="mt-2 w-full justify-start px-2" onClick={() => logout().then(() => navigate('/'))}><LogOut size={14} /> Log out</Button>
      </div>
    </nav>
  );

  return (
    <div className="flex h-full bg-ink-950">
      <aside className="hidden w-60 shrink-0 border-r border-white/5 bg-ink-900 lg:block">{sidebar}</aside>
      {mobileNav && (
        <div className="fixed inset-0 z-40 bg-black/60 lg:hidden" onClick={() => setMobileNav(false)}>
          <aside className="h-full w-64 bg-ink-900" onClick={(e) => e.stopPropagation()}>{sidebar}</aside>
        </div>
      )}
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <div className="flex items-center gap-2 border-b border-white/5 px-4 py-3 lg:hidden">
          <IconBtn title="Menu" onClick={() => setMobileNav(true)}><Menu size={18} /></IconBtn>
          <Brand small />
          <div className="ml-auto"><ThemeToggle /></div>
        </div>
        <motion.div key={section} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full max-w-6xl flex-1 px-5 py-8">
          {content}
        </motion.div>
        <Footer />
      </main>
      <NewProjectModal kind={newKind} onClose={() => setNewKind(null)} />
    </div>
  );
}

// ---------------- Home ----------------
function HomePanel({ projects, media, exportsList, activity, onOpen, onNew }: {
  projects: ProjectMeta[]; media: MediaRecord[]; exportsList: ExportMeta[]; activity: ActivityRecord[]; onOpen: (p: ProjectMeta) => void; onNew: (k: ProjectKind) => void;
}) {
  const { user } = useAuth();
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const stats = [
    { label: 'Video projects', value: projects.filter((p) => p.kind === 'video').length, icon: Film },
    { label: 'Photo projects', value: projects.filter((p) => p.kind === 'photo').length, icon: ImageIcon },
    { label: 'Media files', value: media.length, icon: HardDrive },
    { label: 'Exports', value: exportsList.length, icon: Download },
  ];
  return (
    <div className="space-y-10">
      <div className="dashboard-hero relative overflow-hidden rounded-3xl border border-white/5 p-8" style={{ background: 'linear-gradient(130deg,#1d1238 0%,#0f1730 60%,#0b0b12 100%)' }}>
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-accent-500/30 blur-3xl" />
        <p className="text-sm text-accent-300">{greet},</p>
        <h1 className="mt-1 font-display text-4xl text-white">{user?.name.split(' ')[0]} — what will you create today?</h1>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button variant="primary" onClick={() => onNew('video')}><Clapperboard size={16} /> New video</Button>
          <Button onClick={() => onNew('photo')}><ImageIcon size={16} /> New photo edit</Button>
          <Button variant="ghost" onClick={() => navigate('/app/templates')}><LayoutTemplate size={16} /> Browse templates</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl border border-white/5 bg-ink-900 p-5">
            <s.icon size={18} className="text-accent-300" />
            <div className="mt-3 text-3xl font-semibold text-white tabular-nums">{s.value}</div>
            <div className="text-xs text-zinc-500">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-medium text-white">Recent projects</h2>
            <a href="#/app/projects" className="text-sm text-accent-300 hover:underline">View all</a>
          </div>
          {projects.length ? (
            <div className="grid gap-4 sm:grid-cols-2">{projects.slice(0, 4).map((p) => <ProjectCard key={p.id} p={p} onOpen={onOpen} showKind />)}</div>
          ) : (
            <EmptyState text="No projects yet. Start a video or photo edit above." />
          )}
        </div>
        <div>
          <h2 className="mb-4 text-lg font-medium text-white">Recent activity</h2>
          <div className="rounded-2xl border border-white/5 bg-ink-900 p-2">
            {activity.length ? activity.map((a) => (
              <div key={a.id} className="flex gap-3 rounded-lg px-3 py-2.5">
                <Clock size={14} className="mt-0.5 shrink-0 text-zinc-500" />
                <div className="min-w-0"><div className="truncate text-sm text-zinc-200">{a.text}</div><div className="text-xs text-zinc-500">{timeAgo(a.at)}</div></div>
              </div>
            )) : <p className="p-4 text-sm text-zinc-500">Your activity will appear here.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function EmptyState({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <div className="grid place-items-center rounded-2xl border border-dashed border-white/10 px-6 py-14 text-center">
      <p className="text-sm text-zinc-400">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ---------------- Projects ----------------
function ProjectCard({ p, onOpen, showKind, actions }: { p: ProjectMeta; onOpen: (p: ProjectMeta) => void; showKind?: boolean; actions?: React.ReactNode }) {
  return (
    <div className="group overflow-hidden rounded-2xl border border-white/5 bg-ink-900 transition hover:border-accent-500/30">
      <button onClick={() => onOpen(p)} className="checker relative block aspect-video w-full overflow-hidden" aria-label={`Open ${p.name}`}>
        {p.thumbnail ? <img src={p.thumbnail} alt="" className="h-full w-full object-contain transition group-hover:scale-[1.02]" loading="lazy" />
          : <div className="grid h-full place-items-center text-zinc-600">{p.kind === 'video' ? <Film size={28} /> : <ImageIcon size={28} />}</div>}
        {showKind && <span className="absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-[10px] uppercase tracking-wider text-zinc-200">{p.kind}</span>}
      </button>
      <div className="flex items-center gap-2 p-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm text-white">{p.name}</div>
          <div className="text-xs text-zinc-500">{p.width}×{p.height} · {timeAgo(p.updatedAt)}</div>
        </div>
        {actions}
      </div>
    </div>
  );
}

function ProjectGrid({ title, subtitle, items, onOpen, onNew, refresh, showKind }: {
  title: string; subtitle: string; items: ProjectMeta[]; onOpen: (p: ProjectMeta) => void; onNew: () => void; refresh: () => void; showKind?: boolean;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const [renaming, setRenaming] = useState<ProjectMeta | null>(null);
  const [deleting, setDeleting] = useState<ProjectMeta | null>(null);
  const [name, setName] = useState('');
  const [q, setQ] = useState('');
  const filtered = items.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="font-display text-3xl text-white">{title}</h1><p className="mt-1 text-sm text-zinc-400">{subtitle}</p></div>
        <div className="flex gap-2">
          <input className={cx(inputCls, 'w-48')} placeholder="Search projects…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button variant="primary" onClick={onNew}><Plus size={16} /> New project</Button>
        </div>
      </div>
      {filtered.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => (
            <ProjectCard key={p.id} p={p} onOpen={onOpen} showKind={showKind} actions={
              <div className="flex opacity-70 group-hover:opacity-100">
                <IconBtn title="Rename" onClick={() => { setRenaming(p); setName(p.name); }}><Pencil size={15} /></IconBtn>
                <IconBtn title="Duplicate" onClick={async () => { await duplicateProject(user!.id, p.id); toast('Project duplicated', 'success'); refresh(); }}><Copy size={15} /></IconBtn>
                <IconBtn title="Delete" onClick={() => setDeleting(p)}><Trash2 size={15} /></IconBtn>
              </div>
            } />
          ))}
        </div>
      ) : <EmptyState text={q ? 'No projects match your search.' : 'Nothing here yet.'} action={!q && <Button variant="primary" onClick={onNew}><Plus size={16} /> Create a project</Button>} />}

      <Modal open={!!renaming} onClose={() => setRenaming(null)} title="Rename project">
        <form onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await renameProject(user!.id, renaming!.id, name.trim()); setRenaming(null); refresh(); }} className="space-y-4">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={80} />
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button><Button variant="primary" type="submit">Save</Button></div>
        </form>
      </Modal>
      <Modal open={!!deleting} onClose={() => setDeleting(null)} title="Delete project?">
        <p className="text-sm text-zinc-400">“{deleting?.name}” will be permanently deleted. Media in your library and exported files are kept.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
          <Button variant="danger" onClick={async () => { await deleteProject(user!.id, deleting!.id); setDeleting(null); toast('Project deleted'); refresh(); }}>Delete</Button>
        </div>
      </Modal>
    </div>
  );
}

// ---------------- New project ----------------
const PHOTO_SIZES = [{ id: 'auto', label: 'From my photo', w: 0, h: 0 }, ...SOCIAL_SIZES, { id: 'a4', label: 'A4 Print (300dpi)', w: 2480, h: 3508 }, { id: 'hd', label: 'HD 1920×1080', w: 1920, h: 1080 }];

function NewProjectModal({ kind, onClose }: { kind: ProjectKind | null; onClose: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const [k, setK] = useState<ProjectKind>('video');
  const [name, setName] = useState('');
  const [aspect, setAspect] = useState('16:9');
  const [size, setSize] = useState('auto');
  const [cw, setCw] = useState(1920);
  const [ch, setCh] = useState(1080);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (kind) { setK(kind); setName(''); } }, [kind]);

  const create = async () => {
    if (!user) return;
    setBusy(true);
    try {
      const nm = name.trim() || (k === 'video' ? 'Untitled video' : 'Untitled photo');
      if (k === 'video') {
        const a = VIDEO_ASPECTS.find((x) => x.id === aspect)!;
        const short = 1080;
        const w = a.w >= a.h ? Math.round((short * a.w) / a.h / 2) * 2 : short;
        const h = a.w >= a.h ? short : Math.round((short * a.h) / a.w / 2) * 2;
        const p = await createVideoProject(user.id, { name: nm, width: w, height: h });
        navigate(`/video/${p.id}`);
      } else {
        const s = PHOTO_SIZES.find((x) => x.id === size)!;
        const w = size === 'custom' ? cw : s?.w || 1920;
        const h = size === 'custom' ? ch : s?.h || 1080;
        const p = await createPhotoProject(user.id, { name: nm, width: w, height: h, template: size === 'auto' ? undefined : size, style: 'blank' });
        navigate(`/photo/${p.id}${size === 'auto' ? '?import=1' : ''}`);
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally { setBusy(false); }
  };

  return (
    <Modal open={!!kind} onClose={onClose} title="New project">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-ink-800 p-1">
          {(['video', 'photo'] as const).map((x) => (
            <button key={x} onClick={() => setK(x)} className={cx('rounded-lg py-2 text-sm capitalize', k === x ? 'bg-ink-600 text-white' : 'text-zinc-400')}>{x}</button>
          ))}
        </div>
        <Field label="Project name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={k === 'video' ? 'My video' : 'My photo'} maxLength={80} /></Field>
        {k === 'video' ? (
          <Field label="Aspect ratio">
            <div className="grid grid-cols-2 gap-2">
              {VIDEO_ASPECTS.map((a) => (
                <button key={a.id} onClick={() => setAspect(a.id)} className={cx('flex items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm', aspect === a.id ? 'border-accent-400 bg-accent-500/10 text-white' : 'border-white/10 text-zinc-300')}>
                  <span className="inline-block border border-current" style={{ width: a.w > a.h ? 22 : (22 * a.w) / a.h, height: a.h > a.w ? 22 : (22 * a.h) / a.w }} />{a.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-zinc-500">You can change resolution and aspect later when exporting.</p>
          </Field>
        ) : (
          <Field label="Canvas size">
            <select className={inputCls} value={size} onChange={(e) => setSize(e.target.value)}>
              {PHOTO_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}{s.w ? ` — ${s.w}×${s.h}` : ''}</option>)}
              <option value="custom">Custom size…</option>
            </select>
            {size === 'custom' && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input type="number" className={inputCls} value={cw} min={16} max={8000} onChange={(e) => setCw(Math.min(8000, Math.max(16, +e.target.value)))} aria-label="Width" />
                <input type="number" className={inputCls} value={ch} min={16} max={8000} onChange={(e) => setCh(Math.min(8000, Math.max(16, +e.target.value)))} aria-label="Height" />
              </div>
            )}
          </Field>
        )}
        <div className="flex justify-end gap-2 pt-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy} onClick={create}>Create</Button></div>
      </div>
    </Modal>
  );
}

// ---------------- Templates ----------------
function Templates() {
  const { user } = useAuth();
  const toast = useToast();
  const styles: { id: TemplateStyle; label: string; bg: string; fg: string }[] = [
    { id: 'bold', label: 'Bold title', bg: 'linear-gradient(135deg,#0d0b1a,#3b1d7a)', fg: '#fff' },
    { id: 'minimal', label: 'Minimal', bg: '#f4f1ea', fg: '#151515' },
    { id: 'quote', label: 'Quote card', bg: '#1e3a5f', fg: '#fff' },
    { id: 'blank', label: 'Blank canvas', bg: '#ffffff', fg: '#999' },
  ];
  const [style, setStyle] = useState<TemplateStyle>('bold');
  const use = async (s: (typeof SOCIAL_SIZES)[number]) => {
    try {
      const p = await createPhotoProject(user!.id, { name: `${s.label} design`, width: s.w, height: s.h, style, template: s.id });
      navigate(`/photo/${p.id}`);
    } catch (e) { toast((e as Error).message, 'error'); }
  };
  const useVideo = async (label: string, w: number, h: number) => {
    const p = await createVideoProject(user!.id, { name: label, width: w, height: h, template: label });
    navigate(`/video/${p.id}`);
  };
  return (
    <div className="space-y-12">
      <div>
        <h1 className="font-display text-3xl text-white">Templates</h1>
        <p className="mt-1 text-sm text-zinc-400">Ready-sized, fully editable canvases for every platform.</p>
      </div>
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg text-white">Social media designs</h2>
          <div className="flex flex-wrap gap-2">
            {styles.map((s) => (
              <button key={s.id} onClick={() => setStyle(s.id)} className={cx('rounded-full border px-3 py-1 text-xs', style === s.id ? 'border-accent-400 bg-accent-500/15 text-white' : 'border-white/10 text-zinc-400')}>{s.label}</button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {SOCIAL_SIZES.map((s) => {
            const st = styles.find((x) => x.id === style)!;
            return (
              <button key={s.id} onClick={() => use(s)} className="group text-left">
                <div className="grid h-40 place-items-center rounded-xl border border-white/5 bg-ink-900 p-3 transition group-hover:border-accent-500/40">
                  <div className="grid place-items-center overflow-hidden rounded-md text-center text-[10px] font-semibold shadow-lg" style={{ background: st.bg, color: st.fg, aspectRatio: `${s.w}/${s.h}`, height: s.h >= s.w ? '100%' : undefined, width: s.w > s.h ? '100%' : undefined }}>
                    {style === 'blank' ? '' : style === 'quote' ? '“ ”' : 'TITLE'}
                  </div>
                </div>
                <div className="mt-2 text-sm text-white">{s.label}</div>
                <div className="text-xs text-zinc-500">{s.w}×{s.h}</div>
              </button>
            );
          })}
        </div>
      </section>
      <section>
        <h2 className="mb-4 text-lg text-white">Video formats</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[['YouTube video', 1920, 1080], ['YouTube Shorts', 1080, 1920], ['Instagram Reel', 1080, 1920], ['Instagram Post video', 1080, 1080], ['Facebook video', 1280, 720], ['LinkedIn video', 1080, 1080], ['WhatsApp Status', 1080, 1920], ['Cinematic 4K', 3840, 2160]].map(([l, w, h]) => (
            <button key={l as string} onClick={() => useVideo(l as string, w as number, h as number)} className="group rounded-xl border border-white/5 bg-ink-900 p-4 text-left transition hover:border-accent-500/40">
              <Film size={18} className="text-accent-300" />
              <div className="mt-3 text-sm text-white">{l}</div>
              <div className="text-xs text-zinc-500">{w}×{h}</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

// ---------------- Media library ----------------
function MediaLibrary({ media, refresh }: { media: MediaRecord[]; refresh: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const [filter, setFilter] = useState<'all' | MediaRecord['kind']>('all');
  const [preview, setPreview] = useState<MediaRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const url = useMemo(() => (preview ? URL.createObjectURL(preview.blob) : ''), [preview]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const total = media.reduce((s, m) => s + m.size, 0);
  const list = media.filter((m) => filter === 'all' || m.kind === filter);

  const onFiles = async (f: FileList) => {
    setBusy(true);
    const added = await importFiles(user!.id, f, ['video', 'audio', 'image'], (m) => toast(m, 'error'));
    setBusy(false);
    if (added.length) toast(`Imported ${added.length} file${added.length > 1 ? 's' : ''}`, 'success');
    refresh();
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-3xl text-white">Media Library</h1><p className="mt-1 text-sm text-zinc-400">{media.length} files · {fmtBytes(total)} stored on this device</p></div>
        <div className="flex gap-1 rounded-lg bg-ink-800 p-1">
          {(['all', 'video', 'audio', 'image'] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)} className={cx('rounded-md px-3 py-1 text-xs capitalize', filter === f ? 'bg-ink-600 text-white' : 'text-zinc-400')}>{f}</button>
          ))}
        </div>
      </div>
      <Dropzone accept="video/*,audio/*,image/jpeg,image/png,image/webp" onFiles={onFiles} className="mb-6 px-6 py-8 text-center">
        <Upload className="mx-auto text-accent-300" />
        <p className="mt-2 text-sm text-zinc-300">{busy ? 'Importing…' : 'Drop videos, audio or images here, or click to browse'}</p>
        <p className="text-xs text-zinc-500">MP4, WebM, MOV (if your browser decodes it), MP3, WAV, JPG, PNG, WebP</p>
      </Dropzone>
      {list.length ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {list.map((m) => (
            <div key={m.id} className="group overflow-hidden rounded-xl border border-white/5 bg-ink-900">
              <button className="checker relative grid aspect-video w-full place-items-center" onClick={() => setPreview(m)} aria-label={`Preview ${m.name}`}>
                {m.thumbnail ? <img src={m.thumbnail} alt="" className="h-full w-full object-cover" loading="lazy" /> : <Music className="text-zinc-500" />}
                {m.duration != null && <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 text-[10px] text-white">{fmtTime(m.duration)}</span>}
              </button>
              <div className="flex items-center gap-1 p-2">
                <div className="min-w-0 flex-1"><div className="truncate text-xs text-zinc-200">{m.name}</div><div className="text-[10px] text-zinc-500">{fmtBytes(m.size)}</div></div>
                <IconBtn title="Delete" className="h-7 w-7" onClick={async () => { await deleteMedia(user!.id, m.id); refresh(); }}><Trash2 size={13} /></IconBtn>
              </div>
            </div>
          ))}
        </div>
      ) : <EmptyState text="No media yet." />}
      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.name || ''} wide>
        {preview?.kind === 'video' && <video src={url} controls className="max-h-[60vh] w-full rounded-lg bg-black" />}
        {preview?.kind === 'audio' && <audio src={url} controls className="w-full" />}
        {preview?.kind === 'image' && <img src={url} alt={preview.name} className="max-h-[60vh] w-full rounded-lg object-contain" />}
        <p className="mt-3 text-xs text-zinc-500">{preview?.type} · {fmtBytes(preview?.size || 0)}{preview?.width ? ` · ${preview.width}×${preview.height}` : ''}{preview?.duration ? ` · ${fmtTime(preview.duration)}` : ''}</p>
        <p className="mt-2 text-xs text-zinc-500">Tip: add media to a project from inside the editor's media panel.</p>
      </Modal>
    </div>
  );
}

// ---------------- Exports ----------------
function Exports({ items, refresh }: { items: ExportMeta[]; refresh: () => void }) {
  const { user } = useAuth();
  const [preview, setPreview] = useState<{ url: string; e: ExportMeta } | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  return (
    <div>
      <h1 className="font-display text-3xl text-white">Exported Files</h1>
      <p className="mb-6 mt-1 text-sm text-zinc-400">Every render you've made, kept on this device so you can download again.</p>
      {items.length ? (
        <div className="overflow-hidden rounded-2xl border border-white/5">
          {items.map((e) => (
            <div key={e.id} className="flex items-center gap-4 border-b border-white/5 bg-ink-900 px-4 py-3 last:border-0">
              <div className="grid h-10 w-10 place-items-center rounded-lg bg-accent-500/15 text-accent-300">{e.type.startsWith('video') ? <Film size={18} /> : <ImageIcon size={18} />}</div>
              <div className="min-w-0 flex-1"><div className="truncate text-sm text-white">{e.name}</div><div className="text-xs text-zinc-500">{e.width}×{e.height} · {e.type.split(';')[0]} · {fmtBytes(e.size)} · {timeAgo(e.createdAt)}</div></div>
              <Button size="sm" variant="ghost" onClick={async () => { const r = await getExport(user!.id, e.id); if (r) setPreview({ url: URL.createObjectURL(r.blob), e }); }}>Preview</Button>
              <Button size="sm" onClick={async () => { const r = await getExport(user!.id, e.id); if (r) downloadBlob(r.blob, r.name); }}><Download size={14} /> Download</Button>
              <IconBtn title="Delete" onClick={async () => { await deleteExport(user!.id, e.id); refresh(); }}><Trash2 size={15} /></IconBtn>
            </div>
          ))}
        </div>
      ) : <EmptyState text="Nothing exported yet. Use Export inside any editor." />}
      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.e.name || ''} wide>
        {preview && (preview.e.type.startsWith('video') ? <video src={preview.url} controls className="max-h-[65vh] w-full rounded-lg bg-black" /> : <img src={preview.url} alt="" className="checker max-h-[65vh] w-full rounded-lg object-contain" />)}
      </Modal>
    </div>
  );
}

// ---------------- Profile ----------------
function Profile({ projects, media, exportsList }: { projects: ProjectMeta[]; media: MediaRecord[]; exportsList: ExportMeta[] }) {
  const { user, update, changePassword } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user!.name);
  const [oldP, setOldP] = useState('');
  const [newP, setNewP] = useState('');
  const [quota, setQuota] = useState<{ usage?: number; quota?: number }>({});
  useEffect(() => { navigator.storage?.estimate?.().then(setQuota).catch(() => {}); }, []);
  return (
    <div className="max-w-2xl space-y-8">
      <div className="flex items-center gap-5">
        <div className="grid h-20 w-20 place-items-center rounded-2xl bg-gradient-to-br from-accent-600 to-azure-500 font-display text-3xl text-white">{user!.name.slice(0, 1).toUpperCase()}</div>
        <div><h1 className="font-display text-3xl text-white">{user!.name}</h1><p className="text-sm text-zinc-400">{user!.email} · member since {new Date(user!.createdAt).toLocaleDateString()}</p></div>
      </div>
      <div className="grid grid-cols-3 gap-3 text-center">
        {[['Projects', projects.length], ['Media', media.length], ['Exports', exportsList.length]].map(([l, v]) => (
          <div key={l} className="rounded-xl border border-white/5 bg-ink-900 p-4"><div className="text-2xl text-white">{v}</div><div className="text-xs text-zinc-500">{l}</div></div>
        ))}
      </div>
      {quota.quota && <p className="text-xs text-zinc-500">Browser storage used: {fmtBytes(quota.usage || 0)} of {fmtBytes(quota.quota)} available to this site.</p>}
      <form className="space-y-3 rounded-2xl border border-white/5 bg-ink-900 p-5" onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await update({ name: name.trim() }); toast('Profile updated', 'success'); }}>
        <h2 className="text-white">Profile details</h2>
        <Field label="Display name"><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
        <Button variant="primary" type="submit">Save changes</Button>
      </form>
      <form className="space-y-3 rounded-2xl border border-white/5 bg-ink-900 p-5" onSubmit={async (e) => {
        e.preventDefault();
        const err = validatePassword(newP);
        if (err) return toast(err, 'error');
        try { await changePassword(oldP, newP); setOldP(''); setNewP(''); toast('Password changed', 'success'); } catch (er) { toast((er as Error).message, 'error'); }
      }}>
        <h2 className="text-white">Change password</h2>
        <Field label="Current password"><input type="password" className={inputCls} value={oldP} onChange={(e) => setOldP(e.target.value)} autoComplete="current-password" /></Field>
        <Field label="New password"><input type="password" className={inputCls} value={newP} onChange={(e) => setNewP(e.target.value)} autoComplete="new-password" /></Field>
        <Button type="submit">Update password</Button>
      </form>
    </div>
  );
}

// ---------------- Settings ----------------
function SettingsPanel({ refresh }: { refresh: () => void }) {
  const { user, update } = useAuth();
  const toast = useToast();
  const s = user!.settings;
  const [confirm, setConfirm] = useState(false);
  const set = (patch: Partial<typeof s>) => update({ settings: { ...s, ...patch } });
  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="font-display text-3xl text-white">Settings</h1>
      <div className="divide-y divide-white/5 rounded-2xl border border-white/5 bg-ink-900">
        <Row title="Autosave" desc="Save project changes automatically a moment after you stop editing.">
          <Toggle on={s.autosave} onChange={(v) => set({ autosave: v })} label="Autosave" />
        </Row>
        <Row title="Default photo export format" desc="Pre-selected format in the photo export dialog.">
          <select className={cx(inputCls, 'w-36')} value={s.defaultPhotoFormat} onChange={(e) => set({ defaultPhotoFormat: e.target.value as typeof s.defaultPhotoFormat })}>
            <option value="image/png">PNG</option><option value="image/jpeg">JPG</option><option value="image/webp">WebP</option>
          </select>
        </Row>
        <Row title="Default video resolution" desc="Pre-selected quality in the video export dialog.">
          <select className={cx(inputCls, 'w-36')} value={s.defaultVideoResolution} onChange={(e) => set({ defaultVideoResolution: +e.target.value })}>
            {[480, 720, 1080, 2160].map((r) => <option key={r} value={r}>{r === 2160 ? '4K' : `${r}p`}</option>)}
          </select>
        </Row>
      </div>
      <div className="rounded-2xl border border-red-500/20 bg-red-950/20 p-5">
        <h2 className="text-white">Danger zone</h2>
        <p className="mt-1 text-sm text-zinc-400">Delete all projects, media and exports for this account from this device.</p>
        {confirm ? (
          <div className="mt-4 flex gap-2">
            <Button variant="danger" onClick={async () => { await clearUserData(user!.id); setConfirm(false); toast('All data deleted'); refresh(); }}>Yes, delete everything</Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}><X size={14} /> Cancel</Button>
          </div>
        ) : <Button variant="danger" className="mt-4" onClick={() => setConfirm(true)}><Trash2 size={14} /> Delete all my data</Button>}
      </div>
    </div>
  );
}

function Row({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-6 p-5"><div><div className="text-sm text-white">{title}</div><div className="text-xs text-zinc-500">{desc}</div></div>{children}</div>;
}
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={cx('relative h-6 w-11 shrink-0 rounded-full transition', on ? 'bg-accent-500' : 'bg-ink-600')}>
      <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all', on ? 'left-[22px]' : 'left-0.5')} />
    </button>
  );
}
