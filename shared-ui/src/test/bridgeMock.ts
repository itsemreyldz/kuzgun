import { vi } from 'vitest';
import { makeVault, STATS } from './vaultFixture';

export { makeVault, STATS };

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
    paneFind: fn(),
    panePrint: fn(),
    paneZoom: fn(),
    closeHolds: fn(),
    closeStay: fn(),
    closeAnyway: fn(),
    onClosing: fn(),
    appInfo: fn(),
    langSet: fn(),
    shellTheme: fn(),
    vaultCreate: fn(),
    vaultUnlock: fn(),
    vaultLock: fn(),
    usageStatus: fn(),
    usageCreate: fn(),
    usageOpen: fn(),
    usageToStandard: fn(),
    usageToProtected: fn(),
    usageCode: fn(),
    usageRecover: fn(),
    usageSetAside: fn(),
    guestStart: fn(),
    guestOpen: fn(),
    downloadPause: fn(),
    downloadResumable: fn(),
    downloadsAtLock: fn(),
    downloadsAtLockSet: fn(),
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
    ruleStayHere: fn(),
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
    runBegin: fn(),
    runFront: fn(),
    pagesWithText: fn(),
    capsulesList: fn(),
    capsuleOpen: fn(),
    capsuleSave: fn(),
    capsuleRemove: fn(),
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
    downloadOpen: fn(),
    onDownloadsChanged: fn(),
    netPrefetch: fn(),
    shieldSetSite: fn(),
    siteShredSet: fn(),
    siteShred: fn(),
    siteGrant: fn(),
    siteGrantEnd: fn(),
    shieldPause: fn(),
    siteKept: fn(),
    siteWipe: fn(),
    smallWindowOpen: fn(),
    smallWindowShow: fn(),
    smallWindowClose: fn(),
    smallWindowHome: fn(),
    mainWindowForward: fn(),
    onSmall: fn(),
    smallContext: fn(),
    smallAct: fn(),
    onGrants: fn(),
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
    paneFloat: fn(),
    panePlayer: fn(),
    paneCertificate: fn(),
    playerPlace: fn(),
    playerOnTop: fn(),
    playerSize: fn(),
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
    updateStatus: fn(),
    updateCheck: fn(),
    updateDownload: fn(),
    updateCancel: fn(),
    updateInstall: fn(),
    updateNewsSeen: fn(),
    onUpdateStatus: fn(),
    appPreviousVersion: fn(),
    appRollback: fn(),
    onFiltersUpdated: fn(),
    importSources: fn(),
    importPreview: fn(),
    importPreviewFile: fn(),
    importApply: fn(),
    importCancel: fn(),
    importUndo: fn(),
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
    windowUnwanted: fn(),
    otherBrowsers: fn(),
    openElsewhere: fn(),
    sitePrefs: fn(),
    paneTrail: fn(),
    siteZoomKeep: fn(),
    paneTrailGo: fn(),
    sitePrefsSet: fn(),
    focusReady: fn(),
    agentPage: fn(),
    studioPage: fn(),
    studioScan: fn(),
    studioAnnotate: fn(),
    studioFind: fn(),
    studioSigned: fn(),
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
    dpiNames: fn(),
    appRelaunch: fn(),
    drawingState: fn(),
    drawingChoose: fn(),
    onDrawing: fn(),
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
    healthNotes: fn(),
    healthNotesKeep: fn(),
    healthNotesClear: fn(),
    launcherStatus: fn(),
    spotlightContext: fn(),
    spotlightSearch: fn(),
    spotlightOpen: fn(),
    spotlightNotes: fn(),
    spotlightRun: fn(),
    spotlightCopy: fn(),
    spotlightAi: fn(),
    spotlightFit: fn(),
    spotlightClose: fn(),
    onSpotlight: fn(),
    popupOpen: fn(),
    popupClose: fn(),
    popupContext: fn(),
    popupFit: fn(),
    popupNotify: fn(),
    popupAction: fn(),
    popupEmptied: fn(),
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
    wallpaperSet: fn(),
    wallpaperRead: fn(),
    wallpaperRemove: fn(),
    whatsNewClose: fn(),
    defaultAppsOpen: fn(),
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
    paneShotPage: fn(),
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
/** Nothing asked yet. */
export const NO_UPDATE = { stage: 'idle' as const, reason: null, version: null, date: null, notes: null, size: null, received: 0, metered: false, checked_ms: 0, installed: null, news: false };

