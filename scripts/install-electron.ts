import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

// Electron 42 dropped the postinstall that used to download the binary, so
// allowBuilds cannot turn that script back on. Any non-empty
// ELECTRON_SKIP_BINARY_DOWNLOAD still skips, matching Electron 41 and CI.
export function shouldDownloadElectronBinary(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return !env.ELECTRON_SKIP_BINARY_DOWNLOAD;
}

function runElectronInstall(
  installScript: string,
  env: NodeJS.ProcessEnv
): void {
  execFileSync(process.execPath, [installScript], {
    stdio: 'inherit',
    env,
  });
}

export function downloadElectronBinary(
  env: NodeJS.ProcessEnv = process.env,
  runInstall: (
    installScript: string,
    env: NodeJS.ProcessEnv
  ) => void = runElectronInstall
): void {
  if (!shouldDownloadElectronBinary(env)) return;
  const require = createRequire(join(repoRoot, 'package.json'));
  runInstall(require.resolve('electron/install.js'), env);
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  downloadElectronBinary();
}
