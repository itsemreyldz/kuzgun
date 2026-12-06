// Liquid Obsidian FX kit — the cockpit's signature effects, adapted from the design arsenal:
//
//   BorderBeam      Magic UI      a neon beam that runs around a rounded border
//   Shimmer         Magic UI      a spark that circles the edge of a button
//   LiquidAurora    React Bits    a low-opacity plasma wave drawn with OGL on pure AMOLED black
//   DynamicIsland   Kokonut UI    a capsule that morphs open to announce shield / summary / update news
//   HudFrame        ARWES         chamfered (cut-corner) cyber-HUD frame
//   SpotlightCard   Aceternity    a glass card lit by the pointer
//
// Everything here is decorative: it is aria-hidden, pointer-events-none and honours prefers-reduced-motion.

import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Mesh, Program, Renderer, Triangle } from 'ogl';

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

// ───────────────────────────── BorderBeam (Magic UI) ─────────────────────────────

export interface BorderBeamProps {
  /** Length of the beam head in px. */
  size?: number;
  /** Seconds per lap. */
  duration?: number;
  /** Seconds the lap is shifted by, so two beams can chase each other. */
  delay?: number;
  colorFrom?: string;
  colorTo?: string;
  reverse?: boolean;
  borderWidth?: number;
  className?: string;
}

/** Place inside a `relative` element with a border radius; the beam follows that radius. */
export function BorderBeam({
  size = 60,
  duration = 6,
  delay = 0,
  colorFrom = 'var(--kz-accent)',
  colorTo = 'var(--kz-ghost)',
  reverse = false,
  borderWidth = 1,
  className,
}: BorderBeamProps) {
  const ring: CSSProperties = {
    borderWidth,
    borderStyle: 'solid',
    borderColor: 'transparent',
    // Keep only the border box (the padding box is masked out) so the beam never paints over content.
    WebkitMask: 'linear-gradient(transparent, transparent), linear-gradient(#000, #000)',
    WebkitMaskClip: 'padding-box, border-box',
    WebkitMaskComposite: 'xor',
    mask: 'linear-gradient(transparent, transparent), linear-gradient(#000, #000)',
    maskClip: 'padding-box, border-box',
    maskComposite: 'intersect',
  };
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[inherit]" style={ring}>
      <motion.div
        className={cx('absolute aspect-square', className)}
        style={{
          width: size,
          background: `linear-gradient(to left, ${colorFrom}, ${colorTo}, transparent)`,
          offsetPath: `rect(0 auto auto 0 round ${size}px)`,
        }}
        initial={{ offsetDistance: '0%' }}
        animate={{ offsetDistance: reverse ? ['100%', '0%'] : ['0%', '100%'] }}
        transition={{ repeat: Infinity, ease: 'linear', duration, delay: -delay }}
      />
    </div>
  );
}

// ───────────────────────────── Shimmer (Magic UI) ─────────────────────────────

export interface ShimmerProps {
  /** Colour of the spark that circles the edge. */
  color?: string;
  /** Fill of the button face (hides the spark everywhere but the thin edge). */
  background?: string;
  /** Edge thickness the spark shows through. */
  cut?: string;
  /** Seconds for one slide; the spin takes twice as long. */
  speed?: number;
  radius?: string;
}

/**
 * Magic UI's shimmer button, split into a layer: drop it into any `relative isolate overflow-hidden`
 * element whose own background is transparent. The parent's children stay above it.
 */
export function Shimmer({
  color = '#ffffff',
  background = '#000000',
  cut = '1.5px',
  speed = 3.2,
  radius = 'inherit',
}: ShimmerProps) {
  const vars = {
    '--shimmer-color': color,
    '--shimmer-bg': background,
    '--cut': cut,
    '--speed': `${speed}s`,
    '--spread': '90deg',
    borderRadius: radius,
  } as CSSProperties;
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" style={vars}>
      <span className="kz-shimmer-box absolute inset-0 overflow-visible blur-[2px]">
        <span className="kz-shimmer-slide absolute inset-0 aspect-square h-[100cqh]">
          <span className="kz-shimmer-spin absolute -inset-full w-auto" />
        </span>
      </span>
      <span className="absolute" style={{ inset: 'var(--cut)', background: 'var(--shimmer-bg)', borderRadius: radius }} />
    </span>
  );
}

