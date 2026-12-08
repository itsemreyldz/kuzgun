// What sort of file a download is, from its name alone.

import { mark } from './lang';

const EXTENSIONS = {
  document: 'pdf doc docx odt rtf txt md xls xlsx ods csv ppt pptx odp epub html htm json xml',
  image: 'png jpg jpeg gif webp avif bmp svg ico tif tiff heic',
  video: 'mp4 mkv webm mov avi wmv m4v mpg mpeg',
  audio: 'mp3 m4a aac ogg opus wav flac wma',
  archive: 'zip rar 7z tar gz bz2 xz zst iso img',
  program: 'exe msi msix apk dmg pkg deb rpm appimage bat cmd ps1 sh jar',
} as const;

export type Kind = keyof typeof EXTENSIONS | 'other';

export const KIND_LABELS: Record<Kind, string> = {
  document: mark('Belge'),
  image: mark('Görsel'),
  video: mark('Video'),
  audio: mark('Müzik ve ses'),
  archive: mark('Arşiv'),
  program: mark('Program'),
  other: mark('Diğer'),
};

const BY_EXTENSION = new Map<string, Kind>(Object.entries(EXTENSIONS).flatMap(([kind, list]) => list.split(' ').map((e) => [e, kind as Kind] as const)));

export function kindOf(fileName: string): Kind {
  const dot = fileName.lastIndexOf('.');
  return (dot > 0 && BY_EXTENSION.get(fileName.slice(dot + 1).toLowerCase())) || 'other';
}
