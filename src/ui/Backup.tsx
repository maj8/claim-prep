import { useState } from 'preact/hooks';
import type { Api } from '../app';
import { emailLink, markBackedUp, needsBackup, restoreLink } from '../lib/backup';
import { copyText } from '../lib/send';
import { toast } from './bits';

const appAddress = () => location.href.replace(/#.*$/, '');

/** Email yourself, or copy, a link that puts the whole setup back. */
export function useRestoreLink(api: Api) {
  const s = api.setup;
  return {
    email: async () => {
      if (!/@/.test(s.profile.email)) { toast('Put your email address in Your details first.'); return; }
      const link = await restoreLink(appAddress(), s);
      api.saveSetup(markBackedUp(s));
      emailLink(s.profile.email, link);
    },
    copy: async () => {
      const link = await restoreLink(appAddress(), s);
      await copyText(link);
      api.saveSetup(markBackedUp(s));
      toast('Restore link copied. Paste it somewhere safe, such as an email to yourself.');
    },
  };
}

/** Shown on the receipts screen while the settings have changed since the last backup. */
export function BackupBanner({ api }: { api: Api }) {
  const [later, setLater] = useState(() => { try { return sessionStorage.getItem('cp-backup-later') === '1'; } catch { return false; } });
  const r = useRestoreLink(api);
  if (later || !needsBackup(api.setup)) return null;
  return (
    <div class="note">
      <b>Back up your settings.</b> They are kept only in this phone's browser. If the browser clears its data you would have to type your codes in again.
      Email yourself a restore link and keep the email: opening it puts everything back.
      <div class="row">
        <button onClick={() => { setLater(true); try { sessionStorage.setItem('cp-backup-later', '1'); } catch { /* private mode */ } }}>Later</button>
        <button class="primary" onClick={r.email}>Email me a restore link</button>
      </div>
    </div>
  );
}
