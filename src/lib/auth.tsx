import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { deleteSession, getSession, getUser, getUserByEmail, putSession, putUser, uid } from './db';
import { defaultSettings, type User } from './types';

// Device-local accounts. Passwords are never stored: we keep a PBKDF2-SHA256 hash
// (210k iterations, random 16-byte salt) computed with the browser's WebCrypto API.

const ITER = 210_000;
const TOKEN_KEY = 'elluri.session';
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;

async function hashPassword(password: string, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256);
  return b64(bits);
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function readToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
function writeToken(t: string | null) {
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}

export function validatePassword(p: string) {
  if (p.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Use at least one letter and one number.';
  return null;
}

interface AuthCtx {
  user: User | null;
  ready: boolean;
  register: (name: string, email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  update: (patch: Partial<Pick<User, 'name' | 'settings'>>) => Promise<void>;
  changePassword: (oldP: string, newP: string) => Promise<void>;
}

const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const t = readToken();
        if (t) {
          const s = await getSession(t);
          if (s && s.expires > Date.now()) {
            const u = await getUser(s.userId);
            if (u) setUser({ ...u, settings: { ...defaultSettings, ...u.settings } });
          } else if (s) {
            await deleteSession(t);
            writeToken(null);
          }
        }
      } catch (e) {
        console.error('Session restore failed', e);
      }
      setReady(true);
    })();
  }, []);

  const startSession = async (u: User) => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = b64(bytes);
    await putSession({ token, userId: u.id, expires: Date.now() + 1000 * 60 * 60 * 24 * 30 });
    writeToken(token);
    setUser(u);
  };

  const register = useCallback(async (name: string, email: string, password: string) => {
    email = email.trim().toLowerCase();
    if (!name.trim()) throw new Error('Please enter your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Please enter a valid email address.');
    const pe = validatePassword(password);
    if (pe) throw new Error(pe);
    if (await getUserByEmail(email)) throw new Error('An account with this email already exists on this device.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const u: User = {
      id: uid(), name: name.trim(), email, salt: b64(salt), hash: await hashPassword(password, salt),
      createdAt: Date.now(), settings: { ...defaultSettings },
    };
    await putUser(u);
    await startSession(u);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const u = await getUserByEmail(email.trim().toLowerCase());
    // Hash even when the user is missing so timing doesn't reveal which emails exist.
    const h = await hashPassword(password, u ? unb64(u.salt) : new Uint8Array(16));
    if (!u || !safeEqual(h, u.hash)) throw new Error('Incorrect email or password.');
    await startSession({ ...u, settings: { ...defaultSettings, ...u.settings } });
  }, []);

  const logout = useCallback(async () => {
    const t = readToken();
    if (t) await deleteSession(t);
    writeToken(null);
    setUser(null);
  }, []);

  const update = useCallback(async (patch: Partial<Pick<User, 'name' | 'settings'>>) => {
    setUser((cur) => {
      if (!cur) return cur;
      const next = { ...cur, ...patch };
      putUser(next).catch(console.error);
      return next;
    });
  }, []);

  const changePassword = useCallback(async (oldP: string, newP: string) => {
    if (!user) return;
    const fresh = await getUser(user.id);
    if (!fresh) throw new Error('Account not found.');
    const h = await hashPassword(oldP, unb64(fresh.salt));
    if (!safeEqual(h, fresh.hash)) throw new Error('Current password is incorrect.');
    const pe = validatePassword(newP);
    if (pe) throw new Error(pe);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const next = { ...fresh, salt: b64(salt), hash: await hashPassword(newP, salt) };
    await putUser(next);
    setUser(next);
  }, [user]);

  return <Ctx.Provider value={{ user, ready, register, login, logout, update, changePassword }}>{children}</Ctx.Provider>;
}
