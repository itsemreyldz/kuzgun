// Starting, the vault and locking.
import { isLang, loadLanguage, tx } from '../../lib/lang';
import { bridge, isNativeShell, toCmdError } from '../../lib/bridge';
import { thumbs } from '../../lib/thumbs';
import { errorText } from '../../i18n';
import { type UIState } from '../types';
import { emptySummary, noSplit, closedOverlays, activeTab } from '../model';
import { darkened, cancelTimers, saveSessionNow } from '../effects';
import { type Context } from '../context';
import { memo } from '../memo';

export function sessionSlice(ctx: Context) {
  const { set, get, enterBrowser, subscribe } = ctx;
  return {
    async boot() {
      if (!isNativeShell()) {
        set({ phase: 'native_required' });
        return;
      }
      try {
        const [info, snap] = await Promise.all([bridge.appInfo(), bridge.vaultSnapshot()]);
        const lang = isLang(info.lang) ? info.lang : 'tr';
        // Before the first screen, so nothing flashes in another language.
        await loadLanguage(lang);
        set({ info, lang });
        subscribe();
        if (snap) {
          if (get().phase !== 'unlocked') enterBrowser(snap);
        } else {
          set({ phase: info.vault_exists ? 'locked' : 'onboarding' });
        }
      } catch (e) {
        set({ error: toCmdError(e), phase: 'locked' });
      }
    },

    async createVault(password, settings, preset) {
      set({ busy: true, error: null });
      try {
        await bridge.vaultCreate(password);
        let view = await bridge.updateSettings(settings);
        if (preset && preset !== view.data.theme.preset) view = await bridge.updateTheme({ ...view.data.theme, preset });
        enterBrowser(view);
        // First run: offer to bring bookmarks over, only if there are any.
        void bridge.importSources().then(
          (found) => found.length > 0 && get().phase === 'unlocked' && get().openTool({ kind: 'import' }),
          () => {},
        );
        return true;
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
        return false;
      }
    },

    async unlock(password) {
      set({ busy: true, error: null });
      try {
        enterBrowser(await bridge.vaultUnlock(password));
        return true;
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
        return false;
      }
    },

    async unlockWithDevice() {
      set({ busy: true, error: null });
      try {
        enterBrowser(await bridge.helloUnlock());
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
      }
    },

    async restoreVault(path, password) {
      set({ busy: true, error: null });
      try {
        enterBrowser(await bridge.recoveryRestore(path, password));
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
      }
    },

    async fillPersona() {
      const tab = activeTab(get());
      if (!tab?.url) return get().showToast(tx('Önce formun bulunduğu sayfayı açın.'));
      try {
        const filled = await bridge.personaFill(tab.id);
        get().showToast(filled ? tx('Sahte kimlik dolduruldu ({0} alan). Bu siteye hep aynı kişi görünürsünüz.', filled) : tx('Bu sayfada doldurulacak boş bir alan bulunamadı.'));
      } catch (e) {
        const err = toCmdError(e);
        get().showToast(errorText(err.code, err.message));
      }
    },

    async lock() {
      await saveSessionNow();
      cancelTimers();
      await bridge.vaultLock();
      memo.closed = [];
      thumbs.clear();
      set({
        ...closedOverlays,
        vault: null,
        phase: 'locked',
        tabs: [],
        activeTabId: null,
        split: noSplit,
        events: [],
        lastSeq: 0,
        summary: emptySummary,
        restore: null,
        pageModes: {},
        basket: [],
        mediaPages: {},
        dockOpen: null,
        dockLive: [],
        space: 'daily',
        parked: {},
        news: null,
        ambient: 'home',
        sunset: false,
        revealed: false,
      });
      darkened.clear();
    },
  } satisfies Partial<UIState>;
}
