import { AnimatePresence, motion } from 'framer-motion';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <div
      className="relative grid place-items-center rounded-xl font-display font-semibold text-white shadow-[0_0_30px_-6px_rgba(139,92,246,0.7)]"
      style={{ width: size, height: size, fontSize: size * 0.42, background: 'linear-gradient(135deg,#7c3aed 0%,#3b82f6 100%)' }}
      aria-label="ER logo"
    >
      ER
    </div>
  );
}

export function Brand({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <Logo size={small ? 30 : 36} />
      <div className="leading-tight">
        <div className={cx('font-display tracking-tight text-white whitespace-nowrap', small ? 'text-base' : 'text-base sm:text-lg')}>Elluri Rajashekar</div>
        {!small && <div className="hidden text-[11px] uppercase tracking-[0.22em] text-zinc-500 sm:block">Creative Studio</div>}
      </div>
    </div>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'subtle' | 'danger'; size?: 'sm' | 'md' | 'lg' };
export function Button({ variant = 'subtle', size = 'md', className, ...p }: BtnProps) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-400/60',
        size === 'sm' && 'h-8 px-3 text-xs',
        size === 'md' && 'h-10 px-4 text-sm',
        size === 'lg' && 'h-12 px-6 text-[15px]',
        variant === 'primary' && 'bg-gradient-to-r from-accent-600 to-azure-500 text-white shadow-[0_8px_30px_-10px_rgba(124,58,237,0.8)] hover:brightness-110',
        variant === 'subtle' && 'bg-ink-700 text-zinc-200 hover:bg-ink-600 border border-white/5',
        variant === 'ghost' && 'text-zinc-300 hover:bg-white/5 hover:text-white',
        variant === 'danger' && 'bg-red-500/15 text-red-300 hover:bg-red-500/25 border border-red-500/20',
        className,
      )}
    />
  );
}

export function IconBtn({ active, className, title, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      {...p}
      title={title}
      aria-label={title}
      className={cx(
        'grid h-9 w-9 place-items-center rounded-lg text-zinc-300 transition hover:bg-white/5 hover:text-white disabled:opacity-30 disabled:pointer-events-none',
        active && 'bg-accent-500/20 text-accent-300',
        className,
      )}
    />
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, suffix = '', onReset }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; suffix?: string; onReset?: () => void;
}) {
  return (
    <label className="block select-none">
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="text-zinc-400">{label}</span>
        <button type="button" onDoubleClick={onReset} onClick={(e) => e.preventDefault()} className="tabular-nums text-zinc-300" title="Double-click to reset">
          {Number.isInteger(step) ? Math.round(value) : value.toFixed(2)}{suffix}
        </button>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="er-range w-full" />
    </label>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1.5 text-xs text-zinc-400">{label}</div>
      {children}
    </label>
  );
}

export const inputCls = 'w-full rounded-lg border border-white/10 bg-ink-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-accent-400/60 focus:outline-none';

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
          <motion.div
            role="dialog" aria-modal="true" aria-label={title}
            className={cx('max-h-[90vh] w-full overflow-auto rounded-2xl border border-white/10 bg-ink-850 shadow-2xl', wide ? 'max-w-3xl' : 'max-w-md')}
            initial={{ y: 16, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: 10, opacity: 0 }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/5 px-5 py-4">
              <h3 className="font-display text-lg text-white">{title}</h3>
              <IconBtn title="Close" onClick={onClose}><X size={18} /></IconBtn>
            </div>
            <div className="p-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------- toasts ----------
interface Toast { id: number; text: string; kind: 'info' | 'error' | 'success' }
const ToastCtx = createContext<(text: string, kind?: Toast['kind']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const n = useRef(0);
  const push = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++n.current;
    setToasts((t) => [...t.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500);
  }, []);
  useEffect(() => {
    const h = (e: Event) => { const d = (e as CustomEvent).detail; push(d.text, d.kind); };
    addEventListener('er-toast', h);
    return () => removeEventListener('er-toast', h);
  }, [push]);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div key={t.id} role="status" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 30 }}
              className={cx('pointer-events-auto rounded-xl border px-4 py-3 text-sm shadow-xl backdrop-blur',
                t.kind === 'error' && 'border-red-500/30 bg-red-950/90 text-red-100',
                t.kind === 'success' && 'border-emerald-500/30 bg-emerald-950/90 text-emerald-100',
                t.kind === 'info' && 'border-white/10 bg-ink-800/95 text-zinc-100')}>
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export function Dropzone({ accept, onFiles, children, className }: { accept: string; onFiles: (f: FileList) => void; children: ReactNode; className?: string }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files); }}
      onClick={() => input.current?.click()}
      role="button" tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && input.current?.click()}
      className={cx('cursor-pointer rounded-2xl border-2 border-dashed transition', over ? 'border-accent-400 bg-accent-500/10' : 'border-white/10 hover:border-white/25', className)}
    >
      <input ref={input} type="file" accept={accept} multiple hidden onChange={(e) => { if (e.target.files?.length) onFiles(e.target.files); e.target.value = ''; }} />
      {children}
    </div>
  );
}

export function Progress({ value }: { value: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-ink-700">
      <div className="h-full rounded-full bg-gradient-to-r from-accent-500 to-azure-400 transition-[width] duration-200" style={{ width: `${Math.round(value * 100)}%` }} />
    </div>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-white/5 py-6 text-center text-xs text-zinc-500">
      Developed by <span className="text-zinc-300">Elluri Rajashekar</span> · © {new Date().getFullYear()} Elluri Studio
    </footer>
  );
}
