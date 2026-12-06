// Types for the preload bridge (window.launcher).
import type { CatalogView } from '../main/catalog';
import type { LaunchTarget } from '../main/launch';

export interface LaunchArgs {
  id: string;
  task: string;
  target: LaunchTarget;
}

export interface LauncherBridge {
  getCatalog(): Promise<CatalogView>;
  /** Creates the config file with the defaults when it is missing, then opens it in the default editor. */
  openConfig(): Promise<{ file: string; created: boolean; error: string | null }>;
  launchSkill(args: LaunchArgs): Promise<{ copied: boolean; openedFolder: boolean }>;
  copyPrompt(args: LaunchArgs): Promise<string>;
  reportReady(): void;
}

declare global {
  interface Window {
    launcher: LauncherBridge;
  }
}

export const launcher = (): LauncherBridge => window.launcher;

/** Electron prefixes errors thrown in an IPC handler; the user only needs the message itself. */
export function ipcMessage(e: unknown): string {
  return String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