/** A complete shimmer button (Magic UI's `ShimmerButton`). */
export const ShimmerButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & ShimmerProps
>(function ShimmerButton(
  { color, background = '#050507', cut, speed, radius = '12px', className, children, type = 'button', style, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx(
        'relative isolate inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 overflow-hidden whitespace-nowrap px-4 text-sm text-ink transition-transform duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-40',
        className,
      )}
      style={{ borderRadius: radius, ...style }}
      {...rest}
    >
      <Shimmer color={color} background={background} cut={cut} speed={speed} radius={radius} />
      {children}
    </button>
  );
});

// ───────────────────────────── LiquidAurora (React Bits, drawn with OGL) ─────────────────────────────

const AURORA_VERT = /* glsl */ `#version 300 es
in vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

const AURORA_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform float uTime;
uniform vec2 uRes;
uniform vec3 uMint;
uniform vec3 uCrimson;
uniform float uAlpha;
out vec4 fragColor;

vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m; m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float t = uTime * 0.07;

  // two slow ribbons: a wide mint one rising from the bottom, a thinner crimson one above it
  float warp = snoise(vec2(uv.x * 1.2 + t, t * 0.6));
  float mintLine = 0.30 + 0.16 * snoise(vec2(uv.x * 1.7 - t, t * 0.9)) + 0.05 * warp;
  float crimLine = 0.58 + 0.14 * snoise(vec2(uv.x * 2.4 + t * 1.4, 7.0 + t * 0.7)) - 0.05 * warp;
  float mint = exp(-pow((uv.y - mintLine) / 0.17, 2.0));
  float crim = exp(-pow((uv.y - crimLine) / 0.11, 2.0)) * 0.55;

  // keep the corners pure black
  float edge = smoothstep(0.0, 0.3, uv.x) * smoothstep(1.0, 0.7, uv.x) * smoothstep(1.0, 0.55, uv.y);

  vec3 col = (uMint * mint + uCrimson * crim) * edge * uAlpha;
  float a = clamp(max(mint, crim) * edge * uAlpha, 0.0, 1.0);
  float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  fragColor = vec4(col + dither * a, a);
}
`;

function cssColor(name: string, fallback: [number, number, number]): [number, number, number] {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const m = /^#([0-9a-f]{6})$/i.exec(raw);
  if (!m) return fallback;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Plasma wave on AMOLED black, tinted with the live Theme Studio colours. Renders at half resolution
 * (it is a blur anyway), pauses while hidden, and shows one still frame under reduced motion.
 * Without WebGL2 it simply draws nothing, leaving the black background.
 */
export function LiquidAurora({ opacity = 0.35, className }: { opacity?: number; className?: string }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el || typeof WebGL2RenderingContext === 'undefined') return;

    let renderer: Renderer;
    try {
      renderer = new Renderer({ alpha: true, premultipliedAlpha: true, antialias: false, dpr: 0.5, webgl: 2 });
    } catch {
      return; // no usable GPU context: stay black
    }
    const gl = renderer.gl;
    gl.clearColor(0, 0, 0, 0);
    const canvas = gl.canvas as HTMLCanvasElement;
    canvas.style.cssText = 'width:100%;height:100%;display:block';
    el.appendChild(canvas);

    const program = new Program(gl, {
      vertex: AURORA_VERT,
      fragment: AURORA_FRAG,
      transparent: true,
      depthTest: false,
      uniforms: {
        uTime: { value: 0 },
        uRes: { value: [1, 1] },
        uMint: { value: cssColor('--kz-accent', [0, 1, 0.706]) },
        uCrimson: { value: cssColor('--kz-ghost', [1, 0.165, 0.373]) },
        uAlpha: { value: opacity },
      },
    });
    const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });

    const resize = () => {
      renderer.setSize(Math.max(1, el.clientWidth), Math.max(1, el.clientHeight));
      program.uniforms.uRes!.value = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let raf = 0;
    let last = 0;
    let clock = 12; // start mid-flow so the first still frame is not an empty ribbon
    let frames = 0;
    const draw = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      clock += dt;
      if (frames++ % 90 === 0) {
        program.uniforms.uMint!.value = cssColor('--kz-accent', [0, 1, 0.706]); // follows Theme Studio
        program.uniforms.uCrimson!.value = cssColor('--kz-ghost', [1, 0.165, 0.373]);
      }
      program.uniforms.uTime!.value = clock;
      renderer.render({ scene: mesh });
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    const onVisible = () => {
      last = 0;
      if (!raf && !document.hidden && !reduce) raf = requestAnimationFrame(draw);
    };
    document.addEventListener('visibilitychange', onVisible);
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisible);
      ro.disconnect();
      canvas.remove();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, [opacity]);

  return <div ref={host} aria-hidden="true" data-testid="liquid-aurora" className={cx('pointer-events-none absolute inset-0 overflow-hidden', className)} />;
}

