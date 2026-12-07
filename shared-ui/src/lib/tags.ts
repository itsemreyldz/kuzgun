// Workspace labels for tabs. Ids are stored in the vault session.

export interface Tag {
  id: string;
  label: string;
  color: string;
}

export const TAGS: readonly Tag[] = [
  { id: 'work', label: 'İş', color: '#38BDF8' },
  { id: 'personal', label: 'Kişisel', color: '#10B981' },
  { id: 'research', label: 'Araştırma', color: '#A78BFA' },
  { id: 'finance', label: 'Finans', color: '#F59E0B' },
];

export const tagOf = (id: string | null | undefined): Tag | undefined => TAGS.find((t) => t.id === id);
