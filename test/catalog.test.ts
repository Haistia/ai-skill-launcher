import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildCatalog, displayPath, firstBodyLine, parseFrontmatter, summarize } from '../src/main/catalog';
import { loadConfig, type ResolvedSource } from '../src/main/config';

const fixture = (rel: string) => fileURLToPath(new URL(`./fixtures/${rel}`, import.meta.url));

function write(file: string, text: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text, 'utf8');
}

const md = (name: string, description: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\nBody.\n`;

describe('frontmatter', () => {
  it('reads plain, quoted, folded and literal values and skips lists', () => {
    const fm = parseFrontmatter(
      [
        '---',
        'name: "release-notes"',
        'description: >',
        '  Drafts release notes.',
        '  Triggers: "release notes".',
        'argument-hint: <version>',
        'allowed-tools:',
        '  - Read',
        '  - Write',
        'notes: |',
        '  line one',
        '  line two',
        'model: sonnet',
        '---',
        '# body',
      ].join('\n'),
    );
    expect(fm).toEqual({
      name: 'release-notes',
      description: 'Drafts release notes. Triggers: "release notes".',
      'argument-hint': '<version>',
      'allowed-tools': '',
      notes: 'line one\nline two',
      model: 'sonnet',
    });
  });

  it('joins a plain value that continues on indented lines', () => {
    const fm = parseFrontmatter('---\ndescription: Checks the links\n  in a draft.\nname: link-check\n---\n');
    expect(fm).toEqual({ description: 'Checks the links in a draft.', name: 'link-check' });
  });

  it('handles CRLF line ends and a byte order mark, and returns nothing without frontmatter', () => {
    expect(parseFrontmatter('﻿---\r\nname: a\r\n---\r\n')).toEqual({ name: 'a' });
    expect(parseFrontmatter('# just a document')).toEqual({});
  });

  it('takes the first body line when there is no description', () => {
    expect(firstBodyLine('---\nname: a\n---\n\n# Format dates\n\nMore.')).toBe('Format dates');
    expect(firstBodyLine('\nPlain first line\n')).toBe('Plain first line');
  });

  it('summarizes to the first sentence without the trigger list', () => {
    expect(summarize('Drafts release notes. Triggers: "release notes".')).toBe('Drafts release notes.');
    expect(summarize('Builds content briefs Use when the user asks for a brief')).toBe('Builds content briefs');
    expect(summarize('x'.repeat(200))).toHaveLength(150);
  });
});

describe('catalog from test/fixtures', () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'launcher-home-'));
  const cfg = loadConfig(fixture('config.json'), home);
  const catalog = buildCatalog(cfg.sources, home);
  const byLabel = Object.fromEntries(catalog.sources.map((s) => [s.label, s]));
  const shape = (label: string) => byLabel[label]!.topics.map((t) => [t.label, t.skills.map((s) => s.name)]);

  it('reads every source without problems or notes', () => {
    expect(cfg.problems).toEqual([]);
    expect(catalog.notes).toEqual([]);
    expect(catalog.sources.map((s) => [s.id, s.label, s.kind])).toEqual([
      ['example-skills', 'Example skills', 'slash'],
      ['example-subagents', 'Example subagents', 'subagent'],
      ['example-library', 'Example library', 'read'],
    ]);
  });

  it('lists slash skills in one topic, with their argument hint and summary', () => {
    expect(shape('Example skills')).toEqual([['Skills', ['changelog-entry', 'commit-message']]]);
    const [changelog, commit] = byLabel['Example skills']!.topics[0]!.skills;
    expect(changelog).toMatchObject({ id: 'example-skills:changelog-entry/SKILL.md', argumentHint: '<version>', workspace: null, relPath: null });
    expect(commit!.summary).toBe('Drafts a commit message from the staged diff.');
  });

  it('groups subagents by subfolder and skips files without frontmatter', () => {
    expect(shape('Example subagents')).toEqual([
      ['Subagents', ['code-reviewer']],
      ['research', ['source-checker']],
    ]);
  });

  it('groups read skills by the folders above them and keeps absolute paths', () => {
    expect(shape('Example library')).toEqual([
      ['data', ['csv-summary']],
      ['writing', ['plain-english']],
    ]);
    expect(byLabel['Example library']!.topics[0]!.skills[0]!.file).toBe(fixture('library/data/csv-summary/SKILL.md'));
  });
});

describe('scanning rules', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'launcher-scan-'));
  const home = path.join(root, 'home');
  const project = path.join(root, 'code', 'app');

  // Slash source: Claude Code only loads <skills>/<name>/SKILL.md.
  write(path.join(home, '.claude', 'skills', 'format-dates', 'SKILL.md'), '# Format dates\n\nUse ISO 8601.\n');
  write(path.join(home, '.claude', 'skills', 'group', 'nested', 'SKILL.md'), md('nested', 'Too deep for Claude Code.'));
  // Subagent source: a valid file, one without a description, a duplicate name and a dot folder.
  write(path.join(project, '.claude', 'agents', 'tester.md'), md('tester', 'Runs the tests.'));
  write(path.join(project, '.claude', 'agents', 'draft.md'), '---\nname: draft\n---\n');
  write(path.join(project, '.claude', 'agents', 'qa', 'tester-copy.md'), md('tester', 'Another tester.'));
  write(path.join(project, '.claude', 'agents', '.hidden', 'ghost.md'), md('ghost', 'Hidden.'));
  // Read source: three levels down is the limit, node_modules is skipped, a skill folder is not searched.
  write(path.join(root, 'library', 'a', 'b', 'deep', 'SKILL.md'), md('deep', 'Three levels down.'));
  write(path.join(root, 'library', 'a', 'b', 'c', 'too-deep', 'SKILL.md'), md('too-deep', 'Four levels down.'));
  write(path.join(root, 'library', 'node_modules', 'pkg', 'SKILL.md'), md('pkg', 'Inside node_modules.'));
  write(path.join(root, 'library', 'outer', 'SKILL.md'), md('outer', 'Holds another skill folder.'));
  write(path.join(root, 'library', 'outer', 'inner', 'SKILL.md'), md('inner', 'Inside another skill.'));
  mkdirSync(path.join(root, 'empty'), { recursive: true });

  const sources: ResolvedSource[] = [
    { label: 'Personal', dir: path.join(home, '.claude', 'skills'), kind: 'slash', workspace: null },
    { label: 'App agents', dir: path.join(project, '.claude', 'agents'), kind: 'subagent', workspace: project },
    { label: 'Library', dir: path.join(root, 'library'), kind: 'read', workspace: root },
    { label: 'Library', dir: path.join(root, 'library'), kind: 'read', workspace: null },
    { label: 'Missing', dir: path.join(root, 'missing'), kind: 'slash', workspace: null },
    { label: 'Empty', dir: path.join(root, 'empty'), kind: 'subagent', workspace: null },
  ];
  const catalog = buildCatalog(sources, home);
  const source = (id: string) => catalog.sources.find((s) => s.id === id)!;
  const shape = (id: string) => source(id).topics.map((t) => [t.label, t.skills.map((s) => s.name)]);

  it('loads slash skills one level deep, falling back to the folder name and the first body line', () => {
    expect(shape('personal')).toEqual([['Skills', ['format-dates']]]);
    expect(source('personal').topics[0]!.skills[0]!.summary).toBe('Format dates');
  });

  it('applies the subagent rules Claude Code uses and reports what it would skip', () => {
    expect(shape('app-agents')).toEqual([
      ['Subagents', ['tester']],
      ['qa', ['tester']],
    ]);
    expect(catalog.notes).toContain('App agents: draft.md has a name but no description, so Claude Code skips it.');
    expect(catalog.notes).toContain('App agents: 2 entries are named "tester"; Claude Code loads only one of them.');
  });

  it('keeps paths relative to the workspace for the project window', () => {
    const tester = source('app-agents').topics[0]!.skills[0]!;
    expect(tester.workspace).toBe(project);
    expect(tester.relPath).toBe('.claude/agents/tester.md');
  });

  it('searches read sources three levels deep, skipping node_modules and the inside of skill folders', () => {
    expect(shape('library')).toEqual([
      ['Skills', ['outer']],
      ['a / b', ['deep']],
    ]);
    expect(source('library').topics[1]!.skills[0]!.relPath).toBe('library/a/b/deep/SKILL.md');
  });

  it('gives sources with the same label distinct ids', () => {
    expect(catalog.sources.map((s) => s.id)).toEqual(['personal', 'app-agents', 'library', 'library-2']);
    const skill = source('library-2').topics[0]!.skills[0]!;
    expect(skill.relPath).toBeNull();
    expect(path.isAbsolute(skill.file)).toBe(true);
  });

  it('reports missing and empty folders', () => {
    expect(catalog.notes).toContain(`Missing: folder not found (${displayPath(path.join(root, 'missing'), home)}).`);
    expect(catalog.notes).toContain(`Empty: no subagents found in ${displayPath(path.join(root, 'empty'), home)}.`);
  });

  it('shortens paths under the home folder', () => {
    expect(displayPath(path.join(home, '.claude', 'skills'), home)).toBe('~/.claude/skills');
    expect(displayPath(home, home)).toBe('~');
    expect(displayPath(path.join(root, 'library'), home)).toBe(path.join(root, 'library').replace(/\\/g, '/'));
  });
});
