// Third-party tools and themes, as the shell describes them.

export interface SdkField {
  id: string;
  label: string;
  kind: 'text' | 'long' | 'number' | 'choice';
  options: string[];
  value: string;
}

export interface SdkColors {
  accent: string;
  background: string;
  surface: string;
  raised: string;
}

export interface SdkMeta {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  kind: 'tool' | 'theme';
  reads: string[];
  fields: SdkField[];
  colors: SdkColors | null;
}

export interface SdkEntry {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  kind: 'tool' | 'theme';
}
