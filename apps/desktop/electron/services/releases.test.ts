import { afterEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkRelease, downloadRelease } from './releases';

afterEach(() => vi.unstubAllGlobals());
it('downloads a newer stable installer and removes a damaged download', async () => {
  const bytes = 'fixture installer';
  const asset = {
    name: 'AgriPOS.Setup.0.10.0.exe',
    size: bytes.length,
    digest: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
  };
  const metadata = () =>
    Response.json({ tag_name: 'v0.10.0', body: 'Release notes', assets: [asset] });
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const folder = await mkdtemp(join(tmpdir(), 'agripos-update-test-'));
  try {
    fetch.mockResolvedValueOnce(metadata());
    expect(await checkRelease('0.9.9')).toMatchObject({ newer: true, downloadable: true });
    fetch.mockResolvedValueOnce(metadata());
    expect(await checkRelease('1.0.0')).toMatchObject({ newer: false });
    fetch.mockResolvedValueOnce(metadata()).mockResolvedValueOnce(new Response(bytes));
    expect(await readFile(await downloadRelease('0.9.9', '0.10.0', folder), 'utf8')).toBe(bytes);
    fetch
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(new Response(bytes.toUpperCase()));
    await expect(downloadRelease('0.9.9', '0.10.0', folder)).rejects.toThrow('match');
    expect(await readdir(folder)).toHaveLength(1);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
