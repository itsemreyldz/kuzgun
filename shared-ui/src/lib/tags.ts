import { tx } from './lang';
// Workspace labels for tabs. Ids are stored in the vault session.

export interface Tag {
  id: string;
  label: string;
  color: string;
}

export const TAGS: readonly Tag[] = [
  { id: 'work', get label() {
    return tx('İş');
  }, color: '#38BDF8' },
  { id: 'personal', get label() {
    return tx('Kişisel');
  }, color: '#10B981' },
  { id: 'research', get label() {
    return tx('Araştırma');
  }, color: '#A78BFA' },
  { id: 'finance', get label() {
    return tx('Finans');
  }, color: '#F59E0B' },
];

export const tagOf = (id: string | null | undefined): Tag | undefined => TAGS.find((t) => t.id === id);
