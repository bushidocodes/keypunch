import { readFileSync } from 'fs';
import { resolve } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import {
  downloadElectronBinary,
  shouldDownloadElectronBinary,
} from '../../scripts/install-electron';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

// pnpm 11 refuses dependency lifecycle scripts that are absent from
// allowBuilds, then rewrites this file with "set this to true or false"
// placeholders. Every entry has to be a real boolean.
function readAllowBuilds(yaml: string): Record<string, string> {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === 'allowBuilds:');
  expect(start).toBeGreaterThanOrEqual(0);
  const entries: Record<string, string> = {};
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) break;
    const match = line.match(/^(\s+)([^:#]+):\s*(.*?)\s*(?:#.*)?$/);
    if (!match) continue;
    const name = match[2].trim();
    const raw = match[3].trim().replace(/^['"]|['"]$/g, '');
    entries[name] = raw;
  }
  return entries;
}

describe('pnpm dependency build scripts', () => {
  const allowBuilds = readAllowBuilds(
    readFileSync(resolve(repoRoot, 'pnpm-workspace.yaml'), 'utf8')
  );

  it('records an explicit boolean for every allowed build', () => {
    expect(Object.keys(allowBuilds).length).toBeGreaterThan(0);
    for (const [name, value] of Object.entries(allowBuilds)) {
      expect(value, name).toMatch(/^(true|false)$/);
    }
  });

  it('lets Electron download its binary and skips Playwright browsers', () => {
    expect(allowBuilds.electron).toBe('true');
    expect(allowBuilds.esbuild).toBe('true');
    expect(allowBuilds['electron-winstaller']).toBe('true');
    expect(allowBuilds.playwright).toBe('false');
  });

  it('downloads the Electron binary on install unless CI skips it', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(repoRoot, 'package.json'), 'utf8')
    ) as { scripts?: { postinstall?: string } };
    expect(pkg.scripts?.postinstall).toBe('node scripts/install-electron.ts');

    expect(shouldDownloadElectronBinary({})).toBe(true);
    expect(
      shouldDownloadElectronBinary({ ELECTRON_SKIP_BINARY_DOWNLOAD: '1' })
    ).toBe(false);

    const calls: string[] = [];
    downloadElectronBinary({ ELECTRON_SKIP_BINARY_DOWNLOAD: '1' }, (script) => {
      calls.push(script);
    });
    expect(calls).toEqual([]);

    downloadElectronBinary({}, (script) => {
      calls.push(script);
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/[/\\]electron[/\\]install\.js$/);
  });
});
