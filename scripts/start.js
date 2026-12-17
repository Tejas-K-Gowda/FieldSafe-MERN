import { existsSync, watchFile, unwatchFile, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { serve } from '../server/index.js';
import { root, data, startDatabase } from './mongo.js';

const url = 'http://127.0.0.1:5001';
function show() {
  console.log('FieldSafe MERN running at ' + url);
  if (process.argv.includes('--open')) execFile('explorer.exe',[url],{windowsHide:true});
}

async function main() {
  const existing = await fetch(url+'/api/health', {signal:AbortSignal.timeout(1500)}).catch(()=>null);
  if (existing) {
    if (existing.ok && existing.headers.get('x-fieldsafe-stack') === 'MERN') return show();
    throw Error('Port 5001 is busy. Check the existing service.');
  }
  if (!existsSync(path.join(root,'dist/index.html'))) throw Error('Run npm run build before startup.');
  const stopDB = await startDatabase();
  let site;
  try {
    site = await serve({seed:true});
  } catch (err) {
    await stopDB();
    throw err;
  }
  const marker = path.join(data,'running');
  writeFileSync(marker, String(process.pid));
  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    unwatchFile(marker);
    if (existsSync(marker)) unlinkSync(marker);
    await site.close();
    await stopDB();
  }
  watchFile(marker,{interval:500}, current => { if (!current.nlink) void stop(); });
  for (const sig of ['SIGINT','SIGTERM']) process.once(sig,stop);
  show();
}
main().catch(err => {console.error(err);process.exitCode=1;});
