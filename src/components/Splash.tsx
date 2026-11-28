import { useEffect, useState } from 'react';
import { assetUrl } from '../lib/assets';
import { APP_VERSION } from '../lib/defaults';

/**
 * Animated startup splash. It overlays the app while the first screen renders
 * (so the user never sees a blank window) and always removes itself after ~5s.
 */
export function Splash({ onDone }: { onDone?: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const fade = window.setTimeout(() => setLeaving(true), 4300);
    const remove = window.setTimeout(() => {
      setHidden(true);
      onDone?.();
    }, 5000);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(remove);
    };
  }, [onDone]);

  if (hidden) return null;
  return (
    <div className={`splash ${leaving ? 'splash-leaving' : ''}`.trim()} aria-hidden={leaving}>
      <div className="splash-inner">
        <div className="splash-glow" />
        <img className="splash-logo" src={assetUrl('logo.png')} alt="Siragu Digital Printing" />
        <h1 className="splash-name">சிறகு டிஜிட்டல் பிரிண்டிங்</h1>
        <p className="splash-sub">Siragu Flex Billing</p>
        <div className="splash-bar">
          <span />
        </div>
        <p className="splash-version">v{APP_VERSION} · பேராவூரணி, ஒட்டங்காடு</p>
      </div>
    </div>
  );
}
