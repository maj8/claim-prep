import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Receipt, SendMode, Setup } from './lib/model';
import { blankReceipt, status } from './lib/model';
import { applyCoding, autofill, learn } from './lib/auto';
import { importFile, kindOf } from './lib/read';
import { toHome } from './lib/fx';
import { deleteReceipt, loadReceipts, loadSetup, persist, saveFile, savePreview, saveReceipt, saveSetup, takeInbox } from './lib/store';
import { sendReceipt } from './lib/send';
import { codesFromHash, importCodesCsv, importSummary, parseCsv } from './lib/io';
import { decodeSetup, markBackedUp, setupCodeFromHash } from './lib/backup';
import { Toaster, toast } from './ui/bits';
import ReceiptsTab from './ui/ReceiptsTab';
import ReceiptView from './ui/ReceiptView';
import TripsTab from './ui/TripsTab';
import SetupTab from './ui/SetupTab';
import Welcome from './ui/Welcome';

export type Tab = 'receipts' | 'trips' | 'setup';

export interface Api {
  setup: Setup;
  receipts: Receipt[];
  busy: Record<string, string>;
  saveSetup: (s: Setup) => void;
  update: (r: Receipt) => void;
  recode: (r: Receipt) => void;
  addFiles: (fs: FileList | File[]) => void;
  remove: (id: string) => void;
  send: (r: Receipt, mode?: SendMode) => Promise<void>;
  open: (id: string) => void;
  go: (t: Tab) => void;
}

