// Importación única: crea el evento "prayers" (tipo oraciones) con los alumnos activos y carga las oraciones transcritas.
// Uso: node import-oraciones.mjs ~/Downloads/oraciones-mqv
import {readFileSync,readdirSync,copyFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const folder=process.argv[2];
if(!folder||!existsSync(join(folder,'Clasificacion.md')))throw new Error('Indica la carpeta de oraciones con Clasificacion.md');
const database=process.env.MQV_DATABASE||'data/compassion-mqv.sqlite';
const backup=database.replace(/\.sqlite$/,'.before-oraciones-20261126.sqlite');
if(!existsSync(backup))copyFileSync(database,backup);
process.env.MQV_NO_LISTEN='1';
const {server,db}=await import('./server.mjs');
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}`;
async function call(path,method='GET',body){const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw new Error(`${method} ${path}: ${data.error}`);return data;}
const codes={'Anelyz':'EC042400651','Beckan Bedoya':'EC042400859','Dalith':'EC042400668','Emily Umaquinga':'EC042400662','Fernanda':'EC042400645','Jhoselyn':'EC042400824','Jimmy':'EC042400736','Joel':'EC042400847','Leonel':'EC042400771','Maite Bedoya':'EC042400656','Odalis':'EC042400860','Pinto':'EC042400657','Priscila Quishpe':'EC042400655','Robinson':'EC042400649','Samy Lanchimba':'EC042400874','Saray':'EC042400646','Saul':'EC042400643'};
const clean=t=>t.replace(/\*\*/g,'').replace(/(^|\s)\*([^*]+)\*/g,'$1$2').trim();
const mark=v=>({'✓':1,'½':0.5,'✗':0})[v]??'';
const num=v=>{const t=clean(v).replace(',','.');return t===''||t==='—'?'':Number(t);};
function section(text,title){const start=text.indexOf('## '+title);if(start<0)return '';const rest=text.slice(start).split('\n').slice(1).join('\n');const end=rest.search(/^(## |---)/m);return end<0?rest:rest.slice(0,end);}
const prayer=block=>block.split('\n').filter(l=>l.startsWith('>')).map(l=>l.replace(/^>\s?/,'')).join('\n').trim();
const note=block=>{const v=(block.match(/Nota escrita en la hoja:\*\*\s*(.*)/)||[])[1]?.trim()||'';return v==='—'?'':v;};
try{
  if(db.prepare('SELECT id FROM events').all().some(r=>db.prepare('SELECT nombre FROM events WHERE id=?').get(r.id).nombre.trim().toLowerCase()==='prayers'))throw new Error('Ya existe un evento "prayers"; no se importa de nuevo.');
  const summary=readFileSync(join(folder,'Clasificacion.md'),'utf8');
  const scores=new Map();
  for(const line of section(summary,'Detalle').split('\n').filter(l=>l.startsWith('|')).slice(2)){
    const c=line.split('|').slice(1,-1).map(x=>x.trim());
    const [ia,ic,it,is]=c[1].split(/\s+/).map(mark),[ca,cc,ct,cs]=c[6]==='—'?['','','','']:c[6].split(/\s+/).map(mark);
    scores.set(c[0],{ini_a:ia,ini_c:ic,ini_t:it,ini_s:is,ini_orden:num(c[2]),ini_coherencia:num(c[3]),cor_a:ca,cor_c:cc,cor_t:ct,cor_s:cs,total_correccion:num(c[7]),comentario:clean(c[8]),esperado:{total:num(c[4]),categoria:clean(c[5]).replace(/^\S+\s/,'')}});
  }
  const table=block=>block.split('\n').map(l=>l.startsWith('|')?(/^\|[-\s|]+\|$/.test(l)||l.includes('| Criterio |')?null:'• '+l.split('|').slice(1,-1).map(x=>clean(x)).join(' · ')):clean(l)).filter(l=>l!==null).join('\n');
  const notas=['RÚBRICA',table(section(summary,'Rúbrica')).trim(),'PATRONES DEL GRUPO (oración inicial)',clean(section(summary,'Patrones del grupo')).trim(),'QUÉ HACER CON CADA GRUPO',clean(section(summary,'Qué hacer con cada grupo')).trim()].join('\n\n');
  const active=await call('/api/beneficiaries');
  const event=await call('/api/events','POST',{nombre:'prayers',notas,fecha:'2026-11-26',tipo:'oraciones',alumnos:active.map(r=>r.codigo_local)});
  const visitors=[],problems=[];let imported=0;
  for(const file of readdirSync(folder).filter(f=>f.endsWith('.md')&&f!=='Clasificacion.md').sort()){
    const name=file.slice(0,-3),code=codes[name];
    if(!code){visitors.push(name);continue;}
    const text=readFileSync(join(folder,file),'utf8'),score=scores.get(name);
    // En Saul.md los títulos están invertidos respecto a su observación y a Clasificacion.md (inicial = "todo poderoso", la de arriba).
    const [first,second]=name==='Saul'?[section(text,'Oración 2'),section(text,'Oración 1')]:[section(text,'Oración 1'),section(text,'Oración 2')];
    if(!score)throw new Error('Sin clasificación: '+name);
    const {esperado,...values}=score;
    await call(`/api/events/${event.id}/students/${code}`,'PUT',{oracion_inicial:prayer(first),nota_hoja_inicial:note(first),oracion_correccion:prayer(second),nota_hoja_correccion:note(second),observaciones:clean(section(text,'Observaciones')),...values});
    const saved=db.prepare('SELECT datos FROM event_students WHERE event_id=? AND codigo_local=?').get(event.id,code);
    const datos=JSON.parse(saved.datos);
    if(datos.total_inicial!==esperado.total||datos.categoria!==esperado.categoria)problems.push(`${name}: calculado ${datos.total_inicial} ${datos.categoria}, esperado ${esperado.total} ${esperado.categoria}`);
    imported++;
  }
  console.log(`Evento "prayers" creado (id ${event.id}) con ${active.length} alumnos activos. Oraciones importadas: ${imported}. Visitantes omitidos: ${visitors.join(', ')||'ninguno'}.`);
  if(problems.length)console.log('DIFERENCIAS con Clasificacion.md:\n'+problems.join('\n'));
  console.log('Copia previa: '+backup);
}finally{await new Promise(resolve=>server.close(resolve));db.close();}
