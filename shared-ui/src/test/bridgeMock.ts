import { vi } from 'vitest';
import type { ShieldStats, VaultView } from '../lib/types';

export const STATS: ShieldStats = {
  enabled: true,
  rules: 120,
  exceptions: 4,
  list_version: '2026.12.07',
  blocked_total: 0,
  ads: 0,
  trackers: 0,
  fingerprints: 0,
  cookies: 0,
  malware: 0,
};

export function makeVault(over: Partial<VaultView['data']> = {}): VaultView {
  return {
    data: {
      schema_version: 7,
      settings: {
        auto_update: true,
        shield_enabled: true,
        block_third_party_cookies: true,
        fingerprint_guard: true,
        ghost_decoy: 'news',
        save_history: true,
        memory_saver: true,
        sleep_after_minutes: 15,
        preconnect: true,
        search_cockpit: true,
        cookie_banners: true,
        youtube_cleaner: true,
        game_mode_auto: true,
        launcher: false,
        beta_channel: false,
        keyboard_mode: false,
        single_keys: {},
        shortcuts: {},
        high_contrast: false,
        dpi_optimize: false,
        extensions_enabled: false,
        show_status_bar: true,
        strip_tracking: true,
        lookalike_warning: true,
        public_wifi_shield: true,
        capture_guard: true,
        vertical_tabs: false,
        group_tabs: false,
        auto_duck: true,
        link_hints: true,
        mouse_gestures: true,
        link_preview: true,
        link_preview_hover: false,
        form_recovery: true,
        video_memory: true,
        clipboard_guard: true,
        dictionary: false,
        warm_filter: 0,
        webrtc_guard: true,
        auto_dark: false,
        sunset_at: '',
        parcel_card: false,
        change_highlight: true,
        restore_session: false,
        home_hidden: [],
        download_limit_kbps: 0,
        clipboard_links: true,
        recall: false,
        compact_bar: false,
        bookmarks_bar: false,
        auto_lock: 'on_close',
        clipboard_clear_secs: 0,
        workspaces: {},
      },
      theme: { preset: 'onyx', mode: 'obsidian', accent: '#10B981', ghost_accent: '#E11D48', glass_opacity: 0.92, glass_blur: 24, site_tint: true },
      bookmarks: [],
      folders: [],
      history: [],
      session: [],
      shield_exceptions: [],
      filter_serial: 1,
      hardware_seed: 42,
      snoozed: [],
      sites: [],
      macros: [],
      dock: [],
      local: { ai_endpoint: 'http://127.0.0.1:11434', ai_model: '', ai_embed_model: '', speech_endpoint: '', speech_model: 'whisper-1', ffmpeg: '' },
      ...over,
    },
    generation: 1,
    recovered: false,
    restored_from: null,
    migrated_from: null,
    key_locked: true,
  };
}

const fn = <T extends (...a: never[]) => unknown>() => vi.fn<T>();

