import { useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogSource, CatalogView, Skill, Topic } from '../main/catalog';
import { buildPrompt, type LaunchTarget } from '../main/launch';
import { ipcMessage, launcher } from './bridge';

const KIND_LABEL: Record<Skill['kind'], string> = { slash: 'command', subagent: 'subagent', read: 'skill file' };
const TONES = ['tone-blue', 'tone-green', 'tone-amber', 'tone-rose', 'tone-violet', 'tone-slate'];
const RECENT_KEY = 'ai-skill-launcher.recent';

const toneAt = (i: number) => TONES[Math.max(0, i) % TONES.length]!;

function loadRecent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveRecent(ids: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(ids.slice(0, 8)));
  } catch {
    // Blocked storage: the recent list is a convenience only.
  }
}

interface Located {
  skill: Skill;
  source: CatalogSource;
  topic: Topic;
}

function countSkills(s: CatalogSource): number {
  return s.topics.reduce((n, t) => n + t.skills.length, 0);
}

export function Workshop({ onReady }: { onReady: () => void }) {
  const [view, setView] = useState<CatalogView | null>(null);
  const [error, setError] = useState('');
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [topicId, setTopicId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Located | null>(null);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [configMsg, setConfigMsg] = useState('');
  const reported = useRef(false);

  const reload = () =>
    launcher()
      .getCatalog()
      .then((v) => {
        setView(v);
        setError('');
        setSourceId((cur) => (cur && v.sources.some((s) => s.id === cur) ? cur : (v.sources[0]?.id ?? null)));
        if (!reported.current) {
          reported.current = true;
          onReady();
        }
      })
      .catch((e: unknown) => setError(ipcMessage(e)));

  useEffect(() => {
    void reload();
  }, []);

  const index = useMemo(() => {
    const m = new Map<string, Located>();
    for (const source of view?.sources ?? []) {
      for (const topic of source.topics) for (const skill of topic.skills) m.set(skill.id, { skill, source, topic });
    }
    return m;
  }, [view]);

  // After a rescan, close the panel of a skill that is gone and refresh one that changed.
  useEffect(() => {
    setSelected((cur) => (cur ? (index.get(cur.skill.id) ?? null) : null));
  }, [index]);

  const results = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return null;
    return [...index.values()].filter(({ skill, topic, source }) =>
      [skill.name, skill.description, topic.label, source.label].some((t) => t.toLocaleLowerCase().includes(q)),
    );
  }, [query, index]);

  if (error) return <div className="ws-empty">Could not read the catalog: {error}</div>;
  if (!view) return <div className="ws-empty">Scanning skill folders…</div>;

  const sources = view.sources;
  const sourceIndex = sources.findIndex((s) => s.id === sourceId);
  const source = sources[sourceIndex] ?? null;
  const tone = toneAt(sourceIndex);
  // A source with one topic needs no topic page: its skills are listed straight away.
  const topic = source ? (source.topics.length === 1 ? (source.topics[0] ?? null) : (source.topics.find((t) => t.id === topicId) ?? null)) : null;
  const recentItems = recent.map((id) => index.get(id)).filter((x): x is Located => Boolean(x));

  const remember = (id: string) => {
    const next = [id, ...recent.filter((x) => x !== id)];
    setRecent(next);
    saveRecent(next);
  };

  const editSources = async () => {
    try {
      const r = await launcher().openConfig();
      if (r.error) setConfigMsg(`Could not open the file (${r.error}); it is selected in the file manager instead.`);
      else setConfigMsg(r.created ? 'Created the file with the default sources and opened it. Save your changes, then press Rescan.' : 'Opened the file. Save your changes, then press Rescan.');
    } catch (e) {
      setConfigMsg(ipcMessage(e));
    }
  };

  const recentRow =
    source && source.id === sources[0]?.id && recentItems.length > 0 ? (
      <div className="ws-recent">
        <span className="muted small">Recently launched</span>
        <div className="ws-recent-row">
          {recentItems.map((loc) => (
            <button key={loc.skill.id} type="button" className="ws-chip" onClick={() => setSelected(loc)}>
              {loc.skill.name}
            </button>
          ))}
        </div>
      </div>
    ) : null;

  return (
    <div className={`workshop${selected ? ' has-drawer' : ''}`}>
      <nav className="ws-rail" aria-label="Sources">
        <div className="ws-rail-title">Sources</div>
        {sources.map((s, i) => (
          <button
            key={s.id}
            type="button"
            data-source={s.id}
            title={s.hint}
            className={`ws-source ${toneAt(i)}${s.id === sourceId && !results ? ' active' : ''}`}
            onClick={() => {
              setSourceId(s.id);
              setTopicId(null);
              setQuery('');
            }}
          >
            <span className="ws-source-dot" aria-hidden="true" />
            <span className="ws-source-text">
              <span className="ws-source-name">{s.label}</span>
              <span className="ws-source-hint">{s.hint}</span>
            </span>
            <span className="ws-count">{countSkills(s)}</span>
          </button>
        ))}
        {sources.length === 0 && <p className="muted small ws-rail-empty">No skills found yet. Use Edit sources to list the folders to scan.</p>}
        {view.notes.length > 0 && (
          <ul className="ws-notes" aria-label="Scan notes">
            {view.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        <div className="ws-config">
          <span className="muted small mono" title={view.configFile}>
            {view.configExists ? view.configFile : `${view.configFile} (not created; using the default sources)`}
          </span>
          <div className="ws-config-actions">
            <button type="button" className="ghost small" onClick={() => void editSources()}>
              Edit sources
            </button>
            <button type="button" className="ghost small" onClick={() => void reload()}>
              Rescan
            </button>
          </div>
          {configMsg && <span className="muted small">{configMsg}</span>}
        </div>
      </nav>

      <section className="ws-main">
        <div className="ws-toolbar">
          <input
            className="ws-search"
            type="search"
            placeholder="Search by name, description, topic or source"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search skills"
          />
        </div>

        {results ? (
          <>
            <div className="ws-crumbs">
              <span>Search</span>
              <span className="muted">
                {' '}
                · {results.length} {results.length === 1 ? 'result' : 'results'}
              </span>
            </div>
            <SkillGrid items={results} showPlace onOpen={setSelected} selectedId={selected?.skill.id} />
          </>
        ) : source && !topic ? (
          <>
            <div className="ws-crumbs">
              <span>{source.label}</span>
              <span className="muted"> · topics</span>
            </div>
            {recentRow}
            <div className="ws-grid">
              {source.topics.map((t) => (
                <button key={t.id} type="button" data-topic={t.id} className={`ws-tile ${tone}`} onClick={() => setTopicId(t.id)}>
                  <span className="ws-tile-head">
                    <span className="ws-tile-title">{t.label}</span>
                    <span className="ws-count">{t.skills.length}</span>
                  </span>
                  <span className="ws-tile-list">
                    {t.skills
                      .slice(0, 4)
                      .map((s) => s.name)
                      .join(' · ')}
                    {t.skills.length > 4 ? ' …' : ''}
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : source && topic ? (
          <>
            <div className="ws-crumbs">
              {source.topics.length > 1 ? (
                <>
                  <button type="button" className="link" onClick={() => setTopicId(null)}>
                    {source.label}
                  </button>
                  <span className="muted"> › </span>
                  <span>{topic.label}</span>
                </>
              ) : (
                <span>{source.label}</span>
              )}
            </div>
            {source.topics.length === 1 && recentRow}
            <SkillGrid items={topic.skills.map((skill) => ({ skill, source, topic }))} onOpen={setSelected} selectedId={selected?.skill.id} />
          </>
        ) : null}
      </section>

      {selected && <SkillDrawer loc={selected} onClose={() => setSelected(null)} onLaunched={remember} />}
    </div>
  );
}

function SkillGrid({ items, onOpen, selectedId, showPlace }: { items: Located[]; onOpen: (l: Located) => void; selectedId?: string; showPlace?: boolean }) {
  if (items.length === 0) return <div className="ws-empty">No matching skills.</div>;
  return (
    <div className="ws-grid">
      {items.map((loc) => (
        <button
          key={loc.skill.id}
          type="button"
          data-skill={loc.skill.id}
          className={`ws-card${loc.skill.id === selectedId ? ' active' : ''}`}
          onClick={() => onOpen(loc)}
        >
          <span className="ws-card-head">
            <span className="ws-card-name">{loc.skill.name}</span>
            <span className={`ws-badge kind-${loc.skill.kind}`}>{KIND_LABEL[loc.skill.kind]}</span>
          </span>
          {showPlace && (
            <span className="ws-card-place">
              {loc.source.label} › {loc.topic.label}
            </span>
          )}
          <span className="ws-card-summary">{loc.skill.summary}</span>
        </button>
      ))}
    </div>
  );
}

function SkillDrawer({ loc, onClose, onLaunched }: { loc: Located; onClose: () => void; onLaunched: (id: string) => void }) {
  const { skill, source, topic } = loc;
  const [task, setTask] = useState('');
  const [target, setTarget] = useState<LaunchTarget>(skill.workspace ? 'project' : 'current');
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showFull, setShowFull] = useState(false);

  useEffect(() => {
    setTask('');
    setStatus(null);
    setShowFull(false);
    setTarget(skill.workspace ? 'project' : 'current');
  }, [skill.id]);

  const prompt = buildPrompt(skill, task, target);
  const folderName = skill.workspace?.split(/[\\/]/).filter(Boolean).pop() ?? '';

  const launch = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const r = await launcher().launchSkill({ id: skill.id, task, target });
      onLaunched(skill.id);
      const where = r.openedFolder ? `the ${folderName} window` : 'the VS Code window that has focus';
      const missed =
        target === 'project' && skill.workspace && !r.openedFolder
          ? ' The project window could not be brought to the front (code.cmd was not found or failed).'
          : '';
      setStatus({
        kind: 'ok',
        text: r.copied
          ? `Sent to Claude Code in ${where}. The prompt was too long for a link and is on the clipboard: paste it with Ctrl+V.${missed}`
          : `Sent to Claude Code in ${where}. Review the prompt there and press Enter to send it.${missed}`,
      });
    } catch (e) {
      setStatus({ kind: 'error', text: ipcMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await launcher().copyPrompt({ id: skill.id, task, target });
      setStatus({ kind: 'ok', text: 'Prompt copied to the clipboard.' });
    } catch (e) {
      setStatus({ kind: 'error', text: ipcMessage(e) });
    }
  };

  return (
    <aside className="ws-drawer" aria-label={`${skill.name} details`}>
      <div className="ws-drawer-head">
        <div>
          <div className="muted small">
            {source.label} › {topic.label}
          </div>
          <h2>{skill.name}</h2>
        </div>
        <button type="button" className="ghost small" onClick={onClose}>
          Close
        </button>
      </div>

      <p className="ws-desc">{showFull || skill.description.length <= 320 ? skill.description || skill.summary : `${skill.description.slice(0, 320)}…`}</p>
      {skill.description.length > 320 && (
        <button type="button" className="link small" onClick={() => setShowFull((v) => !v)}>
          {showFull ? 'Show less' : 'Show all'}
        </button>
      )}

      <label className="field ws-task">
        <span>Task</span>
        <textarea
          rows={4}
          value={task}
          onChange={(e) => setTask(e.target.value)}
          placeholder={skill.argumentHint ? `Example: ${skill.argumentHint}` : 'What should Claude do? Leave it empty to type the task in VS Code.'}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void launch();
          }}
        />
      </label>

      {skill.workspace && (
        <fieldset className="ws-target">
          <legend>Open in</legend>
          <label>
            <input type="radio" name="launch-target" checked={target === 'project'} onChange={() => setTarget('project')} />
            <span>
              The skill's project <span className="muted">({folderName})</span>
            </span>
          </label>
          <label>
            <input type="radio" name="launch-target" checked={target === 'current'} onChange={() => setTarget('current')} />
            <span>The VS Code window that has focus</span>
          </label>
          {skill.kind !== 'read' && target === 'current' && (
            <span className="warn-text small">Project skills and subagents only load in their own project window.</span>
          )}
        </fieldset>
      )}

      <div className="ws-preview">
        <span className="muted small">Prompt for Claude Code</span>
        <pre>{prompt}</pre>
      </div>

      <div className="ws-actions">
        <button type="button" className="ghost" onClick={() => void copy()}>
          Copy
        </button>
        <button type="button" className="primary" onClick={() => void launch()} disabled={busy}>
          {busy ? 'Opening…' : 'Open in VS Code'}
        </button>
      </div>
      <p className="muted small">
        The conversation runs in the Claude Code extension under your own sign-in. The prompt is filled in, not sent: you press Enter in VS Code.
        Ctrl+Enter in the task box does the same as Open in VS Code.
      </p>
      {status && <p className={status.kind === 'ok' ? 'ok-text' : 'error-text'}>{status.text}</p>}
    </aside>
  );
}
