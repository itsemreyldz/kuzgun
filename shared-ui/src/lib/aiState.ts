// What the local assistant is doing right now. Kept apart from `aiSession` so the
// shell can show it without loading the assistant itself.

import { create } from 'zustand';
import type * as ai from './ai';

export interface Answer {
  tabId: string;
  /** The page it is about: shown beside that page only. Without one it is about a file. */
  url?: string;
  title: string;
  text: string;
  /** Found by KUZGUN's own word scan, without a model. */
  scanned?: boolean;
}

export interface Session {
  /** What is being worked on, for the status line; null when idle. */
  busy: string | null;
  error: string | null;
  answer: Answer | null;
  /** Conversation per tab, forgotten when that tab shows another page. */
  chats: Record<string, { url: string; turns: ai.Turn[] }>;
  captionsTab: string | null;
  /** The microphone is open and listening for "Kuzgun …". */
  handsFree: boolean;
}

export const useAi = create<Session>(() => ({ busy: null, error: null, answer: null, chats: {}, captionsTab: null, handsFree: false }));
