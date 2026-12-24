import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compare, context, digest, inventory, repo, sha, verifyRelease } from './chain.mjs';

export function checkAssets(assets, dir, names, exact = true) {
  if (exact) assert.deepEqual(assets.map(a => a.name).sort(), [...names].sort());
  for (const name of names) {
    const found = assets.filter(a => a.name === name);
    assert.equal(found.length, 1);
    const bytes = readFileSync(join(dir, name));
    assert.equal(found[0].state, 'uploaded');
    assert.equal(found[0].size, bytes.length);
    assert.equal(found[0].digest, 'sha256:' + sha(bytes), 'GitHub digest mismatch for ' + name);
  }
}

/** The name people know; the exact version is in the tag beside it. */
export const title = c => c.beta ? 'KUZGUN Lykia · ön sürüm ' + c.v : 'KUZGUN Lykia · ' + c.v;

export function publicationPolicy(c, releases) {
  const versions = releases.filter(r => !r.draft && r.tag_name.startsWith('v'));
  assert.ok(!releases.some(r => r.tag_name === c.tag), 'Version already exists');
  for (const r of versions) {
    if (c.beta || !r.prerelease) assert.ok(compare(c.tag, r.tag_name) > 0, 'Release would roll back a channel');
  }
  // The Beta channel carries betas, release candidates and stable versions; previews stay out of it.
  return !c.preview && versions.filter(r => !r.tag_name.includes('-alpha.')).every(r => compare(c.tag, r.tag_name) > 0);
}

const gh = (...args) => execFileSync('gh', [...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  env: { ...process.env, GH_REPO: repo, GH_PROMPT_DISABLED: '1' } });
export function publisher(gh, publicKey, scratch = '.') {
  const api = path => JSON.parse(gh('api', 'repos/' + repo + '/' + path));
  const all = () => JSON.parse(gh('api', '--paginate', '--slurp', 'repos/' + repo + '/releases?per_page=100')).flat();
  const release = tag => api('releases/tags/' + tag);

  function verifySource(c) {
    let ref = api('git/ref/tags/' + c.tag).object;
    if (ref.type === 'tag') ref = api('git/tags/' + ref.sha).object;
    assert.equal(ref.type, 'commit');
    assert.equal(ref.sha, c.commit);
    assert.equal(api('git/ref/heads/main').object.sha, c.commit);
  }

  function publish(c, dir) {
    verifyRelease(c, dir, publicKey);
    const releases = all(), updateBeta = publicationPolicy(c, releases);
    const beta = releases.find(r => r.tag_name === 'beta');
    if (beta) assert.ok(beta.prerelease && !beta.draft, 'Unexpected Beta channel state');
    const base = 'https://github.com/' + repo + '/releases/download/' + c.tag + '/';
    const m = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'));
    const body = ['## İndir', '', ...[...c.packages, c.zip].map(name => '- [' + name + '](' + base + name + ')'),
      '', m.notes, '', '## SHA-256', '~~~', readFileSync(join(dir, 'SHA256SUMS.txt'), 'utf8'), '~~~'];
    const notes = join(scratch, 'body.md');
    writeFileSync(notes, body.join('\n'));
    verifySource(c);
    gh('release', 'create', c.tag, '--draft', '--verify-tag', '--target', c.commit, '--title', title(c),
      '--notes-file', notes, ...(c.beta ? ['--prerelease'] : []), ...c.stages.release.map(f => join(dir, f)));
    const draft = all().find(r => r.tag_name === c.tag);
    assert.ok(draft?.draft && draft.prerelease === c.beta);
    checkAssets(draft.assets, dir, c.stages.release);
    verifySource(c);
    gh('release', 'edit', c.tag, '--draft=false', ...(c.beta ? [] : ['--latest']));
    const published = release(c.tag);
    assert.ok(!published.draft && published.prerelease === c.beta && published.id === draft.id);
    checkAssets(published.assets, dir, c.stages.release);
    if (!updateBeta) return published.id;
    if (!beta) gh('release', 'create', 'beta', '--prerelease', '--target', c.commit,
      '--title', 'Beta channel', '--notes', 'Signed update manifest for the Beta channel.');
    const pair = ['latest.json', 'latest.json.sig'];
    gh('release', 'upload', 'beta', ...pair.map(f => join(dir, f)), '--clobber');
    checkAssets(release('beta').assets, dir, pair);
    return published.id;
  }

  function android(c, dir, releaseId) {
    const sums = readFileSync(join(dir, 'SHA256SUMS-android.txt'), 'utf8');
    assert.equal(sums, inventory(c, dir, c.apk));
    const original = release(c.tag);
    assert.equal(String(original.id), releaseId);
    assert.ok(!original.draft && original.prerelease === c.beta);
    assert.ok(!original.assets.some(a => c.stages.apk.includes(a.name)));
    verifySource(c);
    gh('release', 'upload', c.tag, ...c.stages.apk.map(f => join(dir, f)));
    const uploaded = release(c.tag);
    assert.equal(uploaded.id, original.id);
    checkAssets(uploaded.assets, dir, c.stages.apk, false);
    const base = 'https://github.com/' + repo + '/releases/download/' + c.tag + '/';
    const notes = join(scratch, 'android-body.md');
    writeFileSync(notes, [uploaded.body, '', '## Android', '',
      ...c.apk.map(name => '- [' + name + '](' + base + name + ')'), '', 'Çoğu telefon için arm64.'].join('\n'));
    gh('release', 'edit', c.tag, '--notes-file', notes);
  }

  return { publish, android };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const c = context(), stage = process.argv[2];
  assert.ok(['release', 'apk'].includes(stage));
  assert.match(process.env.EXPECTED ?? '', /^[a-f0-9]{64}$/);
  digest(c, stage, 'payload', process.env.EXPECTED);
  const actions = publisher(gh);
  if (stage === 'release') {
    const id = actions.publish(c, 'payload');
    assert.ok(Number.isSafeInteger(id));
    appendFileSync(process.env.GITHUB_OUTPUT, 'release_id=' + id + '\n');
  } else actions.android(c, 'payload', process.env.RELEASE_ID);
}
