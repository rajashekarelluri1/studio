import { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { ArrowDown, ArrowRight, Clapperboard, Cpu, Image as ImageIcon, Layers, Lock, Sparkles, Type, Wand2 } from 'lucide-react';
import { Brand, Button, Footer } from '../components/ui';
import { navigate } from '../lib/router';
import { useAuth } from '../lib/auth';
import { ThemeToggle } from '../components/Theme';

const features = [
  { icon: Clapperboard, title: 'A timeline that keeps up', text: 'Trim, split, rearrange and layer clips. Bring music, voice-over, titles and transitions together with frame-accurate stepping.' },
  { icon: ImageIcon, title: 'A photo studio in your browser', text: 'Shape the light with exposure, highlights, shadows, temperature and curated looks — processed off the main thread.' },
  { icon: Type, title: 'Make words part of the story', text: 'Animated titles, custom fonts, outlines and subtitles that render right into your export.' },
  { icon: Layers, title: 'Build beyond the frame', text: 'Stack photos, shapes, stickers and drawings on ready-sized canvases for every social platform.' },
  { icon: Cpu, title: 'Made for the browser', text: 'GPU-accelerated canvas rendering and Web Workers keep your editing fluid, with no install required.' },
  { icon: Lock, title: 'Your work stays yours', text: 'Media stays on your device. Projects autosave locally, with crash recovery built in.' },
];

const steps = [
  ['01', 'Bring it in', 'Drop in a video, a photo, or a whole folder of inspiration.'],
  ['02', 'Make it yours', 'Shape the cut, find the look, and layer in the details.'],
  ['03', 'Send it out', 'Export for the screen it was made for — from vertical to 4K.'],
];

const imagePath = (filename: string) => `${import.meta.env.BASE_URL}images/${filename}`;

export default function Landing() {
  const { user } = useAuth();
  const reducedMotion = useReducedMotion();
  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ['start start', 'end start'] });
  const heroImageY = useTransform(scrollYProgress, [0, 1], [0, 90]);
  const heroImageRotate = useTransform(scrollYProgress, [0, 1], [1.5, -2]);
  const heroCopyY = useTransform(scrollYProgress, [0, 1], [0, -42]);
  const go = () => navigate(user ? '/app' : '/register');

  return (
    <div className="min-h-full overflow-hidden bg-ink-950">
      <header className="sticky top-0 z-30 border-b border-white/5 bg-ink-950/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-3 py-3 sm:px-5 sm:py-4">
          <Brand />
          <nav className="flex items-center gap-1 sm:gap-2">
            <a href="#features" className="hidden px-3 text-sm text-zinc-400 hover:text-white sm:block">The studio</a>
            <a href="#workflow" className="hidden px-3 text-sm text-zinc-400 hover:text-white sm:block">How it works</a>
            <ThemeToggle />
            {user ? (
              <Button size="sm" variant="primary" className="px-2 sm:px-3" aria-label="Open studio" onClick={() => navigate('/app')}><span className="sm:hidden">Open</span><span className="hidden sm:inline">Open studio</span></Button>
            ) : (
              <>
                <Button size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => navigate('/login')}>Sign in</Button>
                <Button size="sm" variant="primary" className="px-2 sm:px-3" aria-label="Get started" onClick={() => navigate('/register')}><span className="sm:hidden">Start</span><span className="hidden sm:inline">Get started</span></Button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main>
        <section ref={heroRef} className="grain relative isolate overflow-hidden">
          <div className="pointer-events-none absolute -top-56 left-1/3 h-[640px] w-[1000px] -translate-x-1/2 rounded-full opacity-50 blur-3xl" style={{ background: 'radial-gradient(closest-side, rgba(124,58,237,.32), rgba(59,130,246,.11), transparent)' }} />
          <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-5 pb-20 pt-14 md:grid-cols-[0.92fr_1.08fr] md:gap-6 md:pb-28 md:pt-20 lg:gap-10">
            <motion.div style={{ y: reducedMotion ? 0 : heroCopyY }} className="relative z-10 order-2 text-center md:order-1 md:text-left">
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="mx-auto mb-7 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 md:mx-0"
              >
                <Sparkles size={14} className="text-accent-300" /> Your ideas, in full color
              </motion.div>
              <motion.h1
                initial={reducedMotion ? false : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.06 }}
                className="mx-auto max-w-2xl font-display text-5xl leading-[0.98] tracking-tight text-white lg:mx-0 md:text-4xl lg:text-5xl xl:text-6xl"
              >
                Make every frame
                <br />
                <span className="hero-gradient-text bg-gradient-to-r from-accent-300 via-white to-azure-400 bg-clip-text text-transparent xl:whitespace-nowrap">worth remembering.</span>
              </motion.h1>
              <motion.p
                initial={reducedMotion ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.14 }}
                className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-zinc-400 sm:text-lg md:mx-0"
              >
                Video editing and photo retouching, wrapped in one thoughtful creative studio. Make something you love — right here in your browser.
              </motion.p>
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="mt-8 flex flex-wrap justify-center gap-3 md:justify-start"
              >
                <Button size="lg" variant="primary" onClick={go}>Start creating <ArrowRight size={18} /></Button>
                <Button size="lg" onClick={() => document.getElementById('showcase')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' })}>
                  Explore the work <ArrowDown size={16} />
                </Button>
              </motion.div>
              <div className="mt-8 flex items-center justify-center gap-3 text-xs text-zinc-500 md:justify-start">
                <span className="flex -space-x-2">
                  {['studio-portrait.jpg', 'studio-ocean.jpg', 'studio-landscape.jpg'].map((name) => {
                    const src = imagePath(name);
                    return (
                      <img key={src} src={src} alt="" className="h-7 w-7 rounded-full border-2 border-ink-950 object-cover" />
                    );
                  })}
                </span>
                <span>Everything stays on your device</span>
              </div>
            </motion.div>

            <div className="relative mx-auto order-1 w-full max-w-[620px] px-3 pb-7 md:order-2 sm:px-7">
              <motion.figure
                style={{ rotate: reducedMotion ? 0 : heroImageRotate }}
                initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.8, delay: 0.12, ease: [0.2, 0.7, 0.2, 1] }}
                className="landing-hero-frame relative overflow-hidden rounded-[2rem] border border-white/15 bg-ink-800 shadow-[0_38px_100px_-35px_rgba(80,55,150,.7)]"
              >
                <motion.img
                  src={imagePath('studio-landscape.jpg')}
                  alt="A sweeping landscape ready to become a cinematic story"
                  style={{ y: reducedMotion ? 0 : heroImageY, scale: reducedMotion ? 1.05 : 1.15 }}
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/5" />
                <div className="absolute left-5 right-5 top-5 flex items-center justify-between">
                  <span className="theme-light-preserve rounded-full border border-white/25 bg-black/25 px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-white backdrop-blur-md">Elluri Studio · 01</span>
                  <span className="theme-light-preserve flex items-center gap-1.5 rounded-full bg-black/25 px-3 py-1.5 text-xs text-white backdrop-blur-md">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Your next story
                  </span>
                </div>
                <figcaption className="theme-light-preserve absolute bottom-7 left-7 right-7 text-white sm:bottom-9 sm:left-9">
                  <div className="text-xs uppercase tracking-[0.25em] text-white/75">A little more possibility</div>
                  <div className="mt-2 font-display text-3xl sm:text-5xl">Find your frame.</div>
                </figcaption>
              </motion.figure>

              <motion.div
                initial={reducedMotion ? false : { opacity: 0, x: -18, y: 20 }}
                animate={{ opacity: 1, x: 0, y: 0 }}
                transition={{ delay: 0.55, duration: 0.55 }}
                className="absolute -bottom-1 left-0 flex items-center gap-3 rounded-2xl border border-white/10 bg-ink-900/95 p-2.5 pr-5 shadow-xl backdrop-blur-xl sm:-left-1"
              >
                <img src={imagePath('studio-portrait.jpg')} alt="" className="h-12 w-12 rounded-xl object-cover" />
                <div>
                  <div className="text-xs font-medium text-white">A new point of view</div>
                  <div className="mt-0.5 text-[10px] text-zinc-400">Photo studio · Color & light</div>
                </div>
                <Sparkles size={15} className="ml-2 text-accent-300" />
              </motion.div>
              <motion.div
                initial={reducedMotion ? false : { opacity: 0, x: 18, y: 12 }}
                animate={{ opacity: 1, x: 0, y: 0 }}
                transition={{ delay: 0.7, duration: 0.55 }}
                className="absolute right-0 top-12 hidden w-32 overflow-hidden rounded-2xl border border-white/15 bg-ink-900 p-1.5 shadow-2xl sm:block"
              >
                <img src={imagePath('studio-ocean.jpg')} alt="" className="h-24 w-full rounded-xl object-cover" />
                <div className="px-2 pb-1 pt-2 text-[10px] font-medium text-white">Color in motion</div>
              </motion.div>
            </div>
          </div>
          <div className="pointer-events-none absolute bottom-0 left-1/2 h-px w-[min(90%,1100px)] -translate-x-1/2 bg-gradient-to-r from-transparent via-accent-400/40 to-transparent" />
        </section>

        <section id="showcase" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-24 sm:py-32">
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 22 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.4 }}
            className="mb-10 flex flex-col gap-5 md:mb-14 md:flex-row md:items-end md:justify-between"
          >
            <div>
              <p className="mb-3 text-xs font-semibold uppercase tracking-[0.24em] text-accent-400">A studio for the curious</p>
              <h2 className="max-w-2xl font-display text-4xl leading-tight text-white sm:text-5xl">The best stories start with a point of view.</h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-zinc-400">Shape the color. Set the pace. Find the detail that makes it yours. Your tools should feel like part of the process.</p>
          </motion.div>
          <div className="grid gap-4 md:grid-cols-12 md:items-center">
            <ScrollPhoto
              src={imagePath('studio-portrait.jpg')}
              alt="Portrait photography with soft natural light"
              title="Find the feeling"
              detail="Thoughtful photo tools"
              className="landing-photo-portrait md:col-span-4"
            />
            <ScrollPhoto
              src={imagePath('studio-ocean.jpg')}
              alt="Ocean waves catching the light"
              title="Let it move"
              detail="A timeline made for stories"
              className="landing-photo-wide md:col-span-5 md:mt-16"
            />
            <div className="flex h-full flex-col justify-center rounded-3xl border border-white/5 bg-gradient-to-br from-ink-850 to-ink-900 p-7 md:col-span-3 md:p-8">
              <div className="mb-5 grid h-11 w-11 place-items-center rounded-2xl bg-accent-500/15 text-accent-300"><Wand2 size={20} /></div>
              <p className="font-display text-2xl leading-snug text-white">From first cut to final frame.</p>
              <p className="mt-3 text-sm leading-relaxed text-zinc-400">A calm, capable workspace that gets out of your way and lets the good ideas through.</p>
              <a href="#features" className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-accent-300 hover:gap-3">
                Take a look around <ArrowRight size={15} />
              </a>
            </div>
          </div>
        </section>

        <section id="features" className="scroll-mt-20 border-y border-white/5 bg-ink-900/50">
          <div className="mx-auto max-w-7xl px-5 py-24 sm:py-28">
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="mb-12 max-w-2xl"
            >
              <p className="mb-3 text-xs font-semibold uppercase tracking-[0.24em] text-accent-400">Everything in its place</p>
              <h2 className="font-display text-4xl leading-tight text-white sm:text-5xl">All the tools. None of the noise.</h2>
              <p className="mt-4 leading-relaxed text-zinc-400">A focused creative toolkit for making videos and images feel unmistakably yours.</p>
            </motion.div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature, i) => (
                <motion.div
                  key={feature.title}
                  initial={reducedMotion ? false : { opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ delay: reducedMotion ? 0 : i * 0.06, duration: 0.45 }}
                  className="group rounded-2xl border border-white/5 bg-gradient-to-b from-ink-850 to-ink-900 p-6 transition-colors hover:border-accent-500/30"
                >
                  <div className="mb-5 grid h-11 w-11 place-items-center rounded-xl bg-accent-500/15 text-accent-300 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110">
                    <feature.icon size={20} />
                  </div>
                  <h3 className="text-lg font-medium text-white">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400">{feature.text}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        <section id="workflow" className="relative overflow-hidden scroll-mt-20">
          <div className="pointer-events-none absolute -right-40 top-0 h-[500px] w-[500px] rounded-full bg-accent-500/10 blur-3xl" />
          <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 md:grid-cols-[0.8fr_1.2fr] md:py-32">
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, x: -24 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              className="max-w-md"
            >
              <p className="mb-3 text-xs font-semibold uppercase tracking-[0.24em] text-accent-400">A simple way in</p>
              <h2 className="font-display text-4xl leading-tight text-white sm:text-5xl">Make something that feels like you.</h2>
              <p className="mt-5 leading-relaxed text-zinc-400">No steep learning curve, no uploads, no creative detours. Just the tools you need and room to make.</p>
              <Button size="lg" variant="primary" className="mt-7" onClick={go}>Make your first project <ArrowRight size={17} /></Button>
            </motion.div>
            <div className="space-y-3">
              {steps.map(([number, title, detail], i) => (
                <motion.div
                  key={number}
                  initial={reducedMotion ? false : { opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.5 }}
                  transition={{ delay: reducedMotion ? 0 : i * 0.1 }}
                  className="group flex gap-5 rounded-2xl border border-white/5 bg-ink-900/70 p-5 transition hover:border-accent-500/30 sm:gap-7 sm:p-6"
                >
                  <span className="font-display text-3xl text-accent-400/70 transition-colors group-hover:text-accent-300">{number}</span>
                  <div>
                    <h3 className="text-lg font-medium text-white">{title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-zinc-400">{detail}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        <section className="px-5 pb-24 pt-10">
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, scale: 0.98 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true, amount: 0.5 }}
            className="relative mx-auto max-w-5xl overflow-hidden rounded-[2rem] border border-white/10 bg-ink-900 px-6 py-16 text-center shadow-[0_30px_90px_-40px_rgba(124,58,237,.35)] sm:px-12 sm:py-20"
          >
            <div className="pointer-events-none absolute inset-0 opacity-60" style={{ background: 'radial-gradient(ellipse at 50% 120%, rgba(124,58,237,.34), transparent 60%)' }} />
            <div className="relative">
              <Wand2 className="mx-auto text-accent-300" />
              <h2 className="mx-auto mt-5 max-w-2xl font-display text-4xl leading-tight text-white sm:text-5xl">Your next story is closer than you think.</h2>
              <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-zinc-400">Open the studio, bring your idea, and see where it takes you.</p>
              <Button size="lg" variant="primary" className="mt-8" onClick={go}>Open Elluri Studio <ArrowRight size={18} /></Button>
            </div>
          </motion.div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

function ScrollPhoto({ src, alt, title, detail, className }: {
  src: string; alt: string; title: string; detail: string; className: string;
}) {
  const reducedMotion = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const imageY = useTransform(scrollYProgress, [0, 1], [24, -24]);
  const imageScale = useTransform(scrollYProgress, [0, 1], [1.1, 1.02]);

  return (
    <motion.figure
      ref={ref}
      initial={reducedMotion ? false : { opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      className={`group relative overflow-hidden rounded-3xl bg-ink-800 ${className}`}
    >
      <motion.img
        src={src}
        alt={alt}
        loading="lazy"
        style={{ y: reducedMotion ? 0 : imageY, scale: reducedMotion ? 1 : imageScale }}
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/5 to-transparent" />
      <figcaption className="theme-light-preserve absolute bottom-0 left-0 right-0 p-6 text-white">
        <div className="text-xs uppercase tracking-[0.2em] text-white/75">{detail}</div>
        <div className="mt-2 font-display text-2xl">{title}</div>
      </figcaption>
    </motion.figure>
  );
}
