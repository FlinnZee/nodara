// Builds the Windows installer, signs it and writes latest.json, which installed copies read.
//
//   node scripts/release.mjs            builds everything into dist-release/
//   node scripts/release.mjs --publish  also creates the GitHub release for this version
//
// NODARA_SIGNING_KEY names the file with the private key. Its public half is in tauri.conf.json,
// and installed copies refuse anything signed with another key.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const REPO = 'FlinnZee/nodara';
const root = fileURLToPath(new URL('..', import.meta.url));
const client = join(root, 'apps', 'client');
const out = join(root, 'dist-release');
const read = (...path) => readFileSync(join(root, ...path), 'utf8');

function stop(message) {
  console.error(message);
  process.exit(1);
}

/** The part of CHANGELOG.md under the heading of one version, with its wrapped lines joined again. */
function notesFor(version) {
  const parts = read('CHANGELOG.md').split(/^## /m);
  const part = parts.find((text) => text.split(/\s/, 1)[0] === version);
  return part?.slice(part.indexOf('\n')).replace(/\n {2}(?=\S)/g, ' ').trim();
}

const { version } = JSON.parse(read('apps', 'client', 'package.json'));
const others = {
  'package.json': JSON.parse(read('package.json')).version,
  'Cargo.toml': /^version = "(.+)"$/m.exec(read('apps', 'client', 'src-tauri', 'Cargo.toml'))?.[1],
};
for (const [file, found] of Object.entries(others)) {
  if (found !== version) stop(`${file} says ${found}, apps/client/package.json says ${version}.`);
}
const notes = notesFor(version);
if (!notes) stop(`CHANGELOG.md has nothing about ${version}.`);

const publish = process.argv.includes('--publish');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
if (publish && git('status', '--porcelain')) stop('Commit your changes first, so the release can be built again from its tag.');

const key = process.env.NODARA_SIGNING_KEY;
if (!key || !existsSync(key)) stop('Set NODARA_SIGNING_KEY to the file with the private signing key.');

const build = spawnSync('pnpm', ['tauri', 'build', '--config', 'src-tauri/tauri.release.conf.json'], {
  cwd: client,
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY: readFileSync(key, 'utf8'), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: process.env.NODARA_SIGNING_PASSWORD ?? '' },
});
if (build.status !== 0) stop('The build failed.');

const installer = `Nodara_${version}_x64-setup.exe`;
const built = join(client, 'src-tauri', 'target', 'release', 'bundle', 'nsis', installer);
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
copyFileSync(built, join(out, installer));
const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature: readFileSync(`${built}.sig`, 'utf8'),
      url: `https://github.com/${REPO}/releases/download/v${version}/${installer}`,
    },
  },
};
writeFileSync(join(out, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(join(out, 'notes.md'), `${notes}\n`);
console.log(`Nodara ${version} is in dist-release.`);

if (publish) {
  const files = [join(out, installer), join(out, 'latest.json')];
  const args = ['release', 'create', `v${version}`, ...files, '--repo', REPO, '--title', `Nodara ${version}`];
  execFileSync('gh', [...args, '--notes-file', join(out, 'notes.md'), '--target', git('rev-parse', 'HEAD')], { stdio: 'inherit' });
}