// ───────────────────────────── DynamicIsland (Kokonut UI) ─────────────────────────────

export interface IslandNote {
  id: string;
  tone: 'shield' | 'info' | 'warn';
  icon: ReactNode;
  title: string;
  detail?: string;
  action?: { label: string; onClick: () => void };
  /** Busy: shows a pulse instead of settling. */
  busy?: boolean;
}

const TONE: Record<IslandNote['tone'], string> = {
  shield: 'var(--kz-accent)',
  info: '#f4f4f6',
  warn: 'var(--kz-ghost)',
};

/**
 * A capsule that blooms from a dot into a pill. It is pinned (absolute, centred) to the nearest
 * `relative` ancestor — mount it inside the cockpit chrome so native page webviews never cover it.
 */
export function DynamicIsland({ note, onDismiss }: { note: IslandNote | null; onDismiss?: () => void }) {
  const [open, setOpen] = useState(false);
  const id = note?.id;

  useEffect(() => {
    setOpen(false);
    if (!id) return;
    const t = window.setTimeout(() => setOpen(true), 70); // dot first, then the bloom
    return () => window.clearTimeout(t);
  }, [id]);

  return (
    <div className="pointer-events-none absolute inset-x-0 top-1 z-40 flex justify-center">
      <AnimatePresence>
        {note && (
          <motion.div
            key="island"
            layout
            role="status"
            aria-live="polite"
            data-testid="dynamic-island"
            className="pointer-events-auto flex h-8 items-center gap-2 overflow-hidden border border-white/10 bg-black px-2.5 shadow-[0_6px_28px_rgba(0,0,0,0.8)]"
            style={{ borderRadius: 999, color: TONE[note.tone], boxShadow: `0 0 0 1px color-mix(in srgb, ${TONE[note.tone]} 28%, transparent), 0 8px 30px rgba(0,0,0,.85)` }}
            initial={{ opacity: 0, scale: 0.4, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.5, y: -6 }}
            transition={{ type: 'spring', duration: 0.45, bounce: 0.22 }}
          >
            <motion.span layout="position" className={cx('flex shrink-0', note.busy && 'animate-pulse')}>
              {note.icon}
            </motion.span>
            <AnimatePresence initial={false}>
              {open && (
                <motion.span
                  key="text"
                  className="telemetry flex items-center gap-2 whitespace-nowrap"
                  initial={{ opacity: 0, filter: 'blur(4px)' }}
                  animate={{ opacity: 1, filter: 'blur(0px)' }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, delay: 0.05 }}
                >
                  <span>{note.title}</span>
                  {note.detail && <span className="text-ink-dim">{note.detail}</span>}
                  {note.action && (
                    <button
                      type="button"
                      onClick={note.action.onClick}
                      className="min-h-6 cursor-pointer rounded-full border border-current px-2 leading-none hover:bg-white/10"
                    >
                      {note.action.label}
                    </button>
                  )}
                  {onDismiss && (
                    <button
                      type="button"
                      onClick={onDismiss}
                      aria-label="Bildirimi gizle"
                      className="-mr-1 grid size-6 cursor-pointer place-items-center rounded-full text-ink-dim hover:text-ink"
                    >
                      ×
                    </button>
                  )}
                </motion.span>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ───────────────────────────── HudFrame (ARWES) ─────────────────────────────

type Corner = 'lt' | 'rt' | 'rb' | 'lb';

/** polygon() with a 45° cut of `c` px on every corner listed in `cut`. */
function chamferPolygon(c: number, cut: Corner[]): string {
  const k = (corner: Corner) => (cut.includes(corner) ? c : 0);
  const [lt, rt, rb, lb] = [k('lt'), k('rt'), k('rb'), k('lb')];
  const pts = [
    [`${lt}px`, '0'],
    [`calc(100% - ${rt}px)`, '0'],
    ['100%', `${rt}px`],
    ['100%', `calc(100% - ${rb}px)`],
    [`calc(100% - ${rb}px)`, '100%'],
    [`${lb}px`, '100%'],
    ['0', `calc(100% - ${lb}px)`],
    ['0', `${lt}px`],
  ];
  return `polygon(${pts.map((p) => p.join(' ')).join(', ')})`;
}

export interface HudFrameProps extends HTMLAttributes<HTMLDivElement> {
  /** Size of the 45° corner cuts in px. */
  chamfer?: number;
  /** Which corners are cut. Default: all four. */
  corners?: Corner[];
  stroke?: string;
  fill?: string;
  /** Draw the bright L-shaped corner ticks. */
  ticks?: boolean;
  /** Classes for the content box inside the frame. */
  innerClassName?: string;
}

/**
 * ARWES-style chamfered frame without measuring: an outer clip-path shape painted as the stroke, and a
 * slightly smaller inner clip-path shape (cut reduced by 2 − √2 px so the stroke stays 1px on the diagonals).
 */
export function HudFrame({
  chamfer = 14,
  corners = ['lt', 'rt', 'rb', 'lb'],
  stroke = 'color-mix(in srgb, var(--kz-accent) 55%, transparent)',
  fill = 'rgba(14, 14, 18, 0.78)',
  ticks = true,
  className,
  innerClassName,
  children,
  style,
  ...rest
}: HudFrameProps) {
  const tick = 'absolute bg-[var(--kz-accent)]';
  const has = (c: Corner) => corners.includes(c);
  return (
    <div
      data-hud-frame
      className={cx('relative flex', className)}
      // the 1px padding is the visible stroke: the outer shape is painted as the stroke colour
      style={{ clipPath: chamferPolygon(chamfer, corners), background: stroke, padding: 1, ...style }}
      {...rest}
    >
      <div
        className={cx('relative min-w-0 flex-1 backdrop-blur-2xl', innerClassName)}
        style={{ clipPath: chamferPolygon(Math.max(0, chamfer - 0.59), corners), background: fill }}
      >
        {children}
      </div>
      {ticks && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-0">
          {has('lt') && (
            <>
              <i className={tick} style={{ left: chamfer + 4, top: 0, width: 16, height: 2 }} />
              <i className={tick} style={{ left: 0, top: chamfer + 4, width: 2, height: 16 }} />
            </>
          )}
          {has('rb') && (
            <>
              <i className={tick} style={{ right: chamfer + 4, bottom: 0, width: 16, height: 2 }} />
              <i className={tick} style={{ right: 0, bottom: chamfer + 4, width: 2, height: 16 }} />
            </>
          )}
        </span>
      )}
    </div>
  );
}

// ───────────────────────────── SpotlightCard (Aceternity style) ─────────────────────────────

export interface SpotlightCardProps extends HTMLAttributes<HTMLDivElement> {
  /** Spotlight colour; defaults to the theme accent. */
  spotlight?: string;
  /** Add an animated BorderBeam — for the card that is "live" right now. */
  beam?: boolean;
}

/** Glass card whose surface and hairline border are lit by the pointer. */
export function SpotlightCard({ spotlight = 'var(--kz-accent)', beam = false, className, children, onPointerMove, ...rest }: SpotlightCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (el) {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    }
    onPointerMove?.(e);
  };
  const lit = `radial-gradient(260px circle at var(--mx, 50%) var(--my, 0%), color-mix(in srgb, ${spotlight} 22%, transparent), transparent 70%)`;
  const edge = `radial-gradient(180px circle at var(--mx, 50%) var(--my, 0%), ${spotlight}, transparent 70%)`;
  return (
    <div
      ref={ref}
      onPointerMove={move}
      className={cx('glass group/spot relative isolate overflow-hidden rounded-2xl', className)}
      {...rest}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 opacity-0 transition-opacity duration-300 group-hover/spot:opacity-100"
        style={{ background: lit }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300 group-hover/spot:opacity-100"
        style={{
          background: edge,
          padding: 1,
          WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
          WebkitMaskComposite: 'xor',
          mask: 'linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)',
        }}
      />
      {beam && <BorderBeam size={90} duration={7} />}
      {children}
    </div>
  );
}