/** A fully mocked `bridge` module. Tests reconfigure the vi.fn()s they care about. */
export const bridgeModule = {
  isNativeShell: () => true,
  toCmdError: (e: unknown) =>
    e && typeof e === 'object' && 'code' in e && 'message' in e
      ? { code: String((e as { code: unknown }).code), message: String((e as { message: unknown }).message) }
      : { code: 'internal', message: typeof e === 'string' ? e : 'Bilinmeyen hata' },
  setNativeTitle: vi.fn(async () => {}),
  requestAttention: vi.fn(async () => {}),
  windowControls: {
    minimize: vi.fn(async () => {}),
    toggleMaximize: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    isMaximized: vi.fn(async () => false),
    onResized: vi.fn(async () => () => {}),
  },
  bridge: {
    paneHistory: fn(),
    appInfo: fn(),
    langSet: fn(),
    shellTheme: fn(),
    vaultCreate: fn(),
    vaultUnlock: fn(),
    vaultLock: fn(),
    vaultSnapshot: fn(),
    vaultChangePassword: fn(),
    updateSettings: fn(),
    updateTheme: fn(),
    setGhostDecoy: fn(),
    addBookmark: fn(),
    removeBookmark: fn(),
    updateBookmark: fn(),
    describeBookmark: fn(),
    dockAdd: fn(),
    dockRemove: fn(),
    privacySummary: fn(),
    insecureAllow: fn(),
    networkOpen: fn(),
    onNetwork: fn(),
    onTray: fn(),
    onPressure: fn(),
    onAppFocus: fn(),
    takeOpened: fn(),
    onOpened: fn(),
    comparePages: fn(),
    paneFavicon: vi.fn(async (): Promise<string | null> => null),
    phonePick: fn(),
    phoneDrop: fn(),
    phoneText: fn(),
    phoneStop: fn(),
    onPhone: fn(),
    usbDrives: fn(),
    usbKeyStatus: fn(),
    usbKeySet: fn(),
    onUsbKey: fn(),
    pinsSet: fn(),
    feedAdd: fn(),
    feedRemove: fn(),
    feedNews: fn(),
    paneSuspend: fn(),
    paneMemory: fn(),
    controlHeld: fn(),
    noticesQuiet: fn(),
    miniMode: fn(),
    createFolder: fn(),
    renameFolder: fn(),
    removeFolder: fn(),
    historyRecord: fn(),
    historyRemove: fn(),
    historyClear: fn(),
    sessionSave: fn(),
    sessionClear: fn(),
    downloadsList: fn(),
    downloadCancel: fn(),
    downloadResume: fn(),
    downloadHash: fn(),
    downloadUrl: fn(),
    downloadSplit: fn(),
    pageFiles: fn(),
    pageFilesSave: fn(),
    downloadRemove: fn(),
    downloadSave: fn(),
    downloadReveal: fn(),
    onDownloadsChanged: fn(),
    netPrefetch: fn(),
    shieldSetSite: fn(),
    siteShredSet: fn(),
    siteShred: fn(),
    wallRequests: fn(),
    wallBlock: fn(),
    aliasAddressSet: fn(),
    aliasFill: fn(),
    passkeyArm: fn(),
    passkeyDisarm: fn(),
    passkeysList: fn(),
    passkeysRemove: fn(),
    onPasskey: fn(),
    recallKeep: fn(),
    recallSearch: fn(),
    recallCount: fn(),
    recallForget: fn(),
    recallClear: fn(),
    bagCompare: fn(),
    onShieldChanged: fn(),
    panesAudible: fn(),
    shellFocus: fn(),
    paneFocus: fn(),
    shieldCheck: fn(),
    shieldStats: fn(),
    shieldEventsSince: fn(),
    shieldRecentEvents: fn(),
    shieldSetEnabled: fn(),
    pageSummary: fn(),
    ghostBurn: fn(),
    panesSync: fn(),
    onPaneEvent: fn(),
    refreshFilters: fn(),
    appUpdateCheck: fn(),
    appUpdateInstall: fn(),
    onUpdateReady: fn(),
    onUpdateProgress: fn(),
    appPreviousVersion: fn(),
    appRollback: fn(),
    onFiltersUpdated: fn(),
    importSources: fn(),
    importBookmarks: fn(),
    importTabs: fn(),
    importPasswordsCsv: fn(),
    importDeleteCsv: fn(),
    qrCode: fn(),
    clipboardWrite: fn(),
    paneSelection: fn(),
    paneForceDark: fn(),
    paneTool: vi.fn(async (..._a: unknown[]): Promise<unknown> => null),
    paneFormRestore: vi.fn(async (..._a: unknown[]) => 0),
    paneSavePdf: vi.fn(async (..._a: unknown[]): Promise<string | null> => null),
    pageChanges: vi.fn(async (..._a: unknown[]) => 0),
    linkPreview: vi.fn(async (..._a: unknown[]) => {}),
    sitePrefs: fn(),
    sitePrefsSet: fn(),
    focusReady: fn(),
    agentPage: fn(),
    studioPage: fn(),
    studioScan: fn(),
    studioAnnotate: fn(),
    studioFlatten: fn(),
    studioSqlite: fn(),
    studioRequest: fn(),
    textSave: fn(),
    studioReadPicture: fn(),
    recordingSave: fn(),
    aiLook: fn(),
    studioProof: fn(),
    studioProofCheck: fn(),
    hubStatus: fn(),
    hubDownload: fn(),
    hubCancel: fn(),
    hubDelete: fn(),
    hubStart: fn(),
    hubStop: fn(),
    onHub: fn(),
    sdkList: fn(),
    sdkCheck: fn(),
    sdkInstall: fn(),
    sdkRemove: fn(),
    sdkTheme: fn(),
    sdkRun: fn(),
    sdkStore: fn(),
    sdkStoreGet: fn(),
    addonsGet: fn(),
    addonsSet: fn(),
    addonRead: fn(),
    addonHoldingsSet: fn(),
    addonMarket: fn(),
    addonLeaks: fn(),
    addonTunnelsSet: fn(),
    addonTunnelSpace: fn(),
    addonFeedRead: fn(),
    addonFocusSites: fn(),
    addonFocusStart: fn(),
    addonFocusStop: fn(),
    addonPriceLook: fn(),
    addonPriceRemove: fn(),
    addonSourceSave: fn(),
    addonSourceRemove: fn(),
    addonCardsAdd: fn(),
    addonCardRemove: fn(),
    meshHost: fn(),
    meshJoin: fn(),
    meshStatus: fn(),
    meshStop: fn(),
    meshOptions: fn(),
    meshShare: fn(),
    meshSummarize: fn(),
    dropInbox: fn(),
    dropAccept: fn(),
    dropDismiss: fn(),
    dropSendTab: fn(),
    dropSendText: fn(),
    dropSendFile: fn(),
    onMesh: fn(),
    researchList: fn(),
    researchSave: fn(),
    researchRemove: fn(),
    researchRun: fn(),
    researchSeen: fn(),
    researchReportRemove: fn(),
    onResearch: fn(),
    workflowsList: fn(),
    workflowSave: fn(),
    workflowRemove: fn(),
    boardsList: fn(),
    boardSave: fn(),
    boardRemove: fn(),
    ocrCapture: fn(),
    ocrRead: fn(),
    ocrDiscard: fn(),
    identityGet: fn(),
    identityRotate: fn(),
    panesReset: fn(),
    gameStatus: fn(),
    gameSetManual: fn(),
    onGameChanged: fn(),
    dpiRunning: fn(),
    appRelaunch: fn(),
    passwordsList: fn(),
    passwordsForUrl: fn(),
    passwordsFillCode: fn(),
    personaFill: fn(),
    accountClosingPage: fn(),
    helloStatus: fn(),
    helloEnable: fn(),
    helloDisable: fn(),
    helloUnlock: fn(),
    sessionUnlock: fn(),
    sessionEnable: fn(),
    sharesStatus: fn(),
    healthSnapshot: fn(),
    healthStop: fn(),
    healthReport: fn(),
    healthReportSave: fn(),
    launcherStatus: fn(),
    spotlightContext: fn(),
    spotlightSearch: fn(),
    spotlightOpen: fn(),
    spotlightNotes: fn(),
    spotlightCopy: fn(),
    spotlightAi: fn(),
    spotlightClose: fn(),
    onSpotlight: fn(),
    popupOpen: fn(),
    popupClose: fn(),
    popupContext: fn(),
    popupFit: fn(),
    popupNotify: fn(),
    popupAction: fn(),
    onPopupAction: fn(),
    onPopupClosed: fn(),
    sharesCreate: fn(),
    sharesRemove: fn(),
    sharesRecover: fn(),
    recoverySave: fn(),
    recoveryHide: fn(),
    recoveryPick: fn(),
    recoveryRestore: fn(),
    bagSave: fn(),
    bagList: fn(),
    bagRead: fn(),
    bagRemove: fn(),
    watchTarget: fn(),
    watchersList: fn(),
    watchersAdd: fn(),
    watchersRemove: fn(),
    watchersCheck: fn(),
    onWatch: fn(),
    macroSave: fn(),
    macroRemove: fn(),
    windowPlace: fn(),
    windowScreens: fn(),
    documentsList: fn(),
    documentsAdd: fn(),
    documentsOpen: fn(),
    documentsExport: fn(),
    documentsRemove: fn(),
    passwordsAdd: fn(),
    passwordsUpdate: fn(),
    passwordsRemove: fn(),
    passwordsReveal: fn(),
    passwordsCopy: fn(),
    passwordsCopyText: fn(),
    passwordsGenerate: fn(),
    passwordsFill: fn(),
    passwordsCapture: fn(),
    passwordsCaptureSave: fn(),
    passwordsCaptureDiscard: fn(),
    syncHostStart: fn(),
    syncHostStop: fn(),
    syncDiscover: fn(),
    syncConnect: fn(),
    syncExport: fn(),
    syncPickPackage: fn(),
    syncImport: fn(),
    onSync: fn(),
    extensionsList: fn(),
    extensionsPick: fn(),
    extensionsInstall: fn(),
    extensionsDiscard: fn(),
    extensionsSetEnabled: fn(),
    extensionsRemove: fn(),
    extensionsOpen: fn(),
    onOpenUrl: fn(),
    paneSetAudio: fn(),
    lookalikeAllow: fn(),
    windowCaptureGuard: fn(),
    windowFullscreen: fn(),
    paneExitFullscreen: fn(),
    paneEndRenderer: fn(),
    clipboardRead: fn(),
    exchangeRates: fn(),
    decoyStatus: fn(),
    decoySet: fn(),
    decoyRemove: fn(),
    passwordsHealth: fn(),
    notesList: fn(),
    notesGet: fn(),
    notesSave: fn(),
    notesRemove: fn(),
    cardsList: fn(),
    cardsAdd: fn(),
    cardsRemove: fn(),
    cardsCopy: fn(),
    cardsFill: fn(),
    snoozeTab: fn(),
    snoozeWakeDue: fn(),
    snoozeRemove: fn(),
    localConfigSet: fn(),
    aiModels: fn(),
    aiChat: fn(),
    aiTranscribe: fn(),
    subtitleFile: fn(),
    notesAddPage: fn(),
    cleanLink: fn(),
    saveImage: fn(),
    shelfAdd: fn(),
    shelfUpload: fn(),
    shelfDrag: fn(),
    paneScreenshot: fn(),
    mediaStreams: fn(),
    mediaDownload: fn(),
    ffmpegReady: fn(),
    ffmpegPick: fn(),
    convertMedia: fn(),
    pdfPages: fn(),
    pdfMerge: fn(),
    pdfExtract: fn(),
  },
};

