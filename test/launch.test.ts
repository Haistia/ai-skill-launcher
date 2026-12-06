import { describe, expect, it } from 'vitest';
import { buildPrompt, CLIPBOARD_NOTE, MAX_URI, planLaunch, VSCODE_OPEN } from '../src/main/launch';

describe('buildPrompt', () => {
  it('invokes slash skills as commands', () => {
    const skill = { name: 'changelog-entry', kind: 'slash' as const, file: '/s/changelog-entry/SKILL.md', relPath: null };
    expect(buildPrompt(skill, '  v1.2.0  ')).toBe('/changelog-entry v1.2.0');
    expect(buildPrompt(skill, '')).toBe('/changelog-entry ');
  });

  it('names the subagent the way the Claude Code docs do', () => {
    const skill = { name: 'code-reviewer', kind: 'subagent' as const, file: '/a/code-reviewer.md', relPath: null };
    expect(buildPrompt(skill, 'Review the last commit')).toBe('Use the code-reviewer subagent.\n\nTask: Review the last commit');
  });

  it('points read skills at the file, relative to the project only in the project window', () => {
    const skill = { name: 'csv-summary', kind: 'read' as const, file: '/work/lib/data/csv-summary/SKILL.md', relPath: 'lib/data/csv-summary/SKILL.md' };
    expect(buildPrompt(skill, 'sales.csv', 'project')).toBe(
      'Read the skill file `lib/data/csv-summary/SKILL.md` and follow its instructions.\n\nTask: sales.csv',
    );
    expect(buildPrompt(skill, 'sales.csv', 'current')).toBe(
      'Read the skill file `/work/lib/data/csv-summary/SKILL.md` and follow its instructions.\n\nTask: sales.csv',
    );
    expect(buildPrompt({ ...skill, relPath: null }, 'sales.csv', 'project')).toContain('`/work/lib/data/csv-summary/SKILL.md`');
  });
});

describe('planLaunch', () => {
  it('URL-encodes the prompt into the documented link', () => {
    expect(planLaunch('/changelog-entry v2 & "draft" é')).toEqual({
      uri: `${VSCODE_OPEN}?prompt=%2Fchangelog-entry%20v2%20%26%20%22draft%22%20%C3%A9`,
      clipboard: null,
    });
  });

  it('keeps a prompt in the link up to the length limit', () => {
    const room = MAX_URI - `${VSCODE_OPEN}?prompt=`.length;
    const fits = planLaunch('a'.repeat(room));
    expect(fits.clipboard).toBeNull();
    expect(fits.uri).toHaveLength(MAX_URI);
    expect(planLaunch('a'.repeat(room + 1)).clipboard).toBe('a'.repeat(room + 1));
  });

  it('moves a long prompt to the clipboard instead of cutting it', () => {
    const long = `/x ${'é'.repeat(400)}`;
    const plan = planLaunch(long);
    expect(plan.clipboard).toBe(long);
    expect(plan.uri).toBe(`${VSCODE_OPEN}?prompt=${encodeURIComponent(CLIPBOARD_NOTE)}`);
    expect(plan.uri.length).toBeLessThanOrEqual(MAX_URI);
  });
});
