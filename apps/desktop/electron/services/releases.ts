import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

const repository = 'YasinthaLkshan/POS';
interface Release {
  tag_name: string;
  body: string | null;
  assets: { name: string; size: number; digest: string | null }[];
}

export function releaseInfo(release: Release, installed: string) {
  const version = /^v?(\d+\.\d+\.\d+)$/.exec(release.tag_name)?.[1];
  if (!version) throw new Error('The latest release needs a stable version tag such as v0.8.2.');
  const parts = installed.split('.').map(Number);
  const difference = version
    .split('.')
    .map((part, i) => Number(part) - parts[i]!)
    .find(Boolean);
  const names = [`AgriPOS.Setup.${version}.exe`, `AgriPOS Setup ${version}.exe`];
  const asset = release.assets.find((item) => names.includes(item.name));
  return { version, newer: (difference ?? 0) > 0, notes: release.body || '', asset };
}

async function latest(installed: string) {
  const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
    signal: AbortSignal.timeout(20000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('GitHub could not check for updates. Try again later.');
  return releaseInfo((await response.json()) as Release, installed);
}

export async function checkRelease(installed: string) {
  const release = await latest(installed);
  if (!release) return null;
  return {
    version: release.version,
    newer: release.newer,
    notes: release.notes,
    downloadable: !!release.asset?.digest?.match(/^sha256:[a-f0-9]{64}$/),
  };
}

export async function downloadRelease(installed: string, expected: string, downloads: string) {
  const release = await latest(installed);
  const asset = release?.asset;
  if (
    !release?.newer ||
    release.version !== expected ||
    !asset?.digest?.match(/^sha256:[a-f0-9]{64}$/)
  )
    throw new Error('The release has changed or its installer is unavailable. Check again.');
  const response = await fetch(
    `https://github.com/${repository}/releases/latest/download/${encodeURIComponent(asset.name)}`,
    {
      signal: AbortSignal.timeout(30 * 60000),
    },
  );
  if (!response.ok || !response.body) throw new Error('The installer could not be downloaded.');
  await mkdir(downloads, { recursive: true });
  const folder = await mkdtemp(join(downloads, 'AgriPOS-'));
  const temporary = join(folder, 'installer.part');
  try {
    const hash = createHash('sha256');
    let size = 0;
    const reader = response.body.getReader();
    const file = await open(temporary, 'wx');
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > asset.size) throw new Error('Unexpected installer size.');
        hash.update(chunk.value);
        await file.writeFile(chunk.value);
      }
    } finally {
      await file.close();
      await reader.cancel().catch(() => undefined);
    }
    if (size !== asset.size || 'sha256:' + hash.digest('hex') !== asset.digest)
      throw new Error('The download did not match the published installer. Please retry.');
    const path = join(folder, asset.name);
    await rename(temporary, path);
    return path;
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}
