// The parts of jsdom the script tests use (it ships without types).
declare module 'jsdom' {
  export class JSDOM {
    constructor(html: string, options?: { url?: string; runScripts?: 'outside-only' });
    readonly window: Window & typeof globalThis & { eval(code: string): unknown };
  }
}
