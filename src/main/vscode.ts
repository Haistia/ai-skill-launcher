// Brings the VS Code window that has a folder open to the front by running VS Code's `code` launcher.
// Kept free of Electron imports so the tests can run it.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

/** `code.cmd` in the default per-user and system-wide VS Code install folders. Windows only. */
export function findCodeCli(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | null {
  if (platform !== 'win32') return null;
  const candidates = [
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd'),
    env.ProgramFiles && path.join(env.ProgramFiles, 'Microsoft VS Code', 'bin', 'code.cmd'),
  ];
  return candidates.find((p): p is string => typeof p === 'string' && p !== '' && existsSync(p)) ?? null;
}

/**
 * cmd.exe arguments that run `"<cli>" "<folder>"`. A .cmd file needs a shell. Without `/s` and the
 * outer pair of quotes, cmd strips the first and last quote of the line, which breaks any launcher
 * path with spaces in it, such as the default `...\Microsoft VS Code\bin\code.cmd`.
 */
export function cmdArgs(cli: string, folder: string): string[] {
  return ['/d', '/s', '/c', `""${cli}" "${folder}""`];
}

/**
 * Runs `code <folder>`, which focuses the window that already has the folder open or opens a new one.
 * Resolves false when there is no launcher, when a path would need escaping for cmd.exe, or on failure.
 */
export function openFolder(cli: string | null, folder: string): Promise<boolean> {
  // A quote would end the quoted path early and `%` would expand variables, so such paths are not passed to cmd.exe.
  if (!cli || /["%]/.test(cli) || /["%]/.test(folder)) return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile('cmd.exe', cmdArgs(cli, folder), { windowsVerbatimArguments: true, timeout: 20_000 }, (err) => resolve(!err));
  });
}
