// User configuration: which folders to scan and how their skills are handed to Claude Code.
// The file is plain JSON; config.example.json and the README describe it.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * How a prompt invokes a skill from a source:
 * - slash: `/<name> <task>`, for folders Claude Code loads skills from (`.claude/skills`)
 * - subagent: "Use the <name> subagent.", for agent folders (`.claude/agents`)
 * - read: "Read the skill file <path> ...", for SKILL.md folders Claude Code does not load by itself
 */
export const SOURCE_KINDS = ['slash', 'subagent', 'read'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** One entry of `sources`, as written in the config file. */
export interface SourceConfig {
  label: string;
  path: string;
  kind: SourceKind;
  /** Folder VS Code must have open for these skills to load. Omit to infer it; null means any window. */
  workspace?: string | null;
}

export interface LauncherConfig {
  sources: SourceConfig[];
}

/** Used when there is no config file, or when it cannot be read. */
export const DEFAULT_CONFIG: LauncherConfig = {
  sources: [
    { label: 'Personal skills', path: '~/.claude/skills', kind: 'slash' },
    { label: 'Personal subagents', path: '~/.claude/agents', kind: 'subagent' },
  ],
};

/** A source with absolute paths, ready to scan. */
export interface ResolvedSource {
  label: string;
  dir: string;
  kind: SourceKind;
  workspace: string | null;
}

export interface LoadedConfig {
  file: string;
  /** False when the file does not exist and the defaults are in use. */
  exists: boolean;
  sources: ResolvedSource[];
  /** Problems found in the file, worded for the user. */
  problems: string[];
}

export interface PathContext {
  home: string;
  /** Relative paths resolve against this folder: the one that holds the config file. */
  baseDir: string;
}

const KNOWN_FIELDS = new Set(['label', 'path', 'kind', 'workspace']);

/** Expands a leading `~` to the home folder and resolves relative paths against `baseDir`. */
export function expandPath(p: string, ctx: PathContext): string {
  const s = p.trim();
  if (s === '~') return path.resolve(ctx.home);
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.resolve(ctx.home, s.slice(2));
  return path.resolve(ctx.baseDir, s);
}

/**
 * Claude Code loads `<project>/.claude/skills` and `<project>/.claude/agents` only inside that
 * project, so those skills need the project's window. `~/.claude/...` loads in every window.
 */
export function inferWorkspace(dir: string, home: string, platform: NodeJS.Platform = process.platform): string | null {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const fold = (s: string) => (platform === 'win32' ? s.toLowerCase() : s);
  const resolved = p.resolve(dir);
  const leaf = fold(p.basename(resolved));
  const claudeDir = p.dirname(resolved);
  if ((leaf !== 'skills' && leaf !== 'agents') || fold(p.basename(claudeDir)) !== '.claude') return null;
  const root = p.dirname(claudeDir);
  return fold(root) === fold(p.resolve(home)) ? null : root;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Validates parsed JSON. Bad entries are skipped and reported; a file without a `sources` list falls back to the defaults. */
export function resolveConfig(raw: unknown, ctx: PathContext): { sources: ResolvedSource[]; problems: string[] } {
  const problems: string[] = [];
  if (!isRecord(raw) || !Array.isArray(raw.sources)) {
    problems.push('The config file has no "sources" list. Using the default sources.');
    return { sources: resolveConfig(DEFAULT_CONFIG, ctx).sources, problems };
  }
  const sources: ResolvedSource[] = [];
  raw.sources.forEach((entry: unknown, i: number) => {
    const at = `sources[${i}]`;
    if (!isRecord(entry)) {
      problems.push(`${at} is not an object. Skipped.`);
      return;
    }
    const { label, path: dir, kind, workspace } = entry;
    if (typeof label !== 'string' || !label.trim()) {
      problems.push(`${at} has no "label". Skipped.`);
      return;
    }
    const name = `${at} ("${label.trim()}")`;
    if (typeof dir !== 'string' || !dir.trim()) {
      problems.push(`${name} has no "path". Skipped.`);
      return;
    }
    if (typeof kind !== 'string' || !(SOURCE_KINDS as readonly string[]).includes(kind)) {
      problems.push(`${name} has kind ${JSON.stringify(kind ?? null)}; use one of ${SOURCE_KINDS.join(', ')}. Skipped.`);
      return;
    }
    if (workspace !== undefined && workspace !== null && (typeof workspace !== 'string' || !workspace.trim())) {
      problems.push(`${name} has an invalid "workspace"; use a folder path or null. Skipped.`);
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!KNOWN_FIELDS.has(key)) problems.push(`${name} has an unknown field "${key}", which is ignored.`);
    }
    const resolved = expandPath(dir, ctx);
    sources.push({
      label: label.trim(),
      dir: resolved,
      kind: kind as SourceKind,
      workspace:
        workspace === undefined ? inferWorkspace(resolved, ctx.home) : workspace === null ? null : expandPath(workspace, ctx),
    });
  });
  return { sources, problems };
}

/** Reads the config file. A missing file means the defaults; an unreadable one means the defaults plus a problem. */
export function loadConfig(file: string, home: string): LoadedConfig {
  const ctx: PathContext = { home, baseDir: path.dirname(file) };
  if (!existsSync(file)) return { file, exists: false, ...resolveConfig(DEFAULT_CONFIG, ctx) };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    return {
      file,
      exists: true,
      sources: resolveConfig(DEFAULT_CONFIG, ctx).sources,
      problems: [`Could not read ${file}: ${(e as Error).message}. Using the default sources.`],
    };
  }
  return { file, exists: true, ...resolveConfig(raw, ctx) };
}