/** Reset every mock to a benign default (allow everything, empty telemetry). */
export function resetBridgeMock() {
  const b = bridgeModule.bridge as Record<string, ReturnType<typeof vi.fn>>;
  for (const f of Object.values(b)) f.mockReset();
  bridgeModule.setNativeTitle.mockReset();
  bridgeModule.setNativeTitle.mockResolvedValue(undefined);
  b.shieldCheck!.mockResolvedValue({ action: 'allow' });
  b.shieldStats!.mockResolvedValue(STATS);
  b.shieldEventsSince!.mockResolvedValue([]);
  b.ghostBurn!.mockResolvedValue(undefined);
  b.langSet!.mockResolvedValue(undefined);
  b.shellTheme!.mockResolvedValue(undefined);
  b.panesSync!.mockResolvedValue(undefined);
  b.onPaneEvent!.mockResolvedValue(() => {});
  b.vaultLock!.mockResolvedValue(undefined);
  b.onUpdateReady!.mockResolvedValue(() => {});
  b.onUpdateProgress!.mockResolvedValue(() => {});
  b.appPreviousVersion!.mockResolvedValue(null);
  b.appRollback!.mockResolvedValue(undefined);
  b.onFiltersUpdated!.mockResolvedValue(() => {});
  b.onShieldChanged!.mockResolvedValue(() => {});
  b.onDownloadsChanged!.mockResolvedValue(() => {});
  b.historyRecord!.mockResolvedValue(null);
  b.sessionSave!.mockResolvedValue(undefined);
  b.downloadsList!.mockResolvedValue([]);
  b.downloadCancel!.mockResolvedValue(undefined);
  b.downloadResume!.mockResolvedValue(undefined);
  b.downloadRemove!.mockResolvedValue(undefined);
  b.downloadReveal!.mockResolvedValue(undefined);
  b.netPrefetch!.mockResolvedValue(true);
  b.panesAudible!.mockResolvedValue([]);
  b.shellFocus!.mockResolvedValue(undefined);
  b.paneFocus!.mockResolvedValue(undefined);
  b.paneHistory!.mockResolvedValue(undefined);
  b.importSources!.mockResolvedValue([]);
  b.clipboardWrite!.mockResolvedValue(undefined);
  b.paneSelection!.mockResolvedValue('');
  b.paneForceDark!.mockImplementation(async (_id: string, on: boolean) => (on ? 'on' : 'off'));
  b.ocrDiscard!.mockResolvedValue(undefined);
  b.panesReset!.mockResolvedValue(undefined);
  b.gameStatus!.mockResolvedValue({ active: false, manual: false, detected: false });
  b.onGameChanged!.mockResolvedValue(() => {});
  b.onResearch!.mockResolvedValue(() => {});
  b.onOpenUrl!.mockResolvedValue(() => {});
  b.onNetwork!.mockResolvedValue(() => {});
  b.onTray!.mockResolvedValue(() => {});
  b.onPressure!.mockResolvedValue(() => {});
  b.onAppFocus!.mockResolvedValue(() => {});
  b.takeOpened!.mockResolvedValue([]);
  b.onOpened!.mockResolvedValue(() => {});
  b.clipboardRead!.mockResolvedValue('');
  b.onUsbKey!.mockResolvedValue(() => {});
  b.onPhone!.mockResolvedValue(() => {});
  b.phoneStop!.mockResolvedValue(undefined);
  b.networkOpen!.mockResolvedValue(false);
  b.onSync!.mockResolvedValue(() => {});
  b.onMesh!.mockResolvedValue(() => {});
  b.boardsList!.mockResolvedValue([]);
  b.meshStatus!.mockResolvedValue({ state: 'off', clip: false, tasks: true, shared: [] });
  b.meshStop!.mockResolvedValue({ state: 'off', clip: false, tasks: true, shared: [] });
  b.dropInbox!.mockResolvedValue([]);
  b.syncHostStop!.mockResolvedValue(undefined);
  b.passwordsList!.mockResolvedValue([]);
  b.passwordsForUrl!.mockResolvedValue([]);
  b.passwordsFillCode!.mockResolvedValue(undefined);
  b.personaFill!.mockResolvedValue(3);
  b.accountClosingPage!.mockResolvedValue(null);
  b.helloStatus!.mockResolvedValue({ supported: false, enabled: false });
  b.helloEnable!.mockResolvedValue(undefined);
  b.helloDisable!.mockResolvedValue(undefined);
  b.sharesStatus!.mockResolvedValue(null);
  b.launcherStatus!.mockResolvedValue({ listening: false });
  b.healthSnapshot!.mockResolvedValue({ processes: [], agents: [] });
  b.healthStop!.mockResolvedValue(undefined);
  b.healthReport!.mockResolvedValue('KUZGUN error report');
  b.healthReportSave!.mockResolvedValue(null);
  b.onSpotlight!.mockResolvedValue(() => {});
  b.popupOpen!.mockResolvedValue(7);
  b.popupClose!.mockResolvedValue(undefined);
  b.popupFit!.mockResolvedValue(undefined);
  b.popupNotify!.mockResolvedValue(undefined);
  b.popupAction!.mockResolvedValue(undefined);
  b.onPopupAction!.mockResolvedValue(() => {});
  b.onPopupClosed!.mockResolvedValue(() => {});
  b.sharesRemove!.mockResolvedValue(undefined);
  b.documentsList!.mockResolvedValue([]);
  b.bagList!.mockResolvedValue([]);
  b.bagSave!.mockResolvedValue(undefined);
  b.bagRemove!.mockResolvedValue(undefined);
  b.researchList!.mockResolvedValue({ topics: [], reports: [] });
  b.researchSeen!.mockResolvedValue(undefined);
  b.workflowsList!.mockResolvedValue([]);
  b.watchersList!.mockResolvedValue([]);
  b.watchersAdd!.mockResolvedValue(undefined);
  b.watchersRemove!.mockResolvedValue(undefined);
  b.onWatch!.mockResolvedValue(() => {});
  b.windowPlace!.mockResolvedValue(undefined);
  b.windowScreens!.mockResolvedValue(1);
  b.recoverySave!.mockResolvedValue(null);
  b.recoveryHide!.mockResolvedValue(null);
  b.recoveryPick!.mockResolvedValue(null);
  b.documentsAdd!.mockResolvedValue('d1');
  b.documentsExport!.mockResolvedValue(null);
  b.documentsRemove!.mockResolvedValue(undefined);
  b.shelfAdd!.mockResolvedValue(1);
  b.shelfUpload!.mockResolvedValue(undefined);
  b.shelfDrag!.mockResolvedValue(undefined);
  b.passwordsCaptureDiscard!.mockResolvedValue(undefined);
  b.extensionsDiscard!.mockResolvedValue(undefined);
  b.identityGet!.mockResolvedValue({ id: 'AB12CD34', cores: 8, memory_gb: 8, screen_w: 1920, screen_h: 1080, gpu_vendor: 'Google Inc. (Intel)', brand: 'Google Chrome' });
  b.dpiRunning!.mockResolvedValue(false);
  b.appRelaunch!.mockResolvedValue(undefined);
  b.paneSetAudio!.mockResolvedValue(undefined);
  b.lookalikeAllow!.mockResolvedValue(undefined);
  b.windowCaptureGuard!.mockResolvedValue(undefined);
  b.decoyStatus!.mockResolvedValue(false);
  b.passwordsHealth!.mockResolvedValue([]);
  b.notesList!.mockResolvedValue([]);
  b.cardsList!.mockResolvedValue([]);
}
