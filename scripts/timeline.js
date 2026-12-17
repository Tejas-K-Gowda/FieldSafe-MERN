import samples from './reports.json' with { type: 'json' };

// Only backdate the built-in examples. The existing IDs identify the import batch.
export async function scheduleExamples(Report) {
  for (const [i,sample] of samples.entries()) {
    const filter = { ...sample, idempotency_key:'fieldsafe-demo-v1-'+(i+1), demoTimeline:{$ne:1} };
    const row = await Report.collection.findOne(filter);
    if (!row) continue;
    const start = row.created_at.getTime() - ((24-i)*337 + (i*37)%91)*60000;
    const route = new Date(start + (8 + i*11%45)*1000);
    const fields = {created_at:new Date(start), demoTimeline:1, 'status_history.0.changed_at':new Date(start)};
    if (row.routed_at && (!row.handler_id || row.status_history[1]?.note === 'Dispatch decision')) {
      fields.routed_at = route;
    }
    for (const [index, entry] of row.status_history.entries()) {
      if (index===1 && entry.note==='Dispatch decision')
        fields['status_history.1.changed_at'] = route;
      if (entry.note==='Seeded demo lifecycle example')
        fields['status_history.'+index+'.changed_at'] = new Date(start+(35+i*6)*60000);
    }
    await Report.collection.updateOne({...filter,_id:row._id,status_history:row.status_history},{$set:fields});
  }
}
