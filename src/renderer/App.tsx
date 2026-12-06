import { launcher } from './bridge';
import { Workshop } from './Workshop';

export function App() {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            S
          </span>
          <span>AI Skill Launcher</span>
        </div>
      </header>
      <Workshop onReady={() => launcher().reportReady()} />
    </div>
  );
}
