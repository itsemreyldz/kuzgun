// The frameless window itself: its controls, taskbar attention and title. Every call is a
// no-op in a plain browser; failures are cosmetic and swallowed.

import type { UnlistenFn } from '@tauri-apps/api/event';
import { isNativeShell } from './nativeShell';

/** Controls for the frameless window (the cockpit draws its own — / □ / ×). */
export const windowControls = {
  async minimize(): Promise<void> {
    if (!isNativeShell()) return;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().minimize();
    } catch {
      /* nothing to do */
    }
  },
  async toggleMaximize(): Promise<void> {
    if (!isNativeShell()) return;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().toggleMaximize();
    } catch {
      /* nothing to do */
    }
  },
  async close(): Promise<void> {
    if (!isNativeShell()) return;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().close();
    } catch {
      /* nothing to do */
    }
  },
  async isMaximized(): Promise<boolean> {
    if (!isNativeShell()) return false;
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      return await getCurrentWindow().isMaximized();
    } catch {
      return false;
    }
  },
  /** Calls `cb` after every resize (maximize / restore included). Returns the unsubscribe function. */
  async onResized(cb: () => void): Promise<UnlistenFn> {
    if (!isNativeShell()) return () => {};
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      return await getCurrentWindow().onResized(cb);
    } catch {
      return () => {};
    }
  },
};

/** Flash the taskbar button (a countdown ended while the user was elsewhere). */
export async function requestAttention(): Promise<void> {
  if (!isNativeShell()) return;
  try {
    const { getCurrentWindow, UserAttentionType } = await import('@tauri-apps/api/window');
    await getCurrentWindow().requestUserAttention(UserAttentionType.Informational);
  } catch {
    /* attention is cosmetic */
  }
}

/** Window title for the native shell (no-op in a plain browser). */
export async function setNativeTitle(title: string): Promise<void> {
  document.title = title;
  if (!isNativeShell()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setTitle(title);
  } catch {
    /* title is cosmetic */
  }
}
