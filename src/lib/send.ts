// Getting the receipt into an email to Oracle. A web app cannot fill in the "To" line of an email that
// carries an attachment, so: Oracle's address is copied first, then the phone's share sheet opens with the
// receipt, the subject and the coding; you pick Outlook and paste the address.
import type { Receipt, SendMode, Setup } from './model';
import { attachmentName, buildEmail } from './oracle';
import { getFile } from './store';
import { download } from './io';

export async function copyText(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

export type SendResult = 'shared' | 'mailto' | 'cancelled';

export async function sendReceipt(r: Receipt, s: Setup, mode: SendMode = s.profile.sendMode || 'email'): Promise<SendResult> {
  const blob = await getFile(r.id);
  if (!blob) throw new Error('The receipt file is missing on this phone.');
  const { to, subject, body } = buildEmail(r, s);
  const file = new File([blob], attachmentName(r), { type: r.mime || blob.type });
  if (mode === 'email') return openEmail(file, to, subject, body);
  await copyText(to);
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: subject, text: `${subject}\n\n${body}` });
      return 'shared';
    } catch (e: any) {
      if (e?.name === 'AbortError') return 'cancelled';
      // Some phones refuse text alongside files: try the file and subject only.
      try { await navigator.share({ files: [file], title: subject }); return 'shared'; }
      catch (e2: any) { if (e2?.name === 'AbortError') return 'cancelled'; }
    }
  }
  // Computers and older phones: as the email way.
  return openEmail(file, to, subject, body);
}

/** Save the receipt to the phone, then open an email to Oracle with the subject and coding filled in. */
function openEmail(file: File, to: string, subject: string, body: string): SendResult {
  download(file.name, file);
  const note = `\n\n(Receipt to attach: ${file.name}, saved in Downloads.)`;
  setTimeout(() => { location.href = mailtoUrl(to, subject, body + note); }, 1500);   // let the download finish being set up first
  return 'mailto';
}

export function mailtoUrl(to: string, subject: string, body: string): string {
  // Phones' mail apps want %20 (not +) and CRLF line ends.
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}`;
}
