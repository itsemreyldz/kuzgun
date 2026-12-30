import type { AtmosphereChoice, AtmosphereId } from '../../lib/types';
import { menuUp } from '../../lib/usePopupSession';
import { autumn, sakura } from './drift';
import { fireflies, stars } from './lights';
import { cove, ocean } from './ocean';
import { rain } from './rain';
import { snow } from './snow';
import { aurora, daylight, fog } from './veils';
import { keepScene, keptScene } from './scene';
import type { Effect, World } from './world';

export const EFFECTS: Record<AtmosphereId, (world: World) => Effect> = { snow, rain, autumn, sakura, fireflies, aurora, ocean, cove, fog, stars, daylight };

type Choice = AtmosphereChoice & { id: AtmosphereId };

/** Something more on the same canvas, behind the effect: what was built in the snow. */
export interface Layer {
  step: (dt: number) => void;
  draw: (g: CanvasRenderingContext2D) => void;
  end: () => void;
}

/** What snow may lie on. The page itself stays above the picture and keeps every click. */
const LEDGES = '.kz-search, .kz-shelf, .kz-resume';
/** Pictures a second: calm by itself, smoother while the pointer plays with it. */
const CALM = 30;
const LIVELY = 60;
/** A page nobody touches for this long holds its picture still until the pointer moves again. */
const REST = 120_000;
/** 19 of 20 pictures may take this long, in ms; above it the effect gets smaller. */
const BUDGET = 4;
/** Pictures looked at together before that is decided. */
const SAMPLE = 30;
/** At its smallest and still this slow, one resting picture serves the user better than a stutter. */
const TOO_SLOW = 20;
export const LOWEST = 0.35;
const START: Record<AtmosphereChoice['quality'], number> = { auto: 1, low: 0.5, balanced: 0.8, high: 1 };

const dials = (c: Choice) => ({ density: c.density / 100, speed: 0.4 + (c.speed / 100) * 1.2, wind: c.wind / 100, pile: c.pile / 100, melt: c.melt / 100, grain: c.grain / 100, touch: c.touch, play: c.play });

/** One environment on one canvas. It draws only while it can be seen, and never through a timer. */
export class Show {
  readonly world: World;
  effect: Effect;
  private g: CanvasRenderingContext2D | null;
  private frame = 0;
  private last = 0;
  private stirred = performance.now();
  private costs: number[] = [];
  private tired = false;
  private layer: Layer | null = null;
  private sized: ResizeObserver;
  private ends = new AbortController();

  constructor(
    private canvas: HTMLCanvasElement,
    private area: HTMLElement,
    private choice: Choice,
    private how: { dark: boolean; still: boolean },
    random: () => number = Math.random,
  ) {
    this.g = canvas.getContext('2d');
    this.world = {
      w: Math.max(1, area.clientWidth),
      h: Math.max(1, area.clientHeight),
      dark: how.dark,
      ...dials(choice),
      quality: START[choice.quality],
      ledges: [],
      pointer: { x: 0, y: 0, vx: 0, vy: 0, inside: false },
      random,
    };
    this.measure();
    this.effect = EFFECTS[choice.id](this.world);
    const kept = keptScene(choice.id);
    if (kept) this.effect.take?.(kept);
    this.fit();
    const signal = this.ends.signal;
    document.addEventListener('visibilitychange', this.look, { signal });
    window.addEventListener('focus', this.look, { signal });
    window.addEventListener('blur', this.look, { signal });
    area.addEventListener('pointermove', this.move, { signal, passive: true });
    area.addEventListener('pointerleave', () => (this.world.pointer.inside = false), { signal });
    area.addEventListener('pointerdown', this.press, { signal, passive: true });
    window.addEventListener('pointerup', () => this.effect.release?.(), { signal });
    // Somebody who works in a panel beside the scene is still there to see it.
    window.addEventListener('pointermove', this.wake, { signal, passive: true });
    window.addEventListener('keydown', this.wake, { signal, passive: true });
    this.sized = new ResizeObserver(() => this.resize());
    this.sized.observe(area);
    for (const el of area.querySelectorAll(LEDGES)) this.sized.observe(el);
    if (how.still && !kept) this.warm();
    this.paint();
    this.look();
  }

  get running(): boolean {
    return this.frame !== 0;
  }

  /** The dials were turned: the same scene goes on with them. */
  tune(choice: Choice): void {
    this.choice = choice;
    Object.assign(this.world, dials(choice), { quality: Math.min(this.tired ? LOWEST : 1, START[choice.quality]) });
    if (this.effect.dialled) this.effect.dialled();
    else this.effect.resize?.();
    this.fit();
    this.paint();
    this.look();
  }

  /** Stillness was asked for, or is over. What lies on the page stays as it is. */
  rest(still: boolean): void {
    if (this.how.still === still) return;
    this.how.still = still;
    this.look();
  }

  /** From light to dark or back. */
  dress(dark: boolean): void {
    if (this.how.dark === dark) return;
    this.how.dark = this.world.dark = dark;
    if (this.effect.recolour) this.effect.recolour();
    else this.effect = EFFECTS[this.choice.id](this.world);
    this.paint();
  }

  lay(layer: Layer | null): void {
    this.layer?.end();
    this.layer = layer;
    this.paint();
  }

  /** Something on the page changed by hand: a scene at rest shows it too. */
  refresh(): void {
    this.wake();
    if (!this.frame) this.paint();
  }

