import {mkdtempSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const directory=mkdtempSync(join(tmpdir(),'mqv-archive-test-'));
process.env.MQV_DATABASE=join(directory,'test.sqlite');
process.env.MQV_NO_LISTEN='1';
copyFileSync('data/compassion-mqv.sqlite',process.env.MQV_DATABASE);
const {server,db}=await import('./server.mjs');
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
async function call(path,method='GET',body){const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()};}
try {
  const people=(await call('/api/beneficiaries')).data;
  const code=people[0].codigo_local;
  const original=(await call('/api/beneficiaries/'+code)).data;
  const events=db.prepare('SELECT * FROM event_students WHERE codigo_local=?').all(code);
  const progress=db.prepare('SELECT * FROM task_progress WHERE codigo_local=?').all(code);
  await call('/api/attendance/2099-02-01','POST',{presentes:[code]});
  await call('/api/attendance/2099-01-01','POST',{presentes:[]});
  assert.equal((await call(`/api/beneficiaries/${code}/archive`,'PUT',{archivado:'yes'})).status,400);
  assert.equal((await call(`/api/beneficiaries/${code}/archive`,'PUT',{archivado:true})).status,200);
  assert.equal((await call('/api/beneficiaries')).data.some(p=>p.codigo_local===code),false);
  assert.ok((await call('/api/beneficiaries?estado=archivado')).data.some(p=>p.codigo_local===code));
  const archived=(await call('/api/beneficiaries/'+code)).data;
  for(const key of Object.keys(original))if(!['archivado','updated_at'].includes(key))assert.deepEqual(archived[key],original[key]);
  assert.deepEqual(db.prepare('SELECT * FROM event_students WHERE codigo_local=?').all(code),events);
  assert.deepEqual(db.prepare('SELECT * FROM task_progress WHERE codigo_local=?').all(code),progress);
  assert.deepEqual((await call('/api/attendance/2099-02-01')).data.presentes,[code]);
  await call('/api/beneficiaries/'+code,'PUT',{observaciones_personales:original.observaciones_personales});
  assert.equal((await call('/api/beneficiaries/'+code)).data.archivado,1);
  assert.equal((await call('/api/attendance/2099-02-01','DELETE')).status,200);
  assert.equal((await call('/api/attendance/2099-02-01')).data.guardada,false);
  assert.equal((await call('/api/attendance/2099-01-01')).data.guardada,true);
  assert.equal((await call('/api/attendance/2099-02-01','DELETE')).status,404);
  assert.equal((await call(`/api/beneficiaries/${code}/archive`,'PUT',{archivado:false})).status,200);
  assert.equal((await call('/api/beneficiaries')).data.length,people.length);
  console.log('OK: archivado, reactivación, preservación del historial y eliminación de una sola lista.');
} finally {await new Promise(resolve=>server.close(resolve));db.close();}
