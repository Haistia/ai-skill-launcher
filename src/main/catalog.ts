// Builds the skill catalog from disk: source > topic > skill.
// Nothing is listed by hand; a new SKILL.md or subagent file shows up on the next scan.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { ResolvedSource, SourceKind } from './config';

export interface Skill {
  /** Stable within one config: source id plus the file path inside the source folder. */
  id: string;
  name: string;
  summary: string;
  description: string;
  argumentHint: string | null;
  kind: SourceKind;
  /** Absolute path of the SKILL.md or subagent file. */
  file: string;
  /** `file` relative to `workspace`, with forward slashes. Null without a workspace. */
  relPath: string | null;
  /** Folder VS Code must have open for this skill to load. Null: any window. */
  workspace: string | null;
}

export interface Topic {
  id: string;
  label: string;
  skills: Skill[];
}

export interface CatalogSource {
  id: string;
  label: string;
  /** The scanned folder, shortened with `~`, shown under the label. */
  hint: string;
  kind: SourceKind;
  topics: Topic[];
}

export interface Catalog {
  sources: CatalogSource[];
  /** Skipped folders and files Claude Code would not load, worded for the user. */
  notes: string[];
}

/** What the main process sends to the page. */
export interface CatalogView extends Catalog {
  configFile: string;
  configExists: boolean;
}

// ------------------------------------------------------------------ frontmatter

export interface Frontmatter {
  [key: string]: string;
}

