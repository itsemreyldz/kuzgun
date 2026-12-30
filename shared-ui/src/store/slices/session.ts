// Starting, the vault and locking.
import { keepDrawing } from '../../features/draw/kept';
import { keepPdf } from '../../features/studio/keptPdf';
import { isLang, loadLanguage, tx } from '../../lib/lang';
import { bridge, isNativeShell, toCmdError } from '../../lib/bridge';
import { forgetOwnPicture } from '../../lib/ownPicture';
import { forgetPlaces } from '../../lib/places';
import { thumbs } from '../../lib/thumbs';
import { errorText } from '../../i18n';
import type { VaultView } from '../../lib/types';
import { type UIState } from '../types';
import { emptySummary, noSplit, closedOverlays, activeTab } from '../model';
import { darkened, sentAudio, cancelTimers, saveSessionNow } from '../effects';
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
        } else if (info.guest) {
          enterBrowser(await bridge.guestOpen());
        } else if (info.vault_exists) {
          await get().refreshUsage();
          if (get().usage?.mode === 'standard') return await get().openWithoutPassword();
          set({ phase: 'locked' });
          // A vault left as a "session" opens without the lock screen; any refusal is just the lock screen.
          await bridge.sessionUnlock().then(enterBrowser, () => {});
        } else {
          set({ phase: 'onboarding' });
        }
      } catch (e) {
        set({ error: toCmdError(e), phase: 'locked' });
      }
    },

    async refreshUsage() {
      const usage = await bridge.usageStatus().catch(() => null);
      if (usage) set({ usage });
    },

    async openWithoutPassword() {
      set({ busy: true, error: null });
      try {
        enterBrowser(await bridge.usageOpen());
      } catch (e) {
        set({ error: toCmdError(e), busy: false, phase: 'locked' });
      }
    },

    async recoverWithCode(code, newPassword) {
      set({ busy: true, error: null });
      try {
        enterBrowser(await bridge.usageRecover(code, newPassword));
        get().showToast(newPassword ? tx('Kasanız açıldı ve artık yeni parolanızı ister.') : tx('Kasanız açıldı ve bu bilgisayarda kendiliğinden açılacak.'));
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
      }
    },

    async createVault(password, settings, theme, hello) {
      set({ busy: true, error: null });
      try {
        await (password === null ? bridge.usageCreate() : bridge.vaultCreate(password));
        let welcomeNote: string | null = null;
        let view: VaultView;
        try {
          view = await bridge.updateSettings(settings);
          // A look that was not chosen stays "untouched", so it never outranks one from another device.
          if (theme && JSON.stringify(theme) !== JSON.stringify(view.data.theme)) view = await bridge.updateTheme(theme);
        } catch (e) {
          // The vault exists now: going back to "create" would only say so for ever.
          const made = await bridge.vaultSnapshot().catch(() => null);
          if (!made) throw e;
          view = made;
          welcomeNote = tx('Kasanız hazır, ama seçimleriniz kaydedilemedi; Ayarlar’dan yeniden yapın.');
        }
        if (hello && password !== null) {
          await bridge.helloEnable(password).catch(() => {
            welcomeNote = tx('Parmak iziyle açma kurulamadı; Ayarlar’dan yeniden deneyebilirsiniz.');
          });
        }
        set({ welcome: true, welcomeNote });
        enterBrowser(view);
        return true;
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
        return false;
      }
    },

    async unlock(password) {
      set({ busy: true, error: null });
      try {
        const before = get().usage?.mode;
        enterBrowser(await bridge.vaultUnlock(password));
        await get().refreshUsage();
        // The folder came from another account: this one was never allowed to open it by itself.
        if (before === 'standard' && get().usage?.mode === 'protected') get().showToast(tx('Kasa bu Windows hesabında parola istiyor. Parolasız açılması için Ayarlar › Gizlilik ve güvenlik’ten Standart’ı seçin.'));
        return true;
      } catch (e) {
        set({ error: toCmdError(e), busy: false });
        return false;
      }
    },

    async unlockWithDevice() {
      set({ error: null });
      try {
        enterBrowser(await bridge.helloUnlock());
      } catch (e) {
        // The password was used meanwhile: its answer is the one to show.
        if (get().phase === 'locked' && !get().busy) set({ error: toCmdError(e) });
      }
    },

    async recoverWithShares(parts, newPassword) {
      set({ busy: true, error: null });
      try {
        enterBrowser(await bridge.sharesRecover(parts, newPassword));
        get().showToast(tx('Parolanız değişti. Eski kurtarma parçaları artık geçersiz; Ayarlar’dan yenilerini oluşturun.'));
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

    async fillAlias() {
      const tab = activeTab(get());
      if (!tab?.url) return get().showToast(tx('Önce formun bulunduğu sayfayı açın.'));
      try {
        const done = await bridge.aliasFill(tab.id);
        const kept = done.with_password ? tx('{0} dolduruldu ve kasaya kaydedildi.', done.address) : tx('{0} dolduruldu. Parola kasada bekliyor; sonraki adımda “Doldur” ile yazın.', done.address);
        get().showToast(done.deliverable ? kept : `${kept} ${tx('Bu adrese e-posta gelmez.')}`);
      } catch (e) {
        const err = toCmdError(e);
        get().showToast(err.code === 'no_form' ? tx('Bu sayfada e-posta kutusu olan bir kayıt formu bulunamadı.') : errorText(err.code, err.message));
      }
    },

    async setAliasAddress(address) {
      await ctx.vaultOp(() => bridge.aliasAddressSet(address), tx('Takma adres e-postası kaydedildi.'));
    },

    fromPasskey(news) {
      set({ passkeyWaiting: false });
      const said = news.state === 'added' ? tx('{0} için passkey kasaya kaydedildi.', news.site) : news.state === 'used' ? tx('{0} için kasadaki passkey kullanıldı.', news.site) : news.state === 'left' ? tx('Sayfa değişti; passkey beklemesi bitti.') : tx('Passkey bekleme süresi doldu.');
      get().showToast(said);
    },

    async openHanded() {
      // Behind the lock or the panic screen they wait in the shell.
      if (get().phase !== 'unlocked' || get().ghost) return;
      const handed = (await bridge.takeOpened().catch(() => null)) ?? [];
      for (const item of handed) {
        if (item.kind === 'package') {
          set({ syncFile: item.path });
          get().setPanel('sync');
          continue;
        }
        if (item.kind === 'link' && get().vault?.data.settings.mini_links) {
          await get().openSmall(item.url);
          continue;
        }
        const blank = get().tabs.find((t) => t.id === get().activeTabId && !t.url && !t.view);
        get().newTab({ url: item.url });
        if (blank) get().closeTab(blank.id);
      }
    },

    fromTray(action) {
      const s = get();
      if (s.phase !== 'unlocked') return;
      if (action === 'lock') return void s.lock();
      if (s.welcome) return;
      // The panic screen stays up: the tray must not open anything behind it.
      if (s.ghost) return;
      if (action === 'new-tab') s.newTab();
      else if (action === 'private') s.switchSpace('ghost');
    },

    finishWelcome() {
      set({ welcome: false, welcomeNote: null });
    },

    async lock() {
      ctx.pendingNavigation.clear();
      await saveSessionNow();
      cancelTimers();
      await bridge.vaultLock();
      memo.vaultEpoch++;
      memo.savedSession = '';
      memo.settingsTurn++;
      memo.playOrder = [];
      memo.closed = [];
      forgetPlaces();
      memo.visited.clear();
      memo.stay.clear();
      memo.noFloat.clear();
      memo.heavy.clear();
      memo.suggested.clear();
      set({ passkeyWaiting: false });
      thumbs.clear();
      forgetOwnPicture();
      keepDrawing(null);
      keepPdf(null);
      set({
        ...closedOverlays,
        vault: null,
        phase: 'locked',
        // The last message may name a page, and its way back would open one.
        toast: null,
        offer: null,
        copied: null,
        settingsSection: null,
        settingsRow: null,
        calm: false,
        downloads: [],
        welcome: false,
        tabs: [],
        activeTabId: null,
        split: noSplit,
        events: [],
        lastSeq: 0,
        summary: emptySummary,
        restore: null,
        cutOff: null,
        pageModes: {},
        basket: [],
        mediaPages: {},
        films: {},
        filmChoice: null,
        grants: [],
        asked: {},
        shieldPauses: {},
        dockOpen: null,
        dockLive: [],
        canvasPages: [],
        space: 'daily',
        parked: {},
        news: null,
        ambient: 'home',
        sunset: false,
        revealed: false,
      });
      darkened.clear();
      sentAudio.clear();
    },
  } satisfies Partial<UIState>;
}
