// Turns a skill and a task into a Claude Code prompt and the VS Code link that carries it.
// The extension's link handler pre-fills the prompt box and never submits it; the user presses Enter.
import type { Skill } from './catalog';

/** `project`: bring the skill's project window to the front first. `current`: use the focused window. */
export type LaunchTarget = 'project' | 'current';

export const VSCODE_OPEN = 'vscode://anthropic.claude-code/open';
/** Upper bound for the link: a safety margin under the URL length limits Windows applies when it hands a link to a protocol handler. */
export const MAX_URI = 1800;
export const CLIPBOARD_NOTE = 'The prompt was too long for a link and is on the clipboard. Delete this line and paste it with Ctrl+V.';

export function buildPrompt(skill: Pick<Skill, 'name' | 'kind' | 'file' | 'relPath'>, task: string, target: LaunchTarget = 'current'): string {
  const t = task.trim();
  switch (skill.kind) {
    case 'slash':
      return t ? `/${skill.name} ${t}` : `/${skill.name} `;
    case 'subagent':
      return `Use the ${skill.name} subagent.\n\nTask: ${t}`;
    case 'read': {
      // A path relative to the project only resolves in the project's own window.
      const file = target === 'project' && skill.relPath ? skill.relPath : skill.file;
      return `Read the skill file \`${file}\` and follow its instructions.\n\nTask: ${t}`;
    }
  }
}

export interface LaunchPlan {
  uri: string;
  /** The full prompt, when it does not fit in the link. */
  clipboard: string | null;
}

export function planLaunch(prompt: string): LaunchPlan {
  const uri = `${VSCODE_OPEN}?prompt=${encodeURIComponent(prompt)}`;
  if (uri.length <= MAX_URI) return { uri, clipboard: null };
  return { uri: `${VSCODE_OPEN}?prompt=${encodeURIComponent(CLIPBOARD_NOTE)}`, clipboard: prompt };
}
