// The version of the WebView2 runtime installed on this computer.
import { spawnSync } from 'node:child_process';

export function webview2Version() {
  const keys = [
    String.raw`HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`,
    String.raw`HKLM\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`,
    String.raw`HKCU\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`,
  ];
  for (const k of keys) {
    const r = spawnSync('reg', ['query', k, '/v', 'pv'], { encoding: 'utf8' });
    const m = /pv\s+REG_SZ\s+([\d.]+)/.exec(r.stdout ?? '');
    if (m) return m[1];
  }
  throw new Error('WebView2 runtime not found');
}
