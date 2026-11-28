import { useState } from 'react';
import { assetUrl } from '../lib/assets';
import { APP_VERSION } from '../lib/defaults';
import { authDiagnostics } from '../lib/firebase';
import { useApp } from '../state/AppContext';
import { Button, Icon } from './ui';

export function Login() {
  const { signIn, enterPreview, authBusy, authError, configMissing } = useApp();
  const [showSetup, setShowSetup] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const missing = configMissing.length > 0;
  const diagnostics = authDiagnostics();

  return (
    <div className="login-page">
      <div className="login-backdrop" aria-hidden="true" />
      <div className="login-card">
        <img className="login-logo" src={assetUrl('logo.png')} alt="Siragu Digital Printing logo" />
        <h1 className="login-title">சிறகு டிஜிட்டல் பிரிண்டிங்</h1>
        <p className="login-subtitle">Siragu Flex Billing</p>
        <p className="login-address">பேராவூரணி, ஒட்டங்காடு · 94863 90773</p>

        {authError ? (
          <div className="alert alert-danger login-alert">
            <Icon name="about" />
            <div>
              <strong>Sign-in could not finish</strong>
              <p>{authError}</p>
              <button type="button" className="link-btn" onClick={() => setShowDiagnostics((value) => !value)}>
                {showDiagnostics ? 'Hide' : 'Show'} diagnostics
              </button>
            </div>
          </div>
        ) : null}

        {showDiagnostics ? (
          <div className="login-diagnostics">
            <div>
              <span>Platform</span>
              <strong>{diagnostics.platform}</strong>
            </div>
            <div>
              <span>Firebase</span>
              <strong>{diagnostics.configured ? 'configured' : 'missing config'}</strong>
            </div>
            <div>
              <span>Project</span>
              <strong>{diagnostics.projectId || '—'}</strong>
            </div>
            <div>
              <span>Auth domain</span>
              <strong>{diagnostics.authDomain || '—'}</strong>
            </div>
            <div>
              <span>Origin</span>
              <strong>{diagnostics.origin || '—'}</strong>
            </div>
            <div>
              <span>Desktop client</span>
              <strong>{diagnostics.desktopClientConfigured ? 'configured' : 'missing'}</strong>
            </div>
            {diagnostics.missingKeys.length ? (
              <div>
                <span>Missing keys</span>
                <strong>{diagnostics.missingKeys.join(', ')}</strong>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="login-actions">
          <Button variant="primary" className="login-google" onClick={() => void signIn()} disabled={authBusy || missing}>
            {authBusy ? <span className="spinner" aria-hidden="true" /> : <GoogleMark />}
            {authBusy ? 'Waiting for Google…' : 'Sign in with Google'}
          </Button>
          <Button className="login-preview" icon="dashboard" onClick={enterPreview} disabled={authBusy}>
            Preview Siragu Flex
          </Button>
        </div>

        <p className="login-note">
          Sign in to keep your bills, customers and payments synced. Preview opens sample data only — it never creates
          an account and never touches your real business data.
        </p>

        {missing ? (
          <div className="login-setup">
            <button type="button" className="login-setup-toggle" onClick={() => setShowSetup((value) => !value)}>
              <Icon name="shield" size={14} />
              <span>Google sign-in needs this build's Firebase keys</span>
              <Icon name="chevronDown" size={14} />
            </button>
            {showSetup ? (
              <div className="login-setup-body">
                <p>
                  Add the Firebase web config to <code>.env</code> (and a Desktop OAuth client for Windows), rebuild,
                  and Google sign-in becomes available. Preview mode works without it.
                </p>
                <code className="config-keys">{configMissing.join(' · ')}</code>
                <button type="button" className="link-btn" onClick={() => setShowDiagnostics(true)}>
                  Show diagnostics
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="login-foot">
          <span>Version {APP_VERSION}</span>
          <span className="dot">·</span>
          <span>Made for Siragu Digital Printing</span>
        </div>
      </div>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.2.5 24 .5 14.7.5 6.6 5.8 2.6 13.6l7.8 6c1.9-5.7 7.2-10.1 13.6-10.1Z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-2.8-.4-4.1H24v8.4h12.7c-.3 2.1-1.7 5.2-4.8 7.3l7.6 5.9c4.5-4.2 7-10.3 7-17.5Z" />
      <path fill="#FBBC05" d="M10.4 28.4a14.4 14.4 0 0 1 0-8.8l-7.8-6A23.9 23.9 0 0 0 .5 24c0 3.9.9 7.5 2.1 10.4l7.8-6Z" />
      <path fill="#34A853" d="M24 47.5c6.2 0 11.4-2 15.2-5.6l-7.6-5.9c-2 1.4-4.7 2.4-7.6 2.4-6.4 0-11.7-4.3-13.6-10.1l-7.8 6C6.6 42.2 14.7 47.5 24 47.5Z" />
    </svg>
  );
}
