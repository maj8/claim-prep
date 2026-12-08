import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankSetup } from '../src/lib/model';
import { decodeSetup, fingerprint, markBackedUp, needsBackup, restoreLink, setupCodeFromHash } from '../src/lib/backup';

const mine = () => {
  const s = blankSetup();
  s.done = true;
  s.profile = { ...s.profile, name: 'Mark James', email: 'maj8@st-andrews.ac.uk', cardLast4: '4536' };
  s.accounts = [{ id: 'a1', label: 'Y account', company: '10', costCentre: '10019', analysis: 'MJAMESYY', sof: 'NDRI' }];
  s.projects = [{ id: 'p1', label: 'EveryFish', number: '10000423', task: '1', expOrg: 'School of Biology (School-wide)', approver: 'maj8@st-andrews.ac.uk', costCentre: '10014', analysis: 'A0000000', sof: 'DOPS' }];
  s.rules = [{ id: 'r1', match: 'hologram', categoryId: 'telecom', charge: 'p:p1', description: 'SIM data', learned: true }];
  s.defaultCharge = 'a:a1';
  return s;
};

test('a restore link puts the whole setup back', async () => {
  const s = mine();
  const link = await restoreLink('https://maj8.github.io/claim-prep/#old', s);
  assert.match(link, /^https:\/\/maj8\.github\.io\/claim-prep\/#setup=z1\./);
  assert.ok(link.length < 2000, `link is ${link.length} characters`);
  const back = await decodeSetup(setupCodeFromHash(new URL(link).hash)!);
  assert.deepEqual(back.accounts, s.accounts);
  assert.deepEqual(back.projects, s.projects);
  assert.deepEqual(back.rules, s.rules);
  assert.equal(back.profile.email, s.profile.email);
  assert.equal(back.categories.length, s.categories.length);
  assert.equal(back.done, true);
});

test('changed types travel in the link', async () => {
  const s = mine();
  s.categories = [{ ...s.categories[0], name: 'Meals (mine)' }, ...s.categories.slice(1)];
  const back = await decodeSetup(setupCodeFromHash(new URL(await restoreLink('https://x.org/', s)).hash)!);
  assert.equal(back.categories[0].name, 'Meals (mine)');
});

test('a damaged link is refused', async () => {
  await assert.rejects(decodeSetup('z1.notreallygzip'));
  await assert.rejects(decodeSetup('q9.abc'));
});

test('backup reminder: on after a change, off after backing up, not for learnt rules or trips', () => {
  let s = mine();
  assert.equal(needsBackup(s), true);
  s = markBackedUp(s);
  assert.equal(needsBackup(s), false);
  s = { ...s, rules: [...s.rules, { id: 'r2', match: 'tesco', categoryId: 'meal', charge: '', description: '', learned: true }],
    trips: [{ id: 't', name: 'Brussels', start: '2026-11-22', end: '2026-11-27', charge: 'p:p1', note: '' }] };
  assert.equal(needsBackup(s), false);
  s = { ...s, accounts: [...s.accounts, { id: 'a2', label: 'MASTS', company: '10', costCentre: '10021', analysis: 'GENSPEYY', sof: '' }] };
  assert.equal(needsBackup(s), true);
  assert.notEqual(fingerprint(s), s.backedUp);
});

test('no reminder before setup or with no codes', () => {
  const s = blankSetup();
  assert.equal(needsBackup(s), false);
  assert.equal(needsBackup({ ...s, done: true }), false);
});