export default function App() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>('receipts');
  const [openId, setOpenId] = useState('');
  const [confirm, setConfirm] = useState<Receipt | null>(null);
  const [linkCsv, setLinkCsv] = useState<string | null>(null);
  const [linkSetup, setLinkSetup] = useState<Setup | null>(null);

  // A codes list sent as a link (…/claim-prep/#codes=…): ask, then load it.
  useEffect(() => {
    const check = () => {
      const csv = codesFromHash(location.hash); if (csv) setLinkCsv(csv);
      const code = setupCodeFromHash(location.hash);
      if (code) decodeSetup(code).then(setLinkSetup).catch(e => { toast(String(e?.message || e)); history.replaceState(null, '', location.pathname); });
    };
    check(); addEventListener('hashchange', check); return () => removeEventListener('hashchange', check);
  }, []);
  const linkRows = linkCsv ? parseCsv(linkCsv).slice(1) : [];

  useEffect(() => {
    (async () => {
      const [s, rs] = await Promise.all([loadSetup(), loadReceipts()]);
      setSetup(s); setReceipts(rs);
      persist();
    })();
  }, []);

  // Files shared into the app from email, Files or Downloads (Android: Share → Claim Prep).
  useEffect(() => {
    if (!setup?.done) return;
    takeInbox().then(fs => { if (fs.length) { api.addFiles(fs); history.replaceState(null, '', location.pathname); } });
  }, [setup?.done]);

  // Back button closes a receipt instead of leaving the app.
  useEffect(() => {
    const onPop = () => setOpenId('');
    addEventListener('popstate', onPop); return () => removeEventListener('popstate', onPop);
  }, []);

  const put = (r: Receipt) => { setReceipts(rs => { const i = rs.findIndex(x => x.id === r.id); const out = [...rs]; if (i >= 0) out[i] = r; else out.unshift(r); return out; }); saveReceipt(r); };

  const api: Api = useMemo(() => ({
    setup: setup!, receipts, busy,
    saveSetup: (s) => { setSetup(s); saveSetup(s); },
    update: (r) => put(r),
    recode: (r) => {
      const cleared = { ...r, categoryId: '', charge: '', tripId: '', description: '', reason: '', meal: '', auto: [] };
      put(r.text ? autofill(cleared, r.text, setup!) : applyCoding(cleared, setup!));
      toast('Filled in again from your rules and trips.');
    },
    addFiles: async (list) => {
      const files = Array.from(list).filter(f => { if (kindOf(f)) return true; toast(`${f.name} is not a photo, PDF or Word file.`); return false; });
      if (!files.length) return;
      setTab('receipts');
      let lastId = '';
      for (const f of files) {
        const kind = kindOf(f)!;
        let r = blankReceipt(f.name || 'receipt', f.type, kind);
        lastId = r.id;
        put(r);
        const say = (m: string) => setBusy(b => ({ ...b, [r.id]: m }));
        say('Starting…');
        try {
          const im = await importFile(f, say);
          await saveFile(r.id, im.stored);
          if (im.preview) await savePreview(r.id, im.preview);
          r = { ...r, mime: im.mime };
          r = autofill(r, im.text, setup!);
          if (im.problem) r.flags = [...r.flags, im.problem];
          if (!im.text.trim() && !im.problem) r.flags = [...r.flags, 'No text could be read. Fill the fields in from the receipt.'];
          if (r.total != null && r.currency) {
            say('Working out the sterling amount…');
            const h = await toHome(r.total, r.currency, r.date, setup!.profile.homeCurrency);
            if (h) r = { ...r, home: h.value, homeEstimate: h.estimate };
          }
          put(r);
        } catch (e: any) {
          r = { ...r, flags: [String(e?.message || e)] }; put(r);
        } finally {
          setBusy(b => { const { [r.id]: _, ...rest } = b; return rest; });
        }
      }
      if (files.length === 1) { setOpenId(lastId); history.pushState({ r: lastId }, ''); }
      toast(files.length === 1 ? 'Receipt read.' : `${files.length} receipts read.`);
    },
    remove: (id) => { setReceipts(rs => rs.filter(r => r.id !== id)); deleteReceipt(id); setOpenId(''); },
    send: async (r, mode) => {
      try {
        const res = await sendReceipt(r, setup!, mode);
        if (res === 'cancelled') { toast('Not sent.'); return; }
        toast(res === 'shared' ? 'Oracle’s address is copied. Paste it into the To line.' : 'Receipt saved to Downloads. In the email, tap the paperclip and attach it.');
        setTimeout(() => setConfirm(r), res === 'mailto' ? 2500 : 800);
      } catch (e: any) { toast(String(e?.message || e)); }
    },
    open: (id) => { setOpenId(id); history.pushState({ r: id }, ''); },
    go: (t) => { setTab(t); setOpenId(''); },
  }), [setup, receipts, busy]);


  const linkSheet = linkCsv && setup ? (
    <div class="sheet-bg"><div class="sheet small">
      <h2>Load this list of codes?</h2>
      <p>{linkRows.length} account{linkRows.length === 1 ? '' : 's'} or project{linkRows.length === 1 ? '' : 's'} sent as a link:</p>
      <ul class="plain rows">{linkRows.slice(0, 8).map(r => <li><b>{r[1] || r[3] || r[5]}</b><span>{r[0] === 'project' ? `Project ${r[5]}` : `${r[2]} · ${r[3]} · ${r[4]}`}</span></li>)}</ul>
      {linkRows.length > 8 && <p class="tip">…and {linkRows.length - 8} more.</p>}
      <p class="tip">They are added to your accounts and projects. Ones you already have are updated, not doubled.</p>
      <div class="row">
        <button onClick={() => { setLinkCsv(null); history.replaceState(null, '', location.pathname); }}>No</button>
        <button class="primary" onClick={() => {
          const res = importCodesCsv(setup, linkCsv);
          api.saveSetup({ ...res.setup, defaultCharge: res.setup.defaultCharge || (res.setup.accounts[0] ? 'a:' + res.setup.accounts[0].id : res.setup.projects[0] ? 'p:' + res.setup.projects[0].id : '') }); setLinkCsv(null); history.replaceState(null, '', location.pathname);
          toast(importSummary(res)); if (res.skipped.length) setTimeout(() => alert(res.skipped.join('\n')), 300);
        }}>Load them</button>
      </div>
    </div></div>
  ) : null;

  const clearHash = () => history.replaceState(null, '', location.pathname);
  const restoreSheet = linkSetup && setup ? (
    <div class="sheet-bg"><div class="sheet small">
      <h2>Put your settings back?</h2>
      <p>This restore link holds the settings for <b>{linkSetup.profile.name || 'Claim Prep'}</b>: {linkSetup.accounts.length} account{linkSetup.accounts.length === 1 ? '' : 's'}, {linkSetup.projects.length} project{linkSetup.projects.length === 1 ? '' : 's'}, {linkSetup.rules.length} supplier rule{linkSetup.rules.length === 1 ? '' : 's'} and {linkSetup.trips.length} trip{linkSetup.trips.length === 1 ? '' : 's'}.</p>
      {setup.done && <p class="warn"><b>This replaces the settings on this phone.</b> Your receipts are kept.</p>}
      <div class="row">
        <button onClick={() => { setLinkSetup(null); clearHash(); }}>No</button>
        <button class="primary" onClick={() => {
          api.saveSetup(markBackedUp(linkSetup)); setLinkSetup(null); clearHash(); toast('Settings put back.');
        }}>Put them back</button>
      </div>
    </div></div>
  ) : null;

  if (!setup) return <div class="splash">Claim Prep</div>;
  if (!setup.done) return <><Welcome api={api} />{linkSheet}{restoreSheet}<Toaster /></>;

  const open = receipts.find(r => r.id === openId);
  const toCheck = receipts.filter(r => status(r, setup) === 'check').length;

  return (
    <div class="app">
      {open ? <ReceiptView api={api} r={open} onBack={() => history.back()} /> : (
        <>
          {tab === 'receipts' && <ReceiptsTab api={api} />}
          {tab === 'trips' && <TripsTab api={api} />}
          {tab === 'setup' && <SetupTab api={api} />}
          <nav class="tabs">
            <button class={tab === 'receipts' ? 'on' : ''} onClick={() => setTab('receipts')}>Receipts{toCheck ? <span class="dot">{toCheck}</span> : null}</button>
            <button class={tab === 'trips' ? 'on' : ''} onClick={() => setTab('trips')}>Trips</button>
            <button class={tab === 'setup' ? 'on' : ''} onClick={() => setTab('setup')}>Setup</button>
          </nav>
        </>
      )}
      {confirm && (
        <div class="sheet-bg"><div class="sheet small">
          <h2>Did the email go?</h2>
          <p>Mark this receipt as sent to Oracle. Its coding is remembered for this supplier next time.</p>
          <div class="row">
            <button onClick={() => setConfirm(null)}>Not yet</button>
            <button class="primary" onClick={() => {
              const r = { ...confirm, status: 'sent' as const, sentAt: new Date().toISOString() };
              put(r); api.saveSetup(learn(setup, r)); setConfirm(null); toast('Marked as sent.');
            }}>Yes, sent</button>
          </div>
        </div></div>
      )}
      {linkSheet}
      {restoreSheet}
      <Toaster />
    </div>
  );
}
