// Electron main process: the window, the catalog IPC and the hand-off to Claude Code in VS Code.
import { app, BrowserWindow, clipboard, ipcMain, shell } from 'electron';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCatalog, type CatalogView, type Skill } from './catalog';
import { DEFAULT_CONFIG, loadConfig } from './config';
import { buildPrompt, planLaunch, type LaunchTarget } from './launch';
import { findCodeCli, openFolder } from './vscode';

const selfTestDir = process.argv.find((a) => a.startsWith('--self-test='))?.slice('--self-test='.length);
// A self-test keeps its Chromium profile next to its report, away from the user's own profile.
if (selfTestDir) app.setPath('userData', path.join(path.resolve(selfTestDir), 'user-data'));

const SKILL_GONE = 'That skill is no longer in the catalog. Press Rescan and pick it again.';
/** The link opens in whichever VS Code window has focus, so give `code <folder>` time to focus the project window. */
const FOCUS_WAIT_MS = 1500;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function configFile(): string {
  const override = process.env.SKILL_LAUNCHER_CONFIG;
  return override ? path.resolve(override) : path.join(app.getPath('userData'), 'config.json');
}

function scan(): CatalogView {
  const home = os.homedir();
  const cfg = loadConfig(configFile(), home);
  const catalog = buildCatalog(cfg.sources, home);
  return { sources: catalog.sources, notes: [...cfg.problems, ...catalog.notes], configFile: cfg.file, configExists: cfg.exists };
}

function findSkill(id: string): Skill | undefined {
  for (const s of scan().sources) for (const t of s.topics) for (const k of t.skills) if (k.id === id) return k;
  return undefined;
}

function launchArgs(raw: unknown): { id: string; task: string; target: LaunchTarget } {
  const a = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    id: typeof a.id === 'string' ? a.id : '',
    task: typeof a.task === 'string' ? a.task : '',
    target: a.target === 'project' ? 'project' : 'current',
  };
}

// ---------------------------------------------------------------- IPC

ipcMain.handle('catalog:get', (): CatalogView => scan());

ipcMain.handle('config:open', async () => {
  const file = configFile();
  let created = false;
  if (!existsSync(file)) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`, 'utf8');
    created = true;
  }
  const error = await shell.openPath(file);
  if (error) shell.showItemInFolder(file);
  return { file, created, error: error || null };
});

ipcMain.handle('skill:copy', (_e, raw: unknown) => {
  const args = launchArgs(raw);
  const skill = findSkill(args.id);
  if (!skill) throw new Error(SKILL_GONE);
  const prompt = buildPrompt(skill, args.task, args.target);
  clipboard.writeText(prompt);
  return prompt;
});

ipcMain.handle('skill:launch', async (_e, raw: unknown) => {
  const args = launchArgs(raw);
  const skill = findSkill(args.id);
  if (!skill) throw new Error(SKILL_GONE);
  let openedFolder = false;
  if (args.target === 'project' && skill.workspace) {
    openedFolder = await openFolder(findCodeCli(), skill.workspace);
    if (openedFolder) await sleep(FOCUS_WAIT_MS);
  }
  // Without the project window, a project-relative path would point nowhere.
  const plan = planLaunch(buildPrompt(skill, args.task, openedFolder ? 'project' : 'current'));
  if (plan.clipboard) clipboard.writeText(plan.clipboard);
  await shell.openExternal(plan.uri);
  return { copied: plan.clipboard !== null, openedFolder };
});

let resolveUiReady: (() => void) | null = null;
const uiReady = new Promise<void>((r) => (resolveUiReady = r));
ipcMain.on('ui:ready', () => resolveUiReady?.());

// ---------------------------------------------------------------- window

let win: BrowserWindow | null = null;

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 820,
    minHeight: 560,
    title: 'AI Skill Launcher',
    backgroundColor: '#101317',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  // A self-test must not take the focus away from whatever the user is doing.
  w.once('ready-to-show', () => (selfTestDir ? w.showInactive() : w.show()));
  void w.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  return w;
}

// ---------------------------------------------------------------- self-test

/** Loads the page, opens a topic and a skill the way a person would, and writes selftest.json plus two screenshots. */
async function runSelfTest(outDir: string): Promise<boolean> {
  mkdirSync(outDir, { recursive: true });
  const ready = await Promise.race([uiReady.then(() => true), sleep(30_000).then(() => false)]);
  await sleep(800);
  const page = win?.webContents;
  const shot = async (name: string) => {
    if (page) writeFileSync(path.join(outDir, name), (await page.capturePage()).toPNG());
  };
  await shot('screenshot.png');

  let drawerOpened = false;
  let promptPreview = '';
  if (page) {
    // A source with a single topic lists its skills directly; otherwise open the first topic tile.
    await page.executeJavaScript("document.querySelector('[data-topic]')?.click()");
    await sleep(400);
    await page.executeJavaScript("document.querySelector('[data-skill]')?.click()");
    await sleep(600);
    await shot('screenshot-skill.png');
    drawerOpened = Boolean(await page.executeJavaScript("Boolean(document.querySelector('.ws-drawer'))"));
    promptPreview = String(await page.executeJavaScript("document.querySelector('.ws-preview pre')?.textContent ?? ''"));
  }

  const view = scan();
  const counts = {
    sources: view.sources.length,
    topics: view.sources.reduce((n, s) => n + s.topics.length, 0),
    skills: view.sources.reduce((n, s) => n + s.topics.reduce((m, t) => m + t.skills.length, 0), 0),
  };
  const report = {
    at: new Date().toISOString(),
    appVersion: app.getVersion(),
    electron: process.versions.electron,
    packaged: app.isPackaged,
    uiReady: ready,
    configFile: view.configFile,
    configExists: view.configExists,
    counts,
    notes: view.notes,
    drawerOpened,
    promptPreview,
  };
  writeFileSync(path.join(outDir, 'selftest.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return ready && counts.skills > 0 && drawerOpened && promptPreview.length > 0;
}

// ---------------------------------------------------------------- lifecycle

if (!selfTestDir && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  void app.whenReady().then(async () => {
    win = createWindow();
    if (!selfTestDir) return;
    let ok = false;
    try {
      ok = await runSelfTest(path.resolve(selfTestDir));
    } catch (e) {
      console.error(`self-test failed: ${(e as Error).stack ?? String(e)}`);
    }
    app.exit(ok ? 0 : 1);
  });

  app.on('window-all-closed', () => app.quit());
}
