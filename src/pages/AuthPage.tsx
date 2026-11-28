import { useRef, useState, type FormEvent } from 'react';
import { motion, useMotionValue, useReducedMotion, useTransform, type PanInfo } from 'framer-motion';
import { Eye, EyeOff, Sparkles } from 'lucide-react';
import { Brand } from '../components/ui';
import { ThemeToggle } from '../components/Theme';
import { useAuth } from '../lib/auth';
import { navigate, useRoute } from '../lib/router';
import './AuthPage.css';

const LIGHTS = ['warm', 'cyan', 'violet', 'out'] as const;
type LampMood = (typeof LIGHTS)[number];

const moodNames: Record<LampMood, string> = {
  warm: 'Warm vintage',
  cyan: 'Cyber cyan',
  violet: 'Electric violet',
  out: 'Quiet glow',
};

const fireflies = [
  { left: '12%', top: '18%', delay: '0s' },
  { left: '30%', top: '8%', delay: '1.2s' },
  { left: '79%', top: '14%', delay: '2.1s' },
  { left: '89%', top: '39%', delay: '0.6s' },
  { left: '17%', top: '55%', delay: '1.7s' },
  { left: '71%', top: '63%', delay: '2.8s' },
  { left: '42%', top: '75%', delay: '0.9s' },
];

