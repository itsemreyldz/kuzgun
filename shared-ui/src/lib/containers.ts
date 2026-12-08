import { tx } from './lang';
// Account containers: tabs whose sign-ins are kept apart from everything else,
// and the temporary tab that forgets everything when closed.

export type ContainerId = 'work' | 'personal' | 'shopping' | 'temp';

export interface Container {
  id: ContainerId;
  label: string;
  color: string;
}

export const CONTAINERS: readonly Container[] = [
  { id: 'work', get label() {
    return tx('İş');
  }, color: '#38BDF8' },
  { id: 'personal', get label() {
    return tx('Kişisel');
  }, color: '#10B981' },
  { id: 'shopping', get label() {
    return tx('Alışveriş');
  }, color: '#F59E0B' },
  { id: 'temp', get label() {
    return tx('Geçici');
  }, color: '#A78BFA' },
];

export const containerOf = (id: string | undefined): Container | undefined => CONTAINERS.find((c) => c.id === id);

/** Menu wording for opening a tab in one. */
export const openLabel = (c: Container): string => (c.id === 'temp' ? tx('Geçici sekme (kapanınca silinir)') : tx('{0} hesabıyla', c.label));

/** One plain sentence about what the tab keeps. */
export const containerHint = (c: Container): string =>
  c.id === 'temp'
    ? tx('Geçici sekme: kapatınca çerezleri ve önbelleği silinir, geçmişe yazılmaz.')
    : tx('{0} sekmesi: buradaki oturumlar diğer sekmelerden ayrıdır, aynı siteye ikinci bir hesapla girebilirsiniz.', c.label);
