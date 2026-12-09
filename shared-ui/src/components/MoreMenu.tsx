import { tx } from '../lib/lang';
import { useState } from 'react';
import { activeTab, useUI } from '../store';
import { useBookmarksBarOn } from './BookmarksBar';
import { Menu, type MenuItem } from './Menu';
import { openRing } from './RadialCommandRing';
import { IconButton } from './ui';
import {
  ActivityIcon,
  ClockIcon,
  EraserIcon,
  EyeIcon,
  FolderIcon,
  GamepadIcon,
  GearIcon,
  GridIcon,
  MoonIcon,
  MoreIcon,
  NoteIcon,
  PaletteIcon,
  PuzzleIcon,
  QrIcon,
  RingIcon,
  ScanIcon,
  SparkIcon,
  SplitIcon,
  StarIcon,
  SyncIcon,
  VolumeIcon,
} from './icons';

/** The "more tools" menu at the end of the toolbar. */
export function MoreButton({ compact = false }: { compact?: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const xray = useUI((s) => s.xray);
  const dark = useUI((s) => activeTab(s)?.dark ?? false);
  const barOn = useBookmarksBarOn();

  const items = (): MenuItem[] => {
    const s = useUI.getState();
    // On the compact bar the buttons that do not fit the line are the first entries here.
    const tucked: MenuItem[] = compact
      ? [
          { label: tx('Bölünmüş görünüm'), icon: <SplitIcon width={14} height={14} />, checked: s.split.enabled, run: () => s.toggleSplit() },
          { label: tx('Oyun Modu'), icon: <GamepadIcon width={14} height={14} />, checked: s.pulse.active, run: () => void s.toggleGameMode() },
          { label: tx('Tema Stüdyosu'), icon: <PaletteIcon width={14} height={14} />, run: () => s.setThemeOpen(true) },
          { label: tx('Oturumu Temizle'), icon: <EraserIcon width={14} height={14} />, run: () => s.setClearOpen(true) },
        ]
      : [];
    return [
      ...tucked,
      { label: tx('Yer imleri'), icon: <StarIcon width={14} height={14} />, hint: 'Ctrl+B', separated: compact, run: () => s.setPanel('bookmarks') },
      { label: tx('Yer imleri çubuğu'), icon: <StarIcon width={14} height={14} />, hint: 'Ctrl+Shift+B', checked: barOn, run: () => s.toggleBookmarksBar() },
      { label: tx('Geçmiş'), icon: <ClockIcon width={14} height={14} />, hint: 'Ctrl+H', run: () => s.openHistory() },
      { label: tx('X-Ray aç/kapat'), icon: <EyeIcon width={14} height={14} />, checked: xray, separated: true, run: () => s.toggleXray() },
      { label: tx('Sayfa araçları'), icon: <ScanIcon width={14} height={14} />, run: () => s.setPanel('page') },
      { label: tx('Sayfayı özetle'), icon: <SparkIcon width={14} height={14} />, run: () => void s.summarize() },
      { label: tx('Okuma görünümü'), icon: <NoteIcon width={14} height={14} />, run: () => s.toggleReading() },
      { label: tx('Yerel yardımcı'), icon: <SparkIcon width={14} height={14} />, run: () => s.setPanel('ai') },
      { label: tx('Sayfa ajanı'), icon: <SparkIcon width={14} height={14} />, run: () => s.setPanel('agent') },
      { label: tx('Medya ve sesli dinle'), icon: <VolumeIcon width={14} height={14} />, run: () => s.setPanel('media') },
      { label: tx('Sepet'), icon: <FolderIcon width={14} height={14} />, run: () => s.setPanel('basket') },
      { label: tx('Çevrimdışı çanta'), icon: <FolderIcon width={14} height={14} />, run: () => s.setPanel('bag') },
      { label: tx('Yerel hafıza'), icon: <ClockIcon width={14} height={14} />, run: () => s.setPanel('memory') },
      { label: tx('Çalışma tuvali'), icon: <GridIcon width={14} height={14} />, run: () => s.openCanvas() },
      { label: tx('Stüdyo'), icon: <GridIcon width={14} height={14} />, run: () => s.openStudio() },
      { label: tx('Sistem Durumu'), icon: <ActivityIcon width={14} height={14} />, run: () => s.openHealth() },
      { label: tx('Takip ve makrolar'), icon: <FolderIcon width={14} height={14} />, run: () => s.setPanel('auto') },
      { label: tx('Dosya istasyonu'), icon: <PuzzleIcon width={14} height={14} />, run: () => s.setPanel('station') },
      { label: tx('Ekran görüntüsü'), icon: <ScanIcon width={14} height={14} />, run: () => void s.screenshot(false) },
      { label: tx('Komut halkası'), icon: <RingIcon width={14} height={14} />, run: () => openRing() },
      { label: tx('Gece modu (bu sekme)'), icon: <MoonIcon width={14} height={14} />, hint: 'Alt+D', checked: dark, separated: true, run: () => void s.toggleForceDark() },
      { label: tx('Alandan metin oku'), icon: <ScanIcon width={14} height={14} />, hint: 'Alt+S', run: () => void s.readArea() },
      { label: tx('QR ile aktar'), icon: <QrIcon width={14} height={14} />, hint: 'Alt+Q', run: () => void s.showQr() },
      { label: tx('Cihaz Eşitleme'), icon: <SyncIcon width={14} height={14} />, separated: true, run: () => s.setPanel('sync') },
      { label: tx('Eklentiler'), icon: <PuzzleIcon width={14} height={14} />, run: () => s.setPanel('extensions') },
      { label: tx('Ayarlar'), icon: <GearIcon width={14} height={14} />, run: () => s.openSettings() },
    ];
  };

  return (
    <>
      <IconButton
        label={tx('Diğer araçlar')}
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.right - 208, y: r.bottom + 4 });
        }}
      >
        <MoreIcon width={16} height={16} />
      </IconButton>
      {at && <Menu label={tx('Diğer araçlar')} at={at} items={items()} onClose={() => setAt(null)} />}
    </>
  );
}
