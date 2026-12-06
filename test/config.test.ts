import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, expandPath, inferWorkspace, loadConfig, resolveConfig } from '../src/main/config';

const home = mkdtempSync(path.join(os.tmpdir(), 'launcher-home-'));
const baseDir = path.join(home, 'settings');
const ctx = { home, baseDir };

describe('expandPath', () => {
  it('expands ~ and resolves relative paths against the config folder', () => {
    expect(expandPath('~', ctx)).toBe(path.resolve(home));
    expect(expandPath('~/.claude/skills', ctx)).toBe(path.join(home, '.claude', 'skills'));
    expect(expandPath('skills', ctx)).toBe(path.join(baseDir, 'skills'));
    const absolute = path.join(home, 'elsewhere', 'skills');
    expect(expandPath(absolute, ctx)).toBe(absolute);
  });
});

describe('inferWorkspace', () => {
  it('uses the project folder for <project>/.claude/skills and <project>/.claude/agents', () => {
    expect(inferWorkspace('/srv/app/.claude/skills', '/home/me', 'linux')).toBe('/srv/app');
    expect(inferWorkspace('/srv/app/.claude/agents', '/home/me', 'linux')).toBe('/srv/app');
  });

  it('leaves personal folders and other layouts without a workspace', () => {
    expect(inferWorkspace('/home/me/.claude/skills', '/home/me', 'linux')).toBeNull();
    expect(inferWorkspace('/srv/library/skills', '/home/me', 'linux')).toBeNull();
    expect(inferWorkspace('/srv/app/.claude/commands', '/home/me', 'linux')).toBeNull();
  });

  it('compares Windows paths without regard to case', () => {
    expect(inferWorkspace('C:\\Users\\Me\\.Claude\\Skills', 'c:\\users\\me', 'win32')).toBeNull();
    expect(inferWorkspace('D:\\code\\app\\.claude\\skills\\', 'C:\\Users\\Me', 'win32')).toBe('D:\\code\\app');
  });
});

describe('resolveConfig', () => {
  it('resolves paths, infers the workspace or takes the one given', () => {
    const { sources, problems } = resolveConfig(
      {
        sources: [
          { label: 'Personal', path: '~/.claude/skills', kind: 'slash' },
          { label: 'App', path: '~/code/app/.claude/skills', kind: 'slash' },
          { label: 'Library', path: 'library', kind: 'read', workspace: '~/code/library' },
          { label: 'Anywhere', path: '~/code/app/.claude/agents', kind: 'subagent', workspace: null },
        ],
      },
      ctx,
    );
    expect(problems).toEqual([]);
    expect(sources).toEqual([
      { label: 'Personal', dir: path.join(home, '.claude', 'skills'), kind: 'slash', workspace: null },
      { label: 'App', dir: path.join(home, 'code', 'app', '.claude', 'skills'), kind: 'slash', workspace: path.join(home, 'code', 'app') },
      { label: 'Library', dir: path.join(baseDir, 'library'), kind: 'read', workspace: path.join(home, 'code', 'library') },
      { label: 'Anywhere', dir: path.join(home, 'code', 'app', '.claude', 'agents'), kind: 'subagent', workspace: null },
    ]);
  });

  it('skips invalid entries and says why', () => {
    const { sources, problems } = resolveConfig(
      {
        sources: [
          'not an object',
          { path: 'x', kind: 'slash' },
          { label: 'No path', kind: 'slash' },
          { label: 'Bad kind', path: 'x', kind: 'command' },
          { label: 'Bad workspace', path: 'x', kind: 'read', workspace: 42 },
          { label: 'Typo', path: 'x', kind: 'read', worksapce: 'y' },
        ],
      },
      ctx,
    );
    expect(sources.map((s) => s.label)).toEqual(['Typo']);
    expect(problems).toEqual([
      'sources[0] is not an object. Skipped.',
      'sources[1] has no "label". Skipped.',
      'sources[2] ("No path") has no "path". Skipped.',
      'sources[3] ("Bad kind") has kind "command"; use one of slash, subagent, read. Skipped.',
      'sources[4] ("Bad workspace") has an invalid "workspace"; use a folder path or null. Skipped.',
      'sources[5] ("Typo") has an unknown field "worksapce", which is ignored.',
    ]);
  });

  it('falls back to the defaults when there is no sources list', () => {
    const r = resolveConfig({ source: [] }, ctx);
    expect(r.sources.map((s) => s.label)).toEqual(DEFAULT_CONFIG.sources.map((s) => s.label));
    expect(r.problems).toEqual(['The config file has no "sources" list. Using the default sources.']);
  });

  it('accepts an empty sources list', () => {
    expect(resolveConfig({ sources: [] }, ctx)).toEqual({ sources: [], problems: [] });
  });
});

describe('loadConfig', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'launcher-config-'));

  it('uses the defaults when the file does not exist', () => {
    const r = loadConfig(path.join(dir, 'missing.json'), home);
    expect(r.exists).toBe(false);
    expect(r.problems).toEqual([]);
    expect(r.sources.map((s) => [s.dir, s.kind, s.workspace])).toEqual([
      [path.join(home, '.claude', 'skills'), 'slash', null],
      [path.join(home, '.claude', 'agents'), 'subagent', null],
    ]);
  });

  it('reads a file saved with a byte order mark and resolves paths next to it', () => {
    const file = path.join(dir, 'bom.json');
    writeFileSync(file, `\uFEFF${JSON.stringify({ sources: [{ label: 'Lib', path: 'lib', kind: 'read' }] })}`, 'utf8');
    const r = loadConfig(file, home);
    expect(r.exists).toBe(true);
    expect(r.sources).toEqual([{ label: 'Lib', dir: path.join(dir, 'lib'), kind: 'read', workspace: null }]);
  });

  it('reports invalid JSON and keeps the defaults', () => {
    const file = path.join(dir, 'broken.json');
    writeFileSync(file, '{ "sources": [ ', 'utf8');
    const r = loadConfig(file, home);
    expect(r.exists).toBe(true);
    expect(r.sources).toHaveLength(DEFAULT_CONFIG.sources.length);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toMatch(/^Could not read .*broken\.json: .+ Using the default sources\.$/);
  });
});
