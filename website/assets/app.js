// Fills the two live parts of the page: the downloads and the roadmap.
// Remote text only ever reaches the page through textContent.
import { formatSize, loadRelease, RELEASES_URL } from './release.js';

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const releasesLink = (text) => el('a', { href: RELEASES_URL }, text);

function fileCard(file) {
  const card = el(
    'li',
    { class: 'card download' },
    el('h3', {}, file.label),
    el('p', { class: 'muted mono' }, `${file.name} • ${formatSize(file.size)}`),
    el('a', { class: file.kind === 'setup' ? 'button primary' : 'button', href: file.url }, 'İndir'),
  );
  if (!file.sha256) {
    card.append(el('p', { class: 'muted' }, 'Bu dosya için SHA-256 özeti yayımlanmamış.'));
    return card;
  }
  const copy = el('button', { type: 'button', class: 'button small', 'aria-label': `${file.name} özetini kopyala` }, 'Özeti kopyala');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(file.sha256);
      copy.textContent = 'Kopyalandı';
    } catch {
      copy.textContent = 'Kopyalanamadı';
    }
  });
  card.append(el('p', { class: 'label' }, 'SHA-256'), el('code', { class: 'hash' }, file.sha256), copy);
  return card;
}

async function showDownloads() {
  const box = document.getElementById('download-body');
  if (!box) return;
  const result = await loadRelease();
  if (result.state === 'none') {
    box.replaceChildren(el('p', {}, 'Henüz yayımlanmış bir sürüm yok. İlk sürüm ', releasesLink('GitHub Releases'), ' sayfasında görünecek.'));
    return;
  }
  if (result.state === 'error') {
    box.replaceChildren(el('p', {}, 'Sürüm bilgisi şu anda alınamadı. Dosyalar ve özetler ', releasesLink('GitHub Releases'), ' sayfasında.'));
    return;
  }
  const { release } = result;
  const date = release.date ? new Date(release.date).toLocaleDateString('tr-TR', { dateStyle: 'long' }) : '';
  box.replaceChildren(
    el('p', {}, el('strong', {}, `Son sürüm ${release.version}`), date ? ` • ${date}` : ''),
    el('ul', { class: 'grid three' }, ...release.files.map(fileCard)),
  );
}

const STATUS = { planned: 'Planlandı', active: 'Geliştiriliyor', shipped: 'Yayımlandı' };

async function showRoadmap() {
  const list = document.getElementById('roadmap-list');
  if (!list) return;
  try {
    const res = await fetch('roadmap.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    const roadmap = await res.json();
    list.replaceChildren(
      ...roadmap.items.map((item) =>
        el(
          'li',
          { class: 'card' },
          el('span', { class: `badge ${item.status}` }, STATUS[item.status] ?? item.status),
          el('h3', {}, item.title),
          el('p', { class: 'muted' }, item.summary),
        ),
      ),
    );
    document.getElementById('roadmap-updated').textContent =
      `Son güncelleme: ${new Date(roadmap.updated).toLocaleDateString('tr-TR', { dateStyle: 'long' })}`;
  } catch {
    list.replaceChildren(el('li', { class: 'card' }, 'Yol haritası yüklenemedi.'));
  }
}

showDownloads();
showRoadmap();
