import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { setTimeout as delay } from 'node:timers/promises';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const data = path.join(root, '.data');
const dbPath = path.join(data, 'db');
const port = 27018;
const uri = 'mongodb://127.0.0.1:' + port + '/admin';
const normalize = dir => path.resolve(dir).toLowerCase();

async function localClient() {
  const client = new mongoose.mongo.MongoClient(uri, {serverSelectionTimeoutMS: 600, directConnection:true});
  try {
    await client.connect();
    const {parsed} = await client.db().command({getCmdLineOpts:1});
    if (!parsed.storage?.dbPath || normalize(parsed.storage.dbPath) !== normalize(dbPath)) {
      throw Error('Port 27018 is in use by a different MongoDB instance.');
    }
    return client;
  } catch (error) {
    await client.close();
    if (error.name !== 'MongoServerSelectionError') throw error;
    return null;
  }
}

export async function startDatabase() {
  const active = await localClient();
  if (active) {
    await active.close();
    return async () => {};
  }
  const runtime = path.join(root,'.runtime');
  const exe = existsSync(runtime) && readdirSync(runtime)
    .map(folder => path.join(runtime,folder,'bin','mongod.exe')).find(file => existsSync(file));
  if (!exe) throw Error('MongoDB Community is missing. See README.md for Windows setup.');
  mkdirSync(dbPath, {recursive:true});
  const child = spawn(exe, ['--dbpath',dbPath,'--bind_ip','127.0.0.1','--port',String(port),
    '--logpath',path.join(data,'mongodb.log'),'--logappend','--wiredTigerCacheSizeGB','0.25'],
    {windowsHide:true,stdio:'ignore'});
  let failure;
  child.on('error',error => {failure=error;});
  for (let i=0;i<60;i++) {
    if (failure) throw failure;
    if (child.exitCode !== null) throw Error('MongoDB stopped early. See .data/mongodb.log.');
    await delay(200);
    const client = await localClient();
    if (!client) continue;
    await client.close();
    console.log('Local MongoDB ready on port',port);
    return async () => {
      if (child.exitCode !== null) return;
      const db = await localClient();
      if (!db) return;
      try {
        const {pid} = await db.db().command({serverStatus:1});
        if (pid === child.pid) await db.db().command({shutdown:1,timeoutSecs:3});
      } catch (err) {
        // MongoDB normally closes the command connection during shutdown.
        if (err.name !== 'MongoNetworkError') throw err;
      } finally { await db.close(); }
    };
  }
  child.unref();
  throw Error('MongoDB startup timed out. Check .data/mongodb.log.');
}
