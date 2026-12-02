import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { assetUrl } from '../lib/assets';
import { APP_VERSION } from '../lib/defaults';
import { getPrinterStatus } from '../lib/platform';
import { useApp } from '../state/AppContext';
import { Badge, Icon } from './ui';

interface NavEntry {
  to: string;
  label: string;
  icon: string;
}

const GROUPS: { title: string; items: NavEntry[] }[] = [
  {
    title: 'Workspace',
    items: [
      { to: '/', label: 'Dashboard', icon: 'dashboard' },
      { to: '/bill/new', label: 'New Bill', icon: 'bill' },
      { to: '/invoices', label: 'Bill History', icon: 'invoices' },
      { to: '/customers', label: 'Customers', icon: 'customers' },
    ],
  },
  {
    title: 'Management',
    items: [
      { to: '/products', label: 'Products & Rates', icon: 'products' },
      { to: '/payments', label: 'Payments', icon: 'payments' },
      { to: '/expenses', label: 'Expenses', icon: 'expenses' },
      { to: '/reports', label: 'Reports', icon: 'reports' },
    ],
  },
  {
    title: 'System',
    items: [{ to: '/settings', label: 'Settings', icon: 'settings' }],
  },
];

const TITLES: Record<string, { title: string; sub: string }> = {
  '/': { title: 'Dashboard', sub: 'Your printing counter at a glance' },
  '/bill/new': { title: 'New Bill', sub: 'Customer → items → payment → save' },
  '/invoices': { title: 'Bill History', sub: 'Every saved bill with its live balance' },
  '/customers': { title: 'Customers', sub: 'Saved customers, outstanding and ledger' },
  '/products': { title: 'Products & Rates', sub: 'Selling rates and the frame price list' },
  '/payments': { title: 'Payments', sub: 'Every rupee collected' },
  '/expenses': { title: 'Expenses', sub: 'Shop spending, kept separate from sales' },
  '/reports': { title: 'Reports', sub: 'Sales, collections and outstanding' },
  '/settings': { title: 'Settings', sub: 'Business details, theme, backup and updates' },
  '/outstanding': { title: 'Outstanding', sub: 'Customers who still owe money' },
  '/ledger': { title: 'Customer Ledger', sub: 'Statement for one customer' },
};

const SYNC_LABEL: Record<string, string> = {
  off: 'Local only',
  idle: 'Connecting…',
  syncing: 'Syncing…',
  synced: 'Synced',
  offline: 'Offline',
  error: 'Sync error',
};

