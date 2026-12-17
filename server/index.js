import { scheduleExamples } from '../scripts/timeline.js';
import express from 'express';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { seedDemo } from '../scripts/seed.js';

export const demoUri = 'mongodb://127.0.0.1:27018/fieldsafe_demo';

export async function serve({mongoUri = demoUri, port = 5001, seed = false} = {}) {
  const api = await createApp({mongoUri});
  const site = express();
  site.disable('x-powered-by');
  site.use((_req,res,next) => {
    res.set('X-FieldSafe-Stack','MERN');
    next();
  });
  site.use(express.static(fileURLToPath(new URL('../dist/', import.meta.url))));
  site.use(api);
  const listener = site.listen(port,'127.0.0.1');
  const close = async () => {
    if (listener.listening) await new Promise(resolve => listener.close(resolve));
    await api.locals.connection.close();
  };
  try {
    await once(listener,'listening');
    const url = 'http://127.0.0.1:' + listener.address().port;
    if (seed) {
      console.log('Demo reports added:', await seedDemo(url));
      await scheduleExamples(api.locals.models.Report);
    }
    return {url, close, connection:api.locals.connection};
  } catch (error) {
    await close();
    throw error;
  }
}

if (import.meta.main) {
  const instance = await serve({
    mongoUri:process.env.MONGO_URI || demoUri,
    port:Number(process.env.PORT || 5001),
    seed:process.env.SEED_DEMO === '1'
  });
  console.log('FieldSafe MERN running at', instance.url);
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => instance.close());
}
