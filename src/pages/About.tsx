import { useEffect, useMemo, useState } from 'react';
import { assetUrl } from '../lib/assets';
import { APP_VERSION } from '../lib/defaults';
import { formatDate } from '../lib/format';
import { isAndroidNative, isElectron, openExternal, type UpdateStatus } from '../lib/platform';
import {
  checkGitHubRelease,
  desktopUpdater,
  GITHUB_REPO,
  isGitHubRepoConfigured,
  openReleasePage,
  type ReleaseCheck,
} from '../lib/updates';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import { Badge, Button, Card, Icon, PageHeader } from '../components/ui';

export function About({ embedded = false }: { embedded?: boolean }) {
  const { data, user, mode, configMissing, syncDetail, syncNow } = useApp();
  const { push } = useToast();
  const updater = useMemo(() => desktopUpdater(), []);
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [release, setRelease] = useState<ReleaseCheck | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!updater) return;
    return updater.onStatus((next) => setStatus(next));
  }, [updater]);

  const check = async () => {
    setChecking(true);
    setRelease(null);
    try {
      if (updater) {
        await updater.check();
      } else {
        const result = await checkGitHubRelease(APP_VERSION);
        setRelease(result);
        if (!result.available && result.ok) push('You are on the latest version.', 'success');
        if (!result.ok) push(result.message, 'warning');
      }
    } finally {
      setChecking(false);
    }
  };

  const platform = isElectron() ? 'Windows desktop' : isAndroidNative() ? 'Android' : 'Web';

  return (
    <>
      {embedded ? null : <PageHeader title="About & software updates" subtitle="App information, account and update checks" />}

      <div className="grid-2">
        <Card>
          <div className="stack" style={{ alignItems: 'flex-start' }}>
            <img src={assetUrl('logo.png')} alt="Siragu Digital Printing" style={{ width: 92, height: 92, borderRadius: 20 }} />
            <div>
              <h2 style={{ fontSize: 19 }}>சிறகு டிஜிட்டல் பிரிண்டிங்</h2>
              <p className="muted">{data.settings.businessNameEn}</p>
              <p className="small muted">{data.settings.address} · {data.settings.mobile}</p>
            </div>
            <div className="row">
              <Badge tone="info">Version {APP_VERSION}</Badge>
              <Badge>{platform}</Badge>
              <Badge tone={configMissing.length === 0 ? 'success' : 'warning'}>
                {configMissing.length === 0 ? 'Firebase configured' : 'Firebase not configured'}
              </Badge>
            </div>
            <div style={{ width: '100%' }}>
              <div className="kv">
                <span>Signed in as</span>
                <span>{mode === 'preview' ? 'Preview (sample data)' : user?.email || '—'}</span>
              </div>
              <div className="kv">
                <span>Sync status</span>
                <span className="small muted">{syncDetail || '—'}</span>
              </div>
              <div className="kv">
                <span>Customers / invoices</span>
                <span>
                  {data.customers.length} / {data.invoices.length}
                </span>
              </div>
              <div className="kv">
                <span>Data last updated</span>
                <span>{formatDate(new Date(data.meta.updatedAt).toISOString())}</span>
              </div>
            </div>
            {mode !== 'preview' ? (
              <Button icon="refresh" onClick={() => void syncNow()}>
                Sync now
              </Button>
            ) : null}
          </div>
        </Card>

        <Card title="Software updates" subtitle="Checks the published GitHub release for this app">
          <div className="stack">
            {updater ? (
              <>
                <p className="small muted">
                  Desktop updates are delivered through the installed app. The app never installs anything silently —
                  you choose when to download and restart.
                </p>
                <div className="row">
                  <Button variant="primary" icon="refresh" onClick={() => void check()} disabled={checking}>
                    {checking ? 'Checking…' : 'Check for updates'}
                  </Button>
                  {status?.state === 'available' ? (
                    <Button icon="download" onClick={() => void updater.download()}>
                      Download {status.version}
                    </Button>
                  ) : null}
                  {status?.state === 'downloaded' ? (
                    <Button variant="success" icon="check" onClick={() => void updater.install()}>
                      Restart &amp; install
                    </Button>
                  ) : null}
                </div>
                {status ? (
                  <div className={`alert ${status.state === 'error' ? 'alert-danger' : 'alert-info'}`}>
                    <Icon name={status.state === 'error' ? 'about' : 'download'} />
                    <div>
                      <strong>
                        {status.state === 'checking'
                          ? 'Checking for updates…'
                          : status.state === 'available'
                            ? `Version ${status.version} is available`
                            : status.state === 'not-available'
                              ? 'You are on the latest version'
                              : status.state === 'downloading'
                                ? `Downloading… ${status.percent ?? 0}%`
                                : status.state === 'downloaded'
                                  ? 'Update downloaded — restart to install'
                                  : status.state === 'error'
                                    ? 'Update check failed'
                                    : 'Ready'}
                      </strong>
                      {status.message ? <p>{status.message}</p> : null}
                      {status.releaseNotes ? <p>{status.releaseNotes}</p> : null}
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <p className="small muted">
                  {isAndroidNative()
                    ? 'Android checks the latest GitHub release for a newer APK. Installing it over this app keeps your data — the APK must be signed with the same key.'
                    : 'This build checks the public release page for a newer version.'}
                </p>
                <div className="row">
                  <Button variant="primary" icon="refresh" onClick={() => void check()} disabled={checking}>
                    {checking ? 'Checking…' : 'Check for updates'}
                  </Button>
                  <Button icon="about" onClick={() => void openReleasePage()}>
                    Release page
                  </Button>
                </div>
                {release ? (
                  <div className={`alert ${release.available ? 'alert-success' : release.ok ? 'alert-info' : 'alert-warning'}`}>
                    <Icon name={release.ok ? 'check' : 'about'} />
                    <div>
                      <strong>{release.message}</strong>
                      {release.latestVersion ? (
                        <p>
                          Current {release.currentVersion} · latest {release.latestVersion}
                        </p>
                      ) : null}
                      {release.available && release.apkUrl ? (
                        <p>
                          <button type="button" className="link-btn" onClick={() => void openExternal(release.apkUrl!)}>
                            Download {release.apkName || 'APK'}
                          </button>
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                {!isGitHubRepoConfigured() ? (
                  <div className="alert alert-warning">
                    <Icon name="about" />
                    <div>
                      <strong>Update repository not configured</strong>
                      <p>
                        Set <code>VITE_GITHUB_REPO</code> to the published repository (currently “{GITHUB_REPO}”) and
                        rebuild to enable update checks.
                      </p>
                    </div>
                  </div>
                ) : null}
              </>
            )}
            <p className="small muted">
              Update source: <strong>{GITHUB_REPO}</strong>. Automatic desktop updates require the installed NSIS build
              and a published <code>latest.yml</code>.
            </p>
          </div>
        </Card>
      </div>

      <Card title="What this version does" subtitle="Feature summary">
        <div className="grid-3">
          <div>
            <h4 style={{ fontSize: 13 }}>Billing</h4>
            <p className="small muted">
              Multi-item bills, per-item design/party names, sq.ft from width × height, discounts, additional charges,
              advance credit, partial payments and automatic invoice numbers.
            </p>
          </div>
          <div>
            <h4 style={{ fontSize: 13 }}>Records</h4>
            <p className="small muted">
              Customers, products and rates, a fixed frame price list, expenses, ledger, outstanding, reports and
              validated JSON backup/restore.
            </p>
          </div>
          <div>
            <h4 style={{ fontSize: 13 }}>Output</h4>
            <p className="small muted">
              A4 invoice with the Siragu logo and Tamil text, PDF, high-resolution JPEG, print dialog and mobile share,
              with optional payment QR.
            </p>
          </div>
        </div>
        <div className="divider" />
        <p className="small muted">
          Not included in 1.0.0: inventory/wastage tracking, camera QR scanning, automatic Bluetooth/USB printer
          pairing. Thermal layout depends on the printer driver installed on the device.
        </p>
      </Card>
    </>
  );
}
