// Opens a codes link in a fresh browser and loads it. Usage: node e2e/link.mjs <app url> <csv file>
import { chromium, devices } from 'playwright';
import { readFileSync } from 'node:fs';
const [base, file] = process.argv.slice(2);
const csv = readFileSync(file, 'utf8').replace(/^﻿/, '');
const b64 = Buffer.from(csv, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const link = base + '#codes=' + b64;
console.log('link length', link.length);
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
const page = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(link);
await page.getByText('Load this list of codes?').waitFor();
console.log((await page.locator('.sheet').innerText()).split('\n').slice(0, 4).join(' | '));
await page.screenshot({ path: 'e2e/out/link.png' });
await page.getByRole('button', { name: 'Load them' }).click();
console.log('toast:', await page.locator('.toast').innerText());
console.log('address after:', page.url());
// Finish setup and look at the list in Setup.
await page.getByRole('button', { name: 'Set up' }).click();
await page.getByLabel('Your name').fill('T'); await page.getByLabel('University email').fill('t@st-andrews.ac.uk');
await page.getByRole('button', { name: 'Next' }).click();
console.log('accounts in setup:', await page.locator('.rows li').count());
console.log(errs.length ? errs : 'no page errors');
await browser.close();