export function Layout({ children }: { children: ReactNode }) {
  const { user, mode, readOnly, syncState, syncDetail, signOut, authBusy } = useApp();
  const [drawer, setDrawer] = useState(false);
  const [printer, setPrinter] = useState<{ ok: boolean; label: string } | null>(null);
  const location = useLocation();

  useEffect(() => {
    setDrawer(false);
  }, [location.pathname]);

  useEffect(() => {
    let alive = true;
    void getPrinterStatus().then((status) => {
      if (!alive) return;
      if (status.printers.length) {
        const name = status.printers.find((entry) => entry.isDefault)?.name || status.printers[0].name;
        setPrinter({ ok: true, label: name.length > 18 ? `${name.slice(0, 17)}…` : name });
      } else if (status.ok) {
        setPrinter({ ok: true, label: status.message || 'Ready' });
      } else {
        const message = status.message || '';
        const safe = /error invoking|no handler|not a function/i.test(message) ? 'Not available' : message;
        setPrinter({ ok: false, label: safe || 'Not available' });
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  const meta =
    TITLES[location.pathname] ||
    (location.pathname.startsWith('/bill/')
      ? { title: 'Edit Bill', sub: 'Saved invoices keep their original rates' }
      : location.pathname.startsWith('/invoices/')
        ? { title: 'Saved Invoice', sub: 'Print, export, collect payment or cancel' }
        : location.pathname.startsWith('/customers/')
        ? { title: 'Customer Ledger', sub: 'Statement for one customer' }
        : { title: 'Siragu Flex Billing', sub: '' });

  const initial = (user?.displayName || user?.email || 'S').trim().charAt(0).toUpperCase();
  const displayName = readOnly ? 'Preview profile' : user?.displayName || 'Signed in';
  const displayEmail = readOnly ? 'Sample data · read-only' : user?.email || 'Google account';
  const syncLabel = readOnly ? 'Not synced' : SYNC_LABEL[syncState] || 'Local';

  return (
    <div className="app-shell">
      <aside className={`sidebar ${drawer ? 'sidebar-open' : ''}`.trim()} aria-label="Main navigation">
        <div className="sidebar-brand">
          <img className="brand-logo" src={assetUrl('logo.png')} alt="" />
          <div className="brand-text">
            <strong>Siragu</strong>
            <span>Flex Billing</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          {GROUPS.map((group) => (
            <div className="nav-group" key={group.title}>
              <p className="nav-title">{group.title}</p>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`.trim()}
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-status">
            <div className="status-row" title={syncDetail}>
              <span className={`status-dot ${readOnly ? 'is-off' : `sync-${syncState}`}`} />
              <span className="status-name">Cloud sync</span>
              <span className="status-value">{syncLabel}</span>
            </div>
            <div
              className="status-row"
              title={printer ? `${printer.label} · ${readOnly ? 'preview' : 'printing ready'}` : 'Checking printers…'}
            >
              <span className={`status-dot ${printer?.ok ? 'is-ok' : 'is-off'}`} />
              <span className="status-name">Printer</span>
              <span className="status-value">{printer ? printer.label : 'Checking…'}</span>
            </div>
          </div>

          <div className="profile-card">
            {readOnly ? (
              <span className="profile-avatar profile-preview">P</span>
            ) : user?.photoURL ? (
              <img className="profile-photo" src={user.photoURL} alt="" referrerPolicy="no-referrer" />
            ) : (
              <span className="profile-avatar">{initial}</span>
            )}
            <div className="profile-info">
              <strong>{displayName}</strong>
              <span>{displayEmail}</span>
            </div>
            <button
              type="button"
              className="profile-logout"
              title={readOnly ? 'Exit preview' : 'Sign out'}
              aria-label={readOnly ? 'Exit preview' : 'Sign out'}
              onClick={() => void signOut()}
              disabled={authBusy}
            >
              <Icon name="logout" size={16} />
            </button>
          </div>
          <p className="sidebar-version">Version {APP_VERSION} · {mode === 'preview' ? 'Preview' : 'Local + cloud'}</p>
        </div>
      </aside>

      {drawer ? <button type="button" className="scrim" aria-label="Close menu" onClick={() => setDrawer(false)} /> : null}

      <div className="main-area">
        <header className="topbar">
          <button type="button" className="menu-btn" aria-label="Open menu" onClick={() => setDrawer(true)}>
            <Icon name="menu" size={20} />
          </button>
          <div className="topbar-title">
            <h2>{meta.title}</h2>
            {readOnly ? <Badge tone="warning">Preview</Badge> : null}
          </div>
          <div className="topbar-actions">
            <span className={`sync-pill sync-${readOnly ? 'off' : syncState}`} title={syncDetail}>
              <span className="sync-dot" />
              {readOnly ? 'Preview' : SYNC_LABEL[syncState] || 'Local'}
            </span>
          </div>
        </header>

        {readOnly ? (
          <div className="preview-banner no-print">
            <Icon name="shield" size={15} />
            <span>Preview mode — sample data only. Nothing is saved, synced or billed.</span>
            <button type="button" className="link-btn" onClick={() => void signOut()}>
              Exit preview
            </button>
          </div>
        ) : null}

        <main className="content">{children}</main>
      </div>

      <nav className="mobile-nav no-print" aria-label="Quick navigation">
        <NavLink to="/" end className="mobile-nav-item">
          <Icon name="dashboard" size={20} />
          <span>Dashboard</span>
        </NavLink>
        <NavLink to="/bill/new" className="mobile-nav-item">
          <Icon name="bill" size={20} />
          <span>New Bill</span>
        </NavLink>
        <NavLink to="/invoices" className="mobile-nav-item">
          <Icon name="invoices" size={20} />
          <span>Bills</span>
        </NavLink>
        <NavLink to="/customers" className="mobile-nav-item">
          <Icon name="customers" size={20} />
          <span>Customers</span>
        </NavLink>
        <button type="button" className="mobile-nav-item" onClick={() => setDrawer(true)}>
          <Icon name="menu" size={20} />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
