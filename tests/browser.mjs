import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { serve } from '../server/index.js';
import { seedDemo } from '../scripts/seed.js';

const database = 'fieldsafe_ui_' + randomUUID().replaceAll('-', '');
const mongoUri = 'mongodb://127.0.0.1:27018/' + database;
let site = await serve({ mongoUri, port: 0, seed: true });
let browser;

try {
  const { url } = site;
  assert.equal(await seedDemo(url), 0);
  const before = await (await fetch(url + '/api/dashboard/stats')).json();
  assert.deepEqual(before, {total:24, assigned:17, pending:2, in_progress:2, resolved:2, queued:2, rejected:1});
  browser = await chromium.launch({ channel:'msedge', headless:true });
  const page = await browser.newPage({viewport:{width:1250,height:760}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.goto(url);
  const nav = view => page.click('[data-view="'+view+'"]');
  await nav('dashboard');
  await page.waitForSelector('#reports-table .report-open');
  await page.click('#panel-toggle');
  const filtered=page.waitForResponse(r=>r.url().includes('status=Rejected')); await page.selectOption('#status-filter','Rejected'); await filtered;
  await page.locator('#reports-table td').filter({hasText:'Not classified'}).waitFor();
  assert.equal(await page.locator('#reports-table .report-open').count(),1);
  await nav('submit');
  for (const [key,value] of Object.entries({
    reporter_name:'Demo Inspector', reporter_email:'demo@example.gov', inspector_id:'INSAB1234',
    violation_code:'V01-CRITICAL', pin_code:'560001', description:'Contamination detected in food storage.'
  })) await page.fill('#report-form [name='+key+']',value);
  await page.selectOption('[name=urgency]','Critical');
  const posted = page.waitForResponse(r=>r.url().endsWith('/api/reports') && r.request().method()==='POST');
  await page.click('#report-form [type=submit]');
  const d = await (await posted).json();
  assert.equal(d.priority,1);
  assert.equal(d.zone_key,'Z5');
  assert.equal(d.status,'Assigned');
  await page.waitForSelector('#submission-result .result-id');
  assert.match(await page.innerText('#submission-result'),/P1/);
  await nav('handler');
  const selector = 'select[data-report="'+d.id+'"]';
  for (const status of ['In Progress','Resolved']) {
    const patched = page.waitForResponse(r=>r.url().endsWith(d.id+'/status'));
    await page.selectOption(selector,{label:status});
    assert.equal((await (await patched).json()).status,status);
    if (status==='In Progress') await page.waitForSelector(selector+'[data-status="In Progress"]');
    else await page.waitForSelector(selector,{state:'detached'});
  }
  await page.reload();
  await nav('dashboard');
  const searchResponse = page.waitForResponse(r=>r.url().includes('search='+d.id));
  await page.fill('#report-search',d.id);
  await searchResponse;
  await page.click('#reports-table [data-report="'+d.id+'"]');
  await page.waitForSelector('.history-list li');
  const history = await page.locator('.history-list strong').allTextContents();
  assert.deepEqual(history,['Pending','Assigned','In Progress','Resolved']);
  console.log('Saved history',history);
  for (const fmt of ['json','csv']) {
    const done = page.waitForEvent('download');
    await page.click('#report-'+fmt);
    const dl = await done;
    const file = await readFile(await dl.path(),'utf8');
    assert(file.includes(d.id));
    if(fmt==='json') assert.equal(JSON.parse(file).status,'Resolved');
  }
  // Capture the printable document without opening an OS print dialog.
  await page.evaluate(() => {
    const open = window.open.bind(window);
    window.open = (...args) => {
      const popup = open(...args);
      popup.print = () => { popup.document.body.dataset.printed = 'yes'; };
      return popup;
    };
  });
  const opened = page.waitForEvent('popup');
  await page.click('#report-pdf');
  const print = await opened;
  await print.waitForSelector('body[data-printed=yes]');
  assert((await print.innerText('body')).includes(d.id));
  // Keep the popup alive until Edge returns the PDF bytes to the test.
  await print.evaluate(() => { window.onafterprint = null; });
  const pdf = await print.pdf({format:"A4"});
  assert.equal(pdf.subarray(0,4).toString(),"%PDF");
  assert(pdf.length > 1000);
  await print.close();
  await page.click('#close-report-dialog');
  await nav('routing');
  await page.waitForSelector('#routing-grid > *');
  assert.equal(await page.locator('#routing-grid > *').count(),6);
  await nav('analytics');
  await page.waitForSelector('#category-chart > *');
  console.log('Verified downloads, printable PDF, routing and analytics');
  await page.setViewportSize({width:390,height:844});
  for (const view of ['submit','dashboard','handler','routing','analytics']) {
    await nav(view);
    await page.waitForTimeout(350);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390,view);
  }
  assert.deepEqual(errors,[]);
  await site.close();
  site = await serve({ mongoUri, port:0, seed:true });
  const persisted = await (await fetch(site.url + '/api/reports/'+d.id)).json();
  assert.equal(persisted.status, 'Resolved');
  assert.equal(await site.connection.models.Report.countDocuments(),25);
  console.log('Mobile widths and case persistence after server restart passed');
} finally {
  await browser?.close();
  if (site.connection.name === database && site.connection.readyState===1) await site.connection.dropDatabase();
  await site.close();
}
