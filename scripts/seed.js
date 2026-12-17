import reports from './reports.json' with { type: 'json' };

const stages = new Map([[2,'In Progress'],[3,'Resolved'],[11,'In Progress'],[12,'Resolved']]);

// Go through the same validation and allocation code that handles real forms.
export async function seedDemo(base) {
  let added = 0;
  for (const [i, report] of reports.entries()) {
    const key = 'fieldsafe-demo-v1-' + (i + 1);
    const result = await fetch(base + '/api/reports', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ ...report, idempotency_key: key })
    });
    const data = await result.json();
    if (!result.ok) throw Error('Demo report ' + (i+1) + ': ' + JSON.stringify(data));
    if (data.duplicate) continue;
    added++;
    const status = stages.get(i + 1);
    if (status && data.status === 'Assigned') {
      const patch = await fetch(base + '/api/reports/' + data.id + '/status', {
        method:'PATCH', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({status,note:'Seeded demo lifecycle example'})
      });
      if (!patch.ok) throw Error(await patch.text());
      await patch.json();
    }
  }
  return added;
}

if (import.meta.main) {
  const url = 'http://127.0.0.1:' + (process.env.PORT || 5001);
  const health = await fetch(url+'/api/health');
  if (health.headers.get('x-fieldsafe-stack') !== 'MERN') throw Error('Start FieldSafe MERN first.');
  console.log('Demo reports added:', await seedDemo(url));
}
