import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Notifications } from './ui';
import Intake from './Intake';
import Dashboard from './Dashboard';
import HandlerDesk from './HandlerDesk';
import { Routing, Analytics } from './Operations';
import './styles.css';
import './panel.css';

const views = [
  ['submit', '＋', 'New report', Intake],
  ['dashboard', '▦', 'User dashboard', Dashboard],
  ['handler', '◉', 'Handler desk', HandlerDesk],
  ['routing', '⌁', 'Routing management', Routing],
  ['analytics', '▥', 'Analytics', Analytics],
];
const preference = 'fieldsafe-sidebar-collapsed';
const narrow = () => window.matchMedia('(max-width: 650px)').matches;
function initialState() {
  try {
    const saved = localStorage.getItem(preference);
    if (saved !== null) return saved === 'true';
  } catch { /* Browser storage is optional. */ }
  return narrow();
}

function App() {
  const [view, setView] = useState('submit');
  const [collapsed, setCollapsed] = useState(initialState);
  const [toast, setToast] = useState(null);
  const notify = useCallback((message, error = false) => setToast({ message, error }), []);
  const toggleLabel = collapsed ? 'Expand side panel' : 'Collapse side panel';

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3300);
    return () => clearTimeout(timer);
  }, [toast]);

  function toggle() {
    setCollapsed(!collapsed);
    try { localStorage.setItem(preference, String(!collapsed)); } catch { /* Session only. */ }
  }

  function navigate(id) {
    setView(id);
    if (narrow()) setCollapsed(true);
    window.scrollTo(0, 0);
  }

  return <Notifications.Provider value={notify}>
    <header className="topbar">
      <button className="panel-toggle" id="panel-toggle" aria-controls="primary-navigation"
        aria-expanded={!collapsed} aria-label={toggleLabel} title={toggleLabel} onClick={toggle}><span aria-hidden="true">☰</span></button>
      <div className="brand"><span className="brand-mark">FS</span><div><strong>FieldSafe</strong><span>Food Safety Inspection Portal</span></div></div>
      <div className="topbar-status"><span className="status-dot" /> Operations live <span className="refresh-caption">Auto-updates every minute</span></div>
    </header>
    <div className={collapsed ? 'app-shell sidebar-collapsed' : 'app-shell'}>
      <aside className="sidebar" id="primary-navigation" aria-label="Primary navigation">
        <div className="workspace-label">WORKSPACE</div>
        {views.map(([id, icon, name]) => <button key={id} className={view === id ? 'nav-item active' : 'nav-item'}
          data-view={id} aria-label={name} title={name} aria-current={view === id ? 'page' : undefined} onClick={() => navigate(id)}>
          <span aria-hidden="true">{icon}</span><span className="nav-label">{name}</span>
        </button>)}
        <div className="sidebar-footer"><div className="avatar">AD</div><div><strong>Admin console</strong><small>District operations</small></div></div>
      </aside>
      <main className="main-content">
        <div id="toast" className={toast ? 'toast show' : 'toast'} role="status" aria-live="polite"
          style={{ background: toast?.error ? '#8f3737' : undefined }}>{toast?.message}</div>
        {views.map(([id, , , Screen]) => <section id={`view-${id}`} key={id} className={view === id ? 'view active' : 'view'}>
          {(id === 'submit' || view === id) && <Screen />}
        </section>)}
      </main>
    </div>
  </Notifications.Provider>;
}

createRoot(document.getElementById('root')).render(<App />);