/** Reads the YAML frontmatter fields skill files use: plain, quoted and block (`>`, `>-`, `|`) scalars. */
export function parseFrontmatter(text: string): Frontmatter {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return {};
  const out: Frontmatter = {};
  let i = 1;
  while (i < lines.length && lines[i]?.trim() !== '---') {
    const line = lines[i] ?? '';
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    i += 1;
    if (!m) continue;
    const key = m[1]!;
    let value = m[2]!.trim();
    if (/^[>|][+-]?$/.test(value)) {
      const folded = value.startsWith('>');
      const block: string[] = [];
      while (i < lines.length && lines[i]?.trim() !== '---' && (/^\s+\S/.test(lines[i] ?? '') || lines[i]?.trim() === '')) {
        block.push((lines[i] ?? '').trim());
        i += 1;
      }
      value = folded ? block.join(' ').replace(/\s+/g, ' ').trim() : block.join('\n').trim();
    } else if (/^\[.*\]$/.test(value) || value === '') {
      // Lists (allowed-tools) and nested keys are not needed by the catalog.
      while (i < lines.length && /^\s+\S/.test(lines[i] ?? '')) i += 1;
    } else {
      // A plain scalar may continue on more indented lines.
      while (i < lines.length && /^\s+\S/.test(lines[i] ?? '') && !/^\s+-\s/.test(lines[i] ?? '')) {
        value += ` ${(lines[i] ?? '').trim()}`;
        i += 1;
      }
    }
    out[key] = value.replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

/** First non-empty line after the frontmatter. Claude Code uses it when a skill has no description. */
export function firstBodyLine(text: string): string {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  let i = 0;
  if (lines[0]?.trim() === '---') {
    i = 1;
    while (i < lines.length && lines[i]?.trim() !== '---') i += 1;
    i += 1;
  }
  for (; i < lines.length; i += 1) {
    const line = (lines[i] ?? '').trim();
    if (line) return line.replace(/^#+\s*/, '');
  }
  return '';
}

/** First sentence of a description, without a trailing trigger list. */
export function summarize(description: string, max = 150): string {
  const cut = description.split(/\s(?:Triggers?|Use when)\b/i)[0] ?? description;
  const sentence = /^(.+?[.!?])(\s|$)/.exec(cut.trim())?.[1] ?? cut.trim();
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence;
}

// ------------------------------------------------------------------ scanning

/** How many folder levels below a `read` or `subagent` source are searched. */
export const MAX_DEPTH = 3;

const DEFAULT_TOPIC: Record<SourceKind, string> = { slash: 'Skills', subagent: 'Subagents', read: 'Skills' };
const NOUN: Record<SourceKind, string> = { slash: 'skills', subagent: 'subagents', read: 'skills' };

function stat(p: string) {
  try {
    return statSync(p);
  } catch {
    return null;
  }
}

/** Folder entries, without dot entries and node_modules. */
function entries(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((n) => !n.startsWith('.') && n !== 'node_modules')
      .sort();
  } catch {
    return [];
  }
}

interface Found {
  file: string;
  /** Folders between the source folder and the skill; empty for the source's own level. */
  topic: string[];
}

/** Every `<dir>/.../<skill>/SKILL.md`. A folder that holds SKILL.md is one skill and is not searched further. */
function findSkillFiles(dir: string, maxDepth: number): Found[] {
  const out: Found[] = [];
  const walk = (current: string, topic: string[], depth: number) => {
    for (const name of entries(current)) {
      const folder = path.join(current, name);
      if (!stat(folder)?.isDirectory()) continue;
      const file = path.join(folder, 'SKILL.md');
      if (stat(file)?.isFile()) out.push({ file, topic });
      else if (depth < maxDepth) walk(folder, [...topic, name], depth + 1);
    }
  };
  walk(dir, [], 1);
  return out;
}

/** Every `*.md` in `dir` and up to `maxDepth` levels of subfolders. Claude Code scans agent folders recursively. */
function findAgentFiles(dir: string, maxDepth: number): Found[] {
  const out: Found[] = [];
  const walk = (current: string, topic: string[], depth: number) => {
    for (const name of entries(current)) {
      const p = path.join(current, name);
      const s = stat(p);
      if (s?.isDirectory()) {
        if (depth < maxDepth) walk(p, [...topic, name], depth + 1);
      } else if (s?.isFile() && name.toLowerCase().endsWith('.md')) {
        out.push({ file: p, topic });
      }
    }
  };
  walk(dir, [], 0);
  return out;
}

function readText(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function inside(child: string, parent: string): string | null {
  const rel = path.relative(parent, child);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.replace(/\\/g, '/') : null;
}

/** The folder with the home folder shortened to `~`, using forward slashes. */
export function displayPath(p: string, home: string): string {
  if (path.relative(home, p) === '') return '~';
  const rel = inside(p, home);
  return rel ? `~/${rel}` : p.replace(/\\/g, '/');
}

function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'x'
  );
}

function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

function scanSource(src: ResolvedSource, id: string, notes: string[]): Topic[] {
  const found =
    src.kind === 'subagent'
      ? findAgentFiles(src.dir, MAX_DEPTH)
      : // Claude Code loads `<skills>/<name>/SKILL.md` only, so slash sources are not searched deeper.
        findSkillFiles(src.dir, src.kind === 'slash' ? 1 : MAX_DEPTH);

  const byTopic = new Map<string, Skill[]>();
  const nameCount = new Map<string, number>();
  for (const f of found) {
    const text = readText(f.file);
    if (text === null) continue;
    const fm = parseFrontmatter(text);
    const inSource = inside(f.file, src.dir) ?? path.basename(f.file);
    let name: string;
    let description: string;
    if (src.kind === 'subagent') {
      // Claude Code treats an agent file without `name` as documentation and skips one without `description`.
      if (!fm.name) continue;
      if (!fm.description) {
        notes.push(`${src.label}: ${inSource} has a name but no description, so Claude Code skips it.`);
        continue;
      }
      name = fm.name;
      description = fm.description;
    } else {
      name = fm.name || path.basename(path.dirname(f.file));
      description = fm.description || firstBodyLine(text);
    }
    nameCount.set(name, (nameCount.get(name) ?? 0) + 1);
    const skill: Skill = {
      id: `${id}:${inSource}`,
      name,
      summary: summarize(description) || 'No description.',
      description,
      argumentHint: fm['argument-hint'] || null,
      kind: src.kind,
      file: f.file,
      relPath: src.workspace ? inside(f.file, src.workspace) : null,
      workspace: src.workspace,
    };
    const key = f.topic.join(' / ');
    byTopic.set(key, [...(byTopic.get(key) ?? []), skill]);
  }

  if (src.kind !== 'read') {
    for (const [name, n] of nameCount) {
      if (n > 1) notes.push(`${src.label}: ${n} entries are named "${name}"; Claude Code loads only one of them.`);
    }
  }

  // The source's own level first, then subfolder topics by name.
  const keys = [...byTopic.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'en')));
  const topicIds = new Set<string>();
  return keys.map((key) => {
    const label = key || DEFAULT_TOPIC[src.kind];
    return {
      id: uniqueId(slug(label), topicIds),
      label,
      skills: (byTopic.get(key) ?? []).sort((a, b) => a.name.localeCompare(b.name, 'en')),
    };
  });
}

export function buildCatalog(sources: ResolvedSource[], home: string): Catalog {
  const notes: string[] = [];
  const ids = new Set<string>();
  const out: CatalogSource[] = [];
  for (const src of sources) {
    const hint = displayPath(src.dir, home);
    if (!stat(src.dir)?.isDirectory()) {
      notes.push(`${src.label}: folder not found (${hint}).`);
      continue;
    }
    const id = uniqueId(slug(src.label), ids);
    const topics = scanSource(src, id, notes);
    if (!topics.length) {
      notes.push(`${src.label}: no ${NOUN[src.kind]} found in ${hint}.`);
      continue;
    }
    out.push({ id, label: src.label, hint, kind: src.kind, topics });
  }
  return { sources: out, notes };
}