export function resetBridgeMock() {
  const b = bridgeModule.bridge as Record<string, ReturnType<typeof vi.fn>>;
  for (const f of Object.values(b)) f.mockReset();
  bridgeModule.setNativeTitle.mockReset();
  bridgeModule.setNativeTitle.mockResolvedValue(undefined);
  b.shieldCheck!.mockResolvedValue({ action: 'allow' });
  b.shieldStats!.mockResolvedValue(STATS);
  b.shieldEventsSince!.mockResolvedValue([]);
  b.ghostBurn!.mockResolvedValue(undefined);
  b.windowUnwanted!.mockResolvedValue(undefined);
  b.langSet!.mockResolvedValue(undefined);
  b.shellTheme!.mockResolvedValue(undefined);
  b.updateNewsSeen!.mockResolvedValue(undefined);
  b.panesSync!.mockResolvedValue(undefined);
  b.onPaneEvent!.mockResolvedValue(() => {});
  b.vaultLock!.mockResolvedValue(undefined);
  b.usageStatus!.mockResolvedValue({ mode: 'protected', offered: true, has_password: true, has_code: false });
  b.guestStart!.mockResolvedValue(undefined);
  b.downloadPause!.mockResolvedValue(undefined);
  b.downloadResumable!.mockResolvedValue(true);
  b.downloadsAtLock!.mockResolvedValue('continue');
  b.downloadsAtLockSet!.mockResolvedValue(undefined);
  b.onUpdateStatus!.mockResolvedValue(() => {});
  b.updateStatus!.mockResolvedValue(NO_UPDATE);
  b.updateCheck!.mockResolvedValue({ ...NO_UPDATE, stage: 'current', checked_ms: 1_700_000_000_000 });
  b.appPreviousVersion!.mockResolvedValue(null);
  b.appRollback!.mockResolvedValue(undefined);
  b.onFiltersUpdated!.mockResolvedValue(() => {});
  b.onShieldChanged!.mockResolvedValue(() => {});
  b.onDownloadsChanged!.mockResolvedValue(() => {});
  b.historyRecord!.mockResolvedValue(null);
  b.sessionSave!.mockResolvedValue(undefined);
  b.pagesWithText!.mockResolvedValue([]);
  b.capsulesList!.mockResolvedValue([]);
  b.ruleStayHere!.mockResolvedValue(undefined);
  b.downloadsList!.mockResolvedValue([]);
  b.downloadCancel!.mockResolvedValue(undefined);
  b.downloadResume!.mockResolvedValue(undefined);
  b.downloadRemove!.mockResolvedValue(undefined);
  b.downloadReveal!.mockResolvedValue(undefined);
  b.downloadOpen!.mockResolvedValue(true);
  b.netPrefetch!.mockResolvedValue(true);
  b.panesAudible!.mockResolvedValue([]);
  b.paneFloat!.mockResolvedValue('none');
  b.panePlayer!.mockResolvedValue({ state: 'none' });
  b.playerPlace!.mockResolvedValue({ on_top: true });
  b.shellFocus!.mockResolvedValue(undefined);
  b.paneFocus!.mockResolvedValue(undefined);
  b.paneHistory!.mockResolvedValue(undefined);
  b.importSources!.mockResolvedValue([]);
  b.runBegin!.mockResolvedValue({ cut_off: 0, front: null });
  b.runFront!.mockResolvedValue(undefined);
  b.importCancel!.mockResolvedValue(undefined);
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
  b.onClosing!.mockResolvedValue(() => {});
  for (const name of ['paneFind', 'panePrint', 'paneZoom', 'closeHolds', 'closeStay', 'closeAnyway']) b[name]!.mockResolvedValue(undefined);
  b.onPressure!.mockResolvedValue(() => {});
  b.onDrawing!.mockResolvedValue(() => {});
  b.drawingState!.mockResolvedValue({ choice: 'compatible', optimized: false, next: false, assisted: false, pen: false });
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
  b.launcherStatus!.mockResolvedValue({ listening: false, spare: null });
  b.healthSnapshot!.mockResolvedValue({ processes: [], agents: [] });
  b.healthStop!.mockResolvedValue(undefined);
  b.healthReport!.mockResolvedValue('KUZGUN error report');
  b.healthReportSave!.mockResolvedValue(null);
  b.healthNotes!.mockResolvedValue([true, 0]);
  b.healthNotesKeep!.mockResolvedValue(undefined);
  b.healthNotesClear!.mockResolvedValue(undefined);
  b.onSpotlight!.mockResolvedValue(() => {});
  b.popupOpen!.mockResolvedValue(7);
  b.popupClose!.mockResolvedValue(undefined);
  b.popupFit!.mockResolvedValue(undefined);
  b.spotlightFit!.mockResolvedValue(undefined);
  b.popupNotify!.mockResolvedValue(undefined);
  b.popupAction!.mockResolvedValue(undefined);
  b.popupEmptied!.mockResolvedValue(undefined);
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
  b.dpiNames!.mockResolvedValue(null);
  b.appRelaunch!.mockResolvedValue(undefined);
  b.paneSetAudio!.mockResolvedValue(undefined);
  b.siteKept!.mockResolvedValue({ cookies: 0, bytes: 0 });
  for (const name of ['smallWindowOpen', 'smallWindowShow', 'smallWindowClose', 'smallWindowHome', 'mainWindowForward', 'smallAct']) b[name]!.mockResolvedValue(undefined);
  b.lookalikeAllow!.mockResolvedValue(undefined);
  b.windowCaptureGuard!.mockResolvedValue(undefined);
  b.decoyStatus!.mockResolvedValue(false);
  b.passwordsHealth!.mockResolvedValue([]);
  b.notesList!.mockResolvedValue([]);
  b.cardsList!.mockResolvedValue([]);
}
