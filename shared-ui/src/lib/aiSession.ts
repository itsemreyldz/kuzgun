// Everything that uses the user's own model or speech server. Loaded only when
// one of these features is used; nothing here runs by itself.

import { tx } from './lang';
import { useAi, type Answer, type Session } from './aiState';
import { activeTab, useUI } from '../store';
import { errorText } from '../i18n';
import { bridge, toCmdError } from './bridge';
import { panes } from './panes';
import * as ai from './ai';
import { scanTerms } from './termsScan';
import { afterWakeWord, listen } from './handsFree';
import { base64 } from './recorder';
import type { PaneEvent, Region } from './types';

export { useAi, type Answer };

const ask: ai.Ask = (messages) => bridge.aiChat(messages);

const message = (e: unknown) => {
  const err = toCmdError(e);
  return errorText(err.code, err.message);
};

const toast = (text: string) => useUI.setState({ toast: text });

type Put = typeof useAi.setState;
/** Goes up when the vault locks or the panic screen comes: what was asked before that has nobody to tell. */
let era = 0;

/** One piece of work at a time, with its progress and failure on screen. What it finds out is written through `put`. */
async function work(label: string, job: (put: Put) => Promise<void>): Promise<void> {
  if (useAi.getState().busy) return;
  const mine = era;
  const put = ((patch: Partial<Session>) => {
    if (mine === era) useAi.setState(patch);
  }) as Put;
  put({ busy: label, error: null });
  try {
    await job(put);
  } catch (e) {
    put({ error: message(e) });
  } finally {
    put({ busy: null });
  }
}

/** Stop waiting for the model. An answer that still comes is thrown away. */
export function giveUp(): void {
  era++;
  useAi.setState({ busy: null, error: null });
}

function page(): { id: string; url: string } | null {
  const tab = activeTab(useUI.getState());
  if (tab?.url && /^https?:/.test(tab.url) && !tab.error) return { id: tab.id, url: tab.url };
  useAi.setState({ error: tx('Açık bir web sayfası yok.') });
  return null;
}

async function readPage(id: string): Promise<{ title: string; text: string }> {
  const doc = await bridge.paneTool<{ title: string; blocks: { text: string }[] }>(id, 'reader');
  return { title: doc.title, text: ai.pageText(doc.blocks) };
}

export function summarize(): Promise<void> {
  const tab = page();
  if (!tab) return Promise.resolve();
  return work(tx('Sayfa özetleniyor…'), async (put) => {
    const doc = await readPage(tab.id);
    const text = await ask(ai.summaryMessages(doc.title, doc.text));
    put({ answer: { tabId: tab.id, url: tab.url, title: tx('Özet'), text } });
  });
}

export function checkTerms(): Promise<void> {
  const tab = page();
  if (!tab) return Promise.resolve();
  return work(tx('Koşullar taranıyor…'), async (put) => {
    const doc = await readPage(tab.id);
    let text: string;
    let scanned = false;
    try {
      text = await ask(ai.termsMessages(doc.text));
    } catch (e) {
      const { code } = toCmdError(e);
      if (code !== 'ai_offline' && code !== 'ai_no_model') throw e;
      text = scanTerms(doc.text);
      scanned = true;
    }
    put({ answer: { tabId: tab.id, url: tab.url, title: tx('Koşullarda dikkat edilecekler'), text, scanned } });
  });
}

export function translatePage(): Promise<void> {
  const tab = page();
  if (!tab) return Promise.resolve();
  return work(tx('Sayfa çevriliyor…'), async (put) => {
    const mine = era;
    await bridge.paneTool(tab.id, 'clearTranslations');
    const parts = ai.batches(await bridge.paneTool<string[]>(tab.id, 'paragraphs'));
    for (const [i, part] of parts.entries()) {
      put({ busy: tx('Sayfa çevriliyor… {0}/{1}', i + 1, parts.length) });
      const translated = await ai.translateBatch(part.texts, ask);
      // The user moved on: stop rather than write into another page.
      if (mine !== era || useUI.getState().tabs.find((t) => t.id === tab.id)?.url !== tab.url) return;
      await bridge.paneTool(tab.id, 'insertTranslations', [part.from, translated]);
    }
  });
}

