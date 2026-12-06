import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cmdArgs, findCodeCli, openFolder } from '../src/main/vscode';

describe('findCodeCli', () => {
  const local = mkdtempSync(path.join(os.tmpdir(), 'launcher-localappdata-'));
  const cli = path.join(local, 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd');
  mkdirSync(path.dirname(cli), { recursive: true });
  writeFileSync(cli, '@echo off\r\n');

  it('finds the per-user install, on Windows only', () => {
    expect(findCodeCli({ LOCALAPPDATA: local }, 'win32')).toBe(cli);
    expect(findCodeCli({ LOCALAPPDATA: local }, 'linux')).toBeNull();
    expect(findCodeCli({}, 'win32')).toBeNull();
  });
});

describe('openFolder', () => {
  it('builds one cmd.exe line with an outer pair of quotes', () => {
    expect(cmdArgs('C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd', 'D:\\code\\my app')).toEqual([
      '/d',
      '/s',
      '/c',
      '""C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd" "D:\\code\\my app""',
    ]);
  });

  it('refuses paths that cmd.exe would read differently', async () => {
    await expect(openFolder(null, 'C:\\code')).resolves.toBe(false);
    await expect(openFolder('C:\\bin\\code.cmd', 'C:\\code\\"quoted"')).resolves.toBe(false);
    await expect(openFolder('C:\\bin\\code.cmd', 'C:\\code\\%PATH%')).resolves.toBe(false);
  });

  // The real launcher sits under "Microsoft VS Code", so its path always contains spaces.
  it.runIf(process.platform === 'win32')('hands a folder with spaces to a launcher whose path has spaces', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'launcher-cmd-'));
    const bin = path.join(root, 'Fake VS Code', 'bin');
    mkdirSync(bin, { recursive: true });
    const received = path.join(root, 'received.txt');
    const cli = path.join(bin, 'code.cmd');
    writeFileSync(cli, `@echo off\r\n>"${received}" echo %~1\r\n`);
    const folder = path.join(root, 'my project');
    mkdirSync(folder);
    await expect(openFolder(cli, folder)).resolves.toBe(true);
    expect(readFileSync(received, 'utf8').trim()).toBe(folder);
  });
});
