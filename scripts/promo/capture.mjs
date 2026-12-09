// Records one window of this computer: KUZGUN's own test copy, nothing else on the desktop.
// FFmpeg's `gfxcapture` source (Windows Graphics Capture) takes the window itself, so other
// windows, the taskbar and the mouse pointer never appear in a clip.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const winget = process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe');
export const FFMPEG = process.env.FFMPEG || (winget && existsSync(winget) ? winget : 'ffmpeg');

const powershell = (script) =>
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8' }).trim();

const NATIVE = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class W {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hgt, uint flags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
}
"@
[W]::SetProcessDPIAware() | Out-Null
`;

/** The main window of a process, as a number. */
export function windowOf(pid) {
  const handle = powershell(`(Get-Process -Id ${Number(pid)}).MainWindowHandle.ToInt64()`);
  if (!Number(handle)) throw new Error('the app has no window yet');
  return handle;
}

/** Put the window at an exact size in physical pixels, top left of the screen. Returns the real size. */
export function place(hwnd, width, height) {
  const out = powershell(`${NATIVE}
[W]::ShowWindow([IntPtr]${Number(hwnd)}, 9) | Out-Null
[W]::SetWindowPos([IntPtr]${Number(hwnd)}, [IntPtr]::Zero, 0, 0, ${width}, ${height}, 0x44) | Out-Null
$r = New-Object W+RECT; [W]::GetWindowRect([IntPtr]${Number(hwnd)}, [ref]$r) | Out-Null
"$($r.R - $r.L)x$($r.B - $r.T)"`);
  const [w, h] = out.split('x').map(Number);
  return { width: w, height: h };
}

/**
 * Start recording [hwnd] into [file] (lossless-ish intermediate, constant 60 fps).
 * `stop()` ends it and resolves once the file is complete.
 */
export function record(hwnd, file, { fps = 60, nudge } = {}) {
  const filter = `gfxcapture=hwnd=${hwnd}:capture_cursor=0:max_framerate=${fps},hwdownload,format=bgra,fps=${fps},scale=1920:1080:flags=lanczos,format=yuv420p`;
  const child = spawn(
    FFMPEG,
    ['-hide_banner', '-loglevel', process.env.PROMO_LOG || 'error', '-y', '-filter_complex', filter, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', '-f', 'matroska', file],
    { stdio: ['pipe', 'ignore', 'pipe'] },
  );
  let log = '';
  child.stderr.on('data', (d) => (log += d));
  const done = new Promise((resolve, reject) => {
    child.on('exit', (code) => (code === 0 || code === 255 || child.killed || code === 1 ? resolve() : reject(new Error(`ffmpeg ${code}: ${log.slice(0, 1600)}`))));
    child.on('error', reject);
  });
  return {
    /**
     * Ends the clip. A window that stops changing sends no frames, and FFmpeg then waits for one before it
     * obeys 'q'; so while it finishes, `nudge` changes one invisible pixel now and then. If that is not enough
     * it is ended by force after a while (Matroska files stay playable).
     */
    async stop() {
      child.stdin.write('q');
      child.stdin.end();
      let over = false;
      done.then(
        () => (over = true),
        () => (over = true),
      );
      const timer = setTimeout(() => {
        try {
          execFileSync('taskkill', ['/F', '/PID', String(child.pid)], { stdio: 'ignore' });
        } catch {
          /* already gone */
        }
      }, 8000);
      while (!over) {
        await nudge?.();
        await new Promise((r) => setTimeout(r, 200));
      }
      clearTimeout(timer);
      await done;
    },
  };
}
