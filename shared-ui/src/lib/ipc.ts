// One command to the shell, with its failure in the shape the interface shows.
import { invoke } from '@tauri-apps/api/core';
import { tx } from './lang';
import type { CmdError } from './types';

/** Normalise whatever invoke() rejected with into a `CmdError`. */
export function toCmdError(e: unknown): CmdError {
  if (e && typeof e === 'object' && 'code' in e && 'message' in e) {
    const { code, message } = e as CmdError;
    return { code: String(code), message: String(message) };
  }
  return { code: 'internal', message: typeof e === 'string' ? e : tx('Bilinmeyen hata') };
}

export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw toCmdError(e);
  }
}