  private measure(): void {
    const { world, area } = this;
    world.w = Math.max(1, area.clientWidth);
    world.h = Math.max(1, area.clientHeight);
    const at = area.getBoundingClientRect();
    world.ledges = [...area.querySelectorAll<HTMLElement>(LEDGES)]
      // While the page has stepped aside there is nothing for snow to lie on.
      .filter((el) => getComputedStyle(el).visibility !== 'hidden')
      .map((el, i) => ({ key: `${el.classList[0]}-${i}`, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 40)
      // Rounded corners hold nothing.
      .map(({ key, r }) => ({ key, x: r.left - at.left + 12, y: r.top - at.top + 1, w: r.width - 24, cap: 11 }));
  }

  private fit(): void {
    this.canvas.style.opacity = String(this.effect.opacity ?? 1);
    const dots = Math.min(1.5, window.devicePixelRatio || 1) * (this.effect.scale ?? 1) * (this.world.quality < 0.7 ? 0.75 : 1);
    this.canvas.width = Math.max(1, Math.round(this.world.w * dots));
    this.canvas.height = Math.max(1, Math.round(this.world.h * dots));
  }

  resize(): void {
    const before = `${this.world.w} ${this.world.h} ${JSON.stringify(this.world.ledges)}`;
    this.measure();
    if (before === `${this.world.w} ${this.world.h} ${JSON.stringify(this.world.ledges)}`) return;
    this.effect.resize?.();
    this.fit();
    this.paint();
  }

  /** Whether anything may move now: seen, in front, asked for, and not left alone for minutes. */
  private lively(now: number): boolean {
    return !this.how.still && !this.tired && !this.effect.still && !document.hidden && (document.hasFocus() || menuUp()) && now - this.stirred < REST;
  }

  private look = (): void => {
    this.stirred = performance.now();
    // What made the computer slow may be over by now: it is tried again, for a second if it is not.
    if (this.tired && !document.hidden && document.hasFocus()) {
      this.tired = false;
      this.costs = [];
    }
    if (this.lively(this.stirred)) this.run();
    else {
      this.halt();
      // The light of the hour may have changed since the page was last looked at.
      if (this.effect.still && !document.hidden) this.paint();
    }
  };

  private wake = (): void => {
    this.stirred = performance.now();
    if (!this.frame && this.lively(this.stirred)) this.run();
  };

  private move = (e: PointerEvent): void => {
    const p = this.world.pointer;
    const at = this.area.getBoundingClientRect();
    const x = e.clientX - at.left;
    const y = e.clientY - at.top;
    const now = performance.now();
    const dt = Math.max(8, now - this.stirred) / 1000;
    const known = p.inside && dt < 0.2;
    // Eased, so that one uneven event is not a storm.
    p.vx = known ? p.vx * 0.5 + ((x - p.x) / dt) * 0.5 : 0;
    p.vy = known ? p.vy * 0.5 + ((y - p.y) / dt) * 0.5 : 0;
    Object.assign(p, { x, y, inside: true });
    this.wake();
  };

  private press = (e: PointerEvent): void => {
    const on = e.target as HTMLElement;
    if (e.button !== 0 || on.closest('a, button, input, textarea, select, summary, label, section, form, [role], [draggable="true"], .kz-shelf')) return;
    this.move(e);
    this.effect.press?.(this.world.pointer.x, this.world.pointer.y);
  };

  private run(): void {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private halt(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private tick = (now: number): void => {
    if (!this.lively(now)) return this.halt();
    this.frame = requestAnimationFrame(this.tick);
    const idle = now - this.stirred;
    const gap = 1000 / (this.choice.quality !== 'low' && (this.choice.quality === 'high' || (this.world.pointer.inside && idle < 1200)) ? LIVELY : CALM);
    if (now - this.last < gap - 3) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (idle > 60) this.world.pointer.vx = this.world.pointer.vy = 0;
    const began = performance.now();
    this.effect.step(dt);
    this.layer?.step(dt);
    this.paint();
    this.afford(performance.now() - began);
  };

  /** A computer that cannot keep up gets fewer things and fewer dots, once per second at most, and in the end one picture. */
  afford(spent: number): void {
    if (this.costs.push(spent) < SAMPLE) return;
    const slow = this.costs.sort((a, b) => a - b)[Math.floor(SAMPLE * 0.95)]!;
    this.costs = [];
    if (slow <= BUDGET) return;
    if (this.world.quality <= LOWEST) return void (this.tired = slow > TOO_SLOW);
    this.world.quality = Math.max(LOWEST, this.world.quality * 0.8);
    this.effect.resize?.();
    this.fit();
  }

  private paint(): void {
    const { g, canvas, world } = this;
    if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(canvas.width / world.w, 0, 0, canvas.height / world.h, 0, 0);
    this.layer?.draw(g);
    this.effect.draw(g);
  }

  /** The picture of an effect that has been going for a while, for those who asked for no motion. */
  private warm(): void {
    const { warm = 0, step } = this.effect;
    for (let t = 0; t < warm; t += 0.05) step(0.05);
  }

  clear(): void {
    this.effect.clear?.();
    this.paint();
  }

  shake(): void {
    this.effect.shake?.();
    this.wake();
  }

  end(): void {
    this.halt();
    this.layer?.end();
    this.layer = null;
    keepScene(this.choice.id, this.effect.keep?.());
    this.ends.abort();
    this.sized.disconnect();
    // Gives the memory of the picture back at once.
    this.canvas.width = this.canvas.height = 0;
  }
}