export function clearTranslation(): Promise<void> {
  const tab = page();
  if (!tab) return Promise.resolve();
  return work(tx('Çeviri kaldırılıyor…'), async () => {
    await bridge.paneTool(tab.id, 'clearTranslations');
  });
}

export function question(text: string): Promise<void> {
  const tab = page();
  const asked = text.trim();
  if (!tab || !asked) return Promise.resolve();
  return work(tx('Yanıt bekleniyor…'), async (put) => {
    const known = useAi.getState().chats[tab.id];
    const history = known?.url === tab.url ? known.turns : [];
    const keep = (turns: ai.Turn[]) => put({ chats: { ...useAi.getState().chats, [tab.id]: { url: tab.url, turns } } });
    keep([...history, { role: 'user', text: asked }]);
    try {
      const doc = await readPage(tab.id);
      const reply = await ask(ai.chatMessages(doc.text, history, asked));
      keep([...history, { role: 'user', text: asked }, { role: 'assistant', text: reply }]);
    } catch (e) {
      keep(history);
      throw e;
    }
  });
}

// ───────────────────────────── captions ─────────────────────────────

const PIECE_MS = 2000;
let captionRun = 0;

/** Short pieces of the playing video's sound, written under it while switched on. */
export async function startCaptions(translate: boolean): Promise<void> {
  const tab = page();
  if (!tab) return;
  useAi.setState({ error: null });
  const run = ++captionRun;
  try {
    if (!(await bridge.paneTool<boolean>(tab.id, 'captions', [true]))) {
      useAi.setState({ error: tx('Sayfada sesi çalan bir video bulunamadı.') });
      return;
    }
    useAi.setState({ captionsTab: tab.id });
    await bridge.paneTool(tab.id, 'caption', [tx('Altyazı hazırlanıyor…')]);
    while (run === captionRun && useUI.getState().tabs.find((t) => t.id === tab.id)?.url === tab.url) {
      await new Promise((done) => setTimeout(done, PIECE_MS));
      const audio = run === captionRun ? await bridge.paneTool<string>(tab.id, 'takeAudio') : '';
      if (!audio) continue;
      let text = (await bridge.aiTranscribe(audio, 'parca.webm', 'audio/webm', 'json')).trim();
      if (text && translate) [text = ''] = await ai.translateBatch([text], ask);
      if (text && run === captionRun) await bridge.paneTool(tab.id, 'caption', [text]);
    }
  } catch (e) {
    if (run === captionRun) useAi.setState({ error: message(e) });
  }
  if (run === captionRun) await stopCaptions();
}

export async function stopCaptions(): Promise<void> {
  captionRun++;
  const id = useAi.getState().captionsTab;
  useAi.setState({ captionsTab: null });
  // The page may be gone already, which stops the recording by itself.
  if (id) await bridge.paneTool(id, 'captions', [false]).catch(() => {});
}

// ───────────────────────────── files ─────────────────────────────

export function subtitles(): Promise<void> {
  return work(tx('Altyazı çıkarılıyor… uzun dosyalar dakikalar sürebilir.'), async (put) => {
    const made = await bridge.subtitleFile();
    if (!made) return;
    toast(tx('Altyazı dosyası kaydedildi.'));
    const tabId = useUI.getState().activeTabId ?? '';
    put({ answer: { tabId, title: tx('Altyazı'), text: made.srt } });
  });
}

export function keyMoments(srt: string): Promise<void> {
  return work(tx('Önemli anlar çıkarılıyor…'), async (put) => {
    const text = await ask(ai.momentsMessages(srt));
    put({ answer: { tabId: useAi.getState().answer?.tabId ?? '', title: tx('Önemli anlar'), text } });
  });
}

// ───────────────────────────── on the page ─────────────────────────────

