import { useEffect, useState } from 'react';
import { BRAND } from '../../brand';
import { APP_NAME, COPYRIGHT_LINE, DISCLAIMER_TEXT, LICENCE_TEXT, gameCreditText } from './legal';

/** The running app's version, asked to the main process (desktop only; null in the web build or while unknown). */
function useAppVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    window.zenfut?.appVersion()
      .then((v) => { if (!cancelled) setVersion(typeof v === 'string' && v !== '' ? v : null); })
      .catch(() => { if (!cancelled) setVersion(null); });
    return () => { cancelled = true; };
  }, []);
  return version;
}

/** Configuración > Acerca de: name, version, copyright, licence and the non-affiliation notice. */
export function AboutSection() {
  const version = useAppVersion();
  const credit = gameCreditText(BRAND.gameName);
  return (
    <>
      <dl className="settings-facts">
        <div><dt>Aplicación</dt><dd className="settings-app-name">{APP_NAME}</dd></div>
        {version && <div><dt>Versión</dt><dd>{version}</dd></div>}
      </dl>
      <div className="settings-legal">
        <p className="settings-copyright">{COPYRIGHT_LINE}</p>
        <p>{LICENCE_TEXT}</p>
        {credit && <p className="settings-credit">{credit}</p>}
        <p>{DISCLAIMER_TEXT}</p>
      </div>
    </>
  );
}