export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { login, register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mood, setMood] = useState<LampMood>('warm');
  const [revealed, setRevealed] = useState(false);
  const isReg = mode === 'register';
  const reducedMotion = useReducedMotion();
  const route = useRoute();
  const next = route.includes('?') ? '?' + route.split('?')[1] : '';
  const cordY = useMotionValue(0);
  const cordHeight = useTransform(cordY, [0, 68], [74, 142]);
  const lastDragPull = useRef(0);
  const audioContext = useRef<AudioContext | null>(null);

  const playRopeSound = async () => {
    if (!window.AudioContext) return;
    try {
      const context = audioContext.current ?? new window.AudioContext();
      audioContext.current = context;
      if (context.state === 'suspended') await context.resume();

      const oscillator = context.createOscillator();
      const volume = context.createGain();
      const now = context.currentTime;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(620, now);
      oscillator.frequency.exponentialRampToValueAtTime(390, now + 0.13);
      volume.gain.setValueAtTime(0.0001, now);
      volume.gain.exponentialRampToValueAtTime(0.035, now + 0.008);
      volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      oscillator.connect(volume);
      volume.connect(context.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.19);
    } catch (soundError) {
      console.warn('Unable to play the lamp pull sound.', soundError);
    }
  };

  const cycleMood = () => {
    setMood((current) => LIGHTS[(LIGHTS.indexOf(current) + 1) % LIGHTS.length]);
  };
  const pullLamp = () => {
    if (!revealed) {
      setRevealed(true);
      return;
    }
    cycleMood();
  };
  const finishPull = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 28) {
      lastDragPull.current = Date.now();
      void playRopeSound();
      pullLamp();
    }
  };
  const passwordChecks = [password.length >= 8, /[a-z]/i.test(password), /\d/.test(password)];
  const strength = passwordChecks.filter(Boolean).length;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (isReg) await register(name, email, password);
      else await login(email, password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lamp-page" data-lamp-theme={mood} data-revealed={revealed}>
      <div className="lamp-fireflies" aria-hidden="true">
        {fireflies.map((firefly, i) => <span key={i} style={firefly} />)}
      </div>
      <header className="lamp-header">
        <button type="button" onClick={() => navigate('/')} className="lamp-brand" aria-label="Back to Elluri Studio home">
          <Brand small />
        </button>
        <ThemeToggle />
      </header>

      <main className="lamp-layout">
        <section className="lamp-story" aria-labelledby="lamp-title">
          <p className="lamp-kicker"><Sparkles size={14} /> A CREATIVE SPACE, JUST FOR YOU</p>
          <h1 id="lamp-title" className="lamp-title">
            A little light.
            <br />
            <span>A lot of possibility.</span>
          </h1>
          <p className="lamp-description">
            Come in, get comfortable, and make something worth sharing. Your studio is ready when you are.
          </p>

          <div className="lamp-stage">
            <div className="lamp-halo" />
            <div className="lamp-beam" />
            <div className="lamp-fixture" aria-hidden="true">
              <svg viewBox="0 0 260 140" role="presentation">
                <path className="lamp-top" d="M118 5h24v13h-24z" />
                <path className="lamp-shade" d="M48 22c18-14 45-19 82-19s64 5 82 19l-26 60c-17 11-35 16-56 16s-39-5-56-16L48 22Z" />
                <path className="lamp-rim" d="M74 82c17 10 35 15 56 15s39-5 56-15" />
                <circle className="lamp-bulb" cx="130" cy="99" r="9" />
              </svg>
            </div>
            <div className="lamp-cord-track">
              <motion.span className="lamp-cord" style={{ height: cordHeight }} />
              <motion.button
                type="button"
                className="lamp-pull-handle"
                drag="y"
                dragConstraints={{ top: 0, bottom: 68 }}
                dragElastic={0.08}
                dragMomentum={false}
                dragSnapToOrigin
                style={{ y: cordY }}
                onDragEnd={finishPull}
                onClick={() => {
                  if (Date.now() - lastDragPull.current > 450) pullLamp();
                }}
                aria-controls="lamp-auth-panel"
                aria-expanded={revealed}
                aria-describedby="lamp-drag-hint"
                aria-label={`Pull the lamp cord. Current mood: ${moodNames[mood]}. Click or drag down to change.`}
                title={`Change the light · ${moodNames[LIGHTS[(LIGHTS.indexOf(mood) + 1) % LIGHTS.length]]} next`}
              >
                <span className="lamp-pull-knob" />
              </motion.button>
              <span className="lamp-drag-hint" id="lamp-drag-hint">Drag the rope <span aria-hidden="true">↓</span></span>
            </div>
            <div className="lamp-mood-readout" aria-live="polite">
              <span className="lamp-mood-dot" />
              <span>{moodNames[mood]}</span>
              <span className="lamp-mood-divider">·</span>
              <span>Pull to change the mood</span>
            </div>
          </div>
          <p className="lamp-note">Four little worlds. One creative studio.</p>
        </section>

        <motion.section
          initial={reducedMotion ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55 }}
          className="lamp-card"
          id="lamp-auth-panel"
          aria-labelledby="auth-heading"
        >
          <div className="lamp-tabs" aria-label="Account options">
            <a href={`#/login${next}`} aria-current={!isReg ? 'page' : undefined} className={!isReg ? 'active' : ''}>Sign in</a>
            <a href={`#/register${next}`} aria-current={isReg ? 'page' : undefined} className={isReg ? 'active' : ''}>Create account</a>
          </div>
          <div className="lamp-form-heading">
            <p className="lamp-eyebrow">{isReg ? 'A GOOD PLACE TO BEGIN' : 'WELCOME BACK'}</p>
            <h2 id="auth-heading">{isReg ? 'Make yourself at home.' : 'Good to see you again.'}</h2>
            <p>{isReg ? 'Your account and projects stay on this device.' : 'Sign in and pick up right where you left off.'}</p>
          </div>

          <form onSubmit={submit} className="lamp-form">
            {isReg && (
              <label className="lamp-field">
                <span>Your name</span>
                <input className="lamp-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
              </label>
            )}
            <label className="lamp-field">
              <span>Email address</span>
              <input className="lamp-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </label>
            <label className="lamp-field">
              <span>Password</span>
              <span className="lamp-password-wrap">
                <input
                  className="lamp-input"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={isReg ? 'new-password' : 'current-password'}
                  required
                  minLength={isReg ? 8 : 1}
                  aria-describedby={isReg ? 'password-hint' : undefined}
                />
                <button
                  type="button"
                  className="lamp-password-toggle"
                  onClick={() => setShowPassword((shown) => !shown)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </span>
            </label>
            {isReg && (
              <div className="lamp-strength" id="password-hint">
                <div className="lamp-strength-bars" aria-hidden="true">
                  {[0, 1, 2].map((bar) => <span key={bar} className={bar < strength ? `filled strength-${strength}` : ''} />)}
                </div>
                <p>{password ? `${strength === 3 ? 'Strong enough' : 'Add'}${strength < 3 ? ' 8+ characters, a letter and a number' : ''}` : 'Use 8+ characters, including a letter and a number.'}</p>
              </div>
            )}

            {error && <p role="alert" className="lamp-error">{error}</p>}
            <button type="submit" className="lamp-submit" disabled={busy}>
              {busy ? 'Just a moment…' : isReg ? 'Create your account' : 'Sign in'}
              {!busy && <span aria-hidden="true">→</span>}
            </button>
          </form>

          <p className="lamp-terms">
            {isReg ? 'Already have a little corner here?' : 'New to Elluri Studio?'}{' '}
            <a href={`#/${isReg ? 'login' : 'register'}${next}`}>{isReg ? 'Sign in' : 'Create an account'}</a>
          </p>
          <p className="lamp-local-note"><span /> Your creative work stays right here on this device.</p>
        </motion.section>
      </main>
      <footer className="lamp-footer">ELLURI STUDIO <span>·</span> DEVELOPED BY ELLURI RAJASHEKAR</footer>
    </div>
  );
}