/** Double-clicked word: its meaning in a small bubble beside it. */
export async function defineWord(ev: Extract<PaneEvent, { kind: 'word' }>): Promise<void> {
  const show = (lines: string[]) => bridge.paneTool(ev.id, 'bubble', [ev.x, ev.y, ev.word, lines]).catch(() => {});
  await show([tx('Anlamı aranıyor…')]);
  try {
    await show([await ask(ai.defineMessages(ev.word, ev.context))]);
  } catch (e) {
    await show([message(e)]);
  }
}

/** Magic lens: read the marked part of the page and put its translation beside it. */
export async function lens(tabId: string, region: Region): Promise<void> {
  let text = '';
  try {
    text = (await bridge.ocrRead(region, false)).trim();
  } catch (e) {
    toast(message(e));
    return;
  } finally {
    useUI.setState({ tool: null });
  }
  if (!text) {
    toast(tx('Seçilen alanda metin bulunamadı.'));
    return;
  }
  const rect = panes.rectOf(tabId);
  const x = Math.round(region.x * (rect?.w ?? 0));
  const y = Math.round((region.y + region.h) * (rect?.h ?? 0));
  const show = (lines: string[]) => bridge.paneTool(tabId, 'bubble', [x, y, tx('Çeviri'), lines]).catch(() => {});
  await panes.whenShown();
  await show([tx('Çevriliyor…')]);
  try {
    await show(await ai.translateBatch([text.slice(0, 4000)], ask));
  } catch (e) {
    await bridge.clipboardWrite(text).catch(() => {});
    await show([message(e), tx('Okunan metin panoya kopyalandı.')]);
  }
}

// ───────────────────────────── voice ─────────────────────────────

export function runCommand(command: ai.VoiceCommand): void {
  const ui = useUI.getState();
  const id = ui.activeTabId;
  switch (command.kind) {
    case 'search':
      if (id) void ui.navigate(id, command.query);
      return;
    case 'summarize':
      return void summarize();
    case 'new_tab':
      return void ui.newTab();
    case 'close_tab':
      if (id) ui.closeTab(id);
      return;
    case 'next_tab':
      return ui.cycleTab(1);
    case 'previous_tab':
      return ui.cycleTab(-1);
    default:
      return void ui.pageAction(command.kind);
  }
}

/** Turn a recording into text with the user's speech server. */
export async function heard(audio: string, mime: string): Promise<string> {
  return (await bridge.aiTranscribe(audio, 'ses.webm', mime, 'json')).trim();
}

export const failed = message;

// ───────────────────────────── hands free ─────────────────────────────

let listening = 0;
let stopListening: (() => void) | null = null;
let hearing = false;

async function sentence(audio: Blob, run: number): Promise<void> {
  // One at a time: while a sentence is being read, later ones are dropped.
  if (hearing) return;
  hearing = true;
  try {
    const said = await heard(await base64(audio), 'audio/webm');
    const rest = run === listening ? afterWakeWord(said) : null;
    if (!rest) return;
    const command = ai.parseVoiceCommand(rest);
    if (!command) return void toast(tx('Komut olarak anlaşılamadı: “{0}”', rest));
    if (command.kind === 'summarize') useUI.getState().setPanel('ai');
    runCommand(command);
  } catch (e) {
    toast(message(e));
    await setHandsFree(false);
  } finally {
    hearing = false;
  }
}

export async function setHandsFree(on: boolean): Promise<void> {
  const run = ++listening;
  stopListening?.();
  stopListening = null;
  useAi.setState({ handsFree: false });
  if (!on) return;
  try {
    const off = await listen((audio) => void sentence(audio, run));
    // Switched off, or locked, while the microphone was being opened.
    if (run !== listening) return off();
    stopListening = off;
    useAi.setState({ handsFree: true });
  } catch (e) {
    useAi.setState({ error: message(e) });
  }
}

// Page text, answers and conversations do not outlive the unlocked session.
useUI.subscribe((s, prev) => {
  if ((s.phase !== 'unlocked' && prev.phase === 'unlocked') || (s.ghost && !prev.ghost)) {
    era++;
    captionRun++;
    void setHandsFree(false);
    useAi.setState({ busy: null, error: null, answer: null, chats: {}, captionsTab: null });
  }
});
