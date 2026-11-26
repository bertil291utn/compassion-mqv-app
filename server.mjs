import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, 'public');
const databaseDir = join(root, 'data');
const databasePath = process.env.MQV_DATABASE || join(databaseDir, 'compassion-mqv.sqlite');
const seedPath = process.env.MQV_SEED_CSV || resolve(root, '..', '..', 'Downloads', 'compassion-mqv-base-datos-corregido.csv');
const port = Number(process.env.PORT || 4173);

mkdirSync(databaseDir, { recursive: true });
const db = new DatabaseSync(databasePath);
db.exec(`
  CREATE TABLE IF NOT EXISTS beneficiaries (
    codigo_local TEXT PRIMARY KEY,
    nombre_beneficiario TEXT NOT NULL,
    nivel TEXT,
    genero TEXT,
    fecha_nacimiento TEXT,
    edad INTEGER,
    sede TEXT,
    institucion_educativa TEXT,
    telefono_beneficiario TEXT,
    representante_nombre TEXT,
    telefono_representante TEXT,
    gps_latitud REAL,
    gps_longitud REAL,
    apoyo_escolar_usd REAL NOT NULL DEFAULT 0,
    pago_10_por_ciento TEXT NOT NULL DEFAULT 'No',
    libreta_entregada TEXT NOT NULL DEFAULT 'No',
    carta_por_hacer TEXT NOT NULL DEFAULT 'No',
    contraparte_requerida_usd REAL NOT NULL DEFAULT 0,
    contraparte_pagada REAL NOT NULL DEFAULT 0,
    ticket_retirado TEXT NOT NULL DEFAULT 'No',
    ticket_fecha_retiro TEXT,
    zapatos_incluidos TEXT NOT NULL DEFAULT 'No',
    lista_utiles_incluida TEXT NOT NULL DEFAULT 'No',
    talla_zapato TEXT,
    tipo_zapato TEXT,
    modelo_zapato TEXT,
    zapatos_retirados TEXT NOT NULL DEFAULT 'No',
    zapatos_receptor TEXT,
    zapatos_fecha_retiro TEXT,
    observaciones TEXT,
    estado_revision TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

// Mantiene compatibles las bases ya creadas antes de añadir los datos de contacto y GPS.
const beneficiaryColumns = new Set(db.prepare('PRAGMA table_info(beneficiaries)').all().map((column) => column.name));
for (const [column, type] of [
  ['genero', 'TEXT'], ['fecha_nacimiento', 'TEXT'], ['edad', 'INTEGER'], ['sede', 'TEXT'],
  ['institucion_educativa', 'TEXT'], ['telefono_beneficiario', 'TEXT'],
  ['representante_nombre', 'TEXT'], ['telefono_representante', 'TEXT'],
  ['gps_latitud', 'REAL'], ['gps_longitud', 'REAL'], ['foto', 'TEXT'], ['lugar_vivienda', 'TEXT'], ['observaciones_personales', 'TEXT'], ['archivado', 'INTEGER NOT NULL DEFAULT 0']
]) {
  if (!beneficiaryColumns.has(column)) db.exec(`ALTER TABLE beneficiaries ADD COLUMN ${column} ${type}`);
}
db.exec("UPDATE beneficiaries SET lugar_vivienda = sede WHERE lugar_vivienda IS NULL");
function currentAge(birth) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth || '')) return null;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const age = Number(today.slice(0, 4)) - Number(birth.slice(0, 4)) - (today.slice(5) < birth.slice(5) ? 1 : 0);
  return age >= 0 ? age : null;
}
function present(row) { return row ? { ...row, edad: currentAge(row.fecha_nacimiento) } : row; }
const refreshAge = db.prepare('UPDATE beneficiaries SET edad = ? WHERE codigo_local = ?');
for (const row of db.prepare('SELECT codigo_local, fecha_nacimiento FROM beneficiaries').all()) refreshAge.run(currentAge(row.fecha_nacimiento), row.codigo_local);

db.exec(`
  CREATE TABLE IF NOT EXISTS letter_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    nombre TEXT NOT NULL,
    contenido TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const fields = [
  'codigo_local', 'nombre_beneficiario', 'nivel', 'genero', 'fecha_nacimiento', 'edad', 'sede', 'lugar_vivienda', 'foto',
  'institucion_educativa', 'telefono_beneficiario', 'representante_nombre', 'telefono_representante',
  'gps_latitud', 'gps_longitud', 'observaciones_personales', 'apoyo_escolar_usd',
  'pago_10_por_ciento', 'libreta_entregada', 'carta_por_hacer',
  'contraparte_requerida_usd', 'contraparte_pagada', 'ticket_retirado',
  'ticket_fecha_retiro', 'zapatos_incluidos', 'lista_utiles_incluida',
  'talla_zapato', 'tipo_zapato', 'modelo_zapato', 'zapatos_retirados',
  'zapatos_receptor', 'zapatos_fecha_retiro', 'observaciones', 'estado_revision'
];
const yesNoFields = new Set([
  'pago_10_por_ciento', 'libreta_entregada', 'carta_por_hacer', 'ticket_retirado',
  'zapatos_incluidos', 'lista_utiles_incluida', 'zapatos_retirados'
]);
const moneyFields = new Set(['apoyo_escolar_usd', 'contraparte_requerida_usd', 'contraparte_pagada']);
const coordinateFields = new Set(['gps_latitud', 'gps_longitud']);

function parseCsvLine(line) {
  const values = []; let value = ''; let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') { value += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === ';' && !quoted) { values.push(value); value = ''; }
    else value += char;
  }
  values.push(value);
  return values;
}

function normalizeYesNo(value) {
  return String(value ?? '').trim().toLowerCase().replace('í', 'i') === 'si' ? 'Si' : 'No';
}

function normalizeType(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return '';
  if (text === 'causla') return 'Casual';
  if (text === 'casual') return 'Casual';
  if (text === 'deportivo') return 'Deportivo';
  return String(value).trim();
}

function normalizeSearchText(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function normalizeRecord(input) {
  const record = {};
  for (const field of fields) {
    let value = input[field] ?? '';
    if (yesNoFields.has(field)) value = normalizeYesNo(value);
    else if (moneyFields.has(field)) {
      const parsed = Number(value);
      value = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    } else if (coordinateFields.has(field)) {
      const parsed = Number(value);
      const limit = field === 'gps_latitud' ? 90 : 180;
      if (value === '' || value === null) value = null;
      else if (!Number.isFinite(parsed) || Math.abs(parsed) > limit) throw new Error('Coordenada GPS fuera de rango');
      else value = parsed;
    } else if (field === 'edad') {
      const parsed = Number.parseInt(value, 10);
      value = Number.isFinite(parsed) ? parsed : '';
    } else if (field === 'tipo_zapato') value = normalizeType(value);
    else value = String(value).trim();
    record[field] = value;
  }
  record.edad = currentAge(record.fecha_nacimiento);
  if (record.foto && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(record.foto)) {
    let photoUrl;
    try { photoUrl = new URL(record.foto); } catch { throw new Error('URL de foto no válida'); }
    if (!['https:', 'http:'].includes(photoUrl.protocol) || photoUrl.username || photoUrl.password) throw new Error('Usa una URL de imagen HTTP o HTTPS sin credenciales');
    record.foto = photoUrl.href;
  }
  return record;
}

function seedDatabase() {
  const count = db.prepare('SELECT COUNT(*) AS count FROM beneficiaries').get().count;
  if (count > 0) return;
  if (!existsSync(seedPath)) throw new Error(`No se encontró el CSV inicial: ${seedPath}`);
  const lines = readFileSync(seedPath, 'utf8').trim().split(/\r?\n/);
  const header = parseCsvLine(lines.shift());
  const insert = db.prepare(`INSERT INTO beneficiaries (${fields.join(', ')}) VALUES (${fields.map((field) => `:${field}`).join(', ')})`);
  db.exec('BEGIN');
  try {
    for (const line of lines) {
      const row = parseCsvLine(line);
      const raw = Object.fromEntries(header.map((field, index) => [field, row[index] ?? '']));
      insert.run(normalizeRecord(raw));
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
seedDatabase();

const eventFields = fields.slice(fields.indexOf('apoyo_escolar_usd'));
db.exec(`CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, notas TEXT, fecha_creacion TEXT, fecha_estimada INTEGER, estado TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS event_students (event_id INTEGER NOT NULL, codigo_local TEXT NOT NULL, datos TEXT NOT NULL, PRIMARY KEY(event_id,codigo_local));
CREATE TABLE IF NOT EXISTS attendance (fecha TEXT PRIMARY KEY, presentes TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
if (!db.prepare('SELECT id FROM events WHERE id=1').get()) {
  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO events VALUES (1,?,?,?,?,?)').run('Inicio período escolar 2026-2027','Entrega de zapatos','2026-09-01',1,'archivado');
    const insert = db.prepare('INSERT INTO event_students(event_id,codigo_local,datos) VALUES (1,?,?)');
    for (const row of db.prepare('SELECT * FROM beneficiaries').all()) insert.run(row.codigo_local,JSON.stringify(Object.fromEntries(eventFields.map(f=>[f,row[f]]))));
    db.exec('COMMIT');
  } catch(error) { db.exec('ROLLBACK'); throw error; }
}

// Legacy observations belong to the school event. Preserve distinct profile edits.
const noteMigration=db.prepare('UPDATE beneficiaries SET observaciones_personales=? WHERE codigo_local=?');
for(const row of db.prepare(`SELECT b.codigo_local,b.observaciones,e.datos FROM beneficiaries b LEFT JOIN event_students e ON e.codigo_local=b.codigo_local AND e.event_id=1 WHERE b.observaciones_personales IS NULL`).all()) {
  const eventNote=row.datos ? JSON.parse(row.datos).observaciones : undefined;
  noteMigration.run(row.observaciones===eventNote ? '' : (row.observaciones||''),row.codigo_local);
}

if(!db.prepare('PRAGMA table_info(event_students)').all().some(c=>c.name==='activo'))db.exec('ALTER TABLE event_students ADD COLUMN activo INTEGER NOT NULL DEFAULT 1');
db.exec(`CREATE TABLE IF NOT EXISTS event_tasks(id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, nombre TEXT NOT NULL, UNIQUE(event_id,nombre));
CREATE TABLE IF NOT EXISTS task_progress(task_id INTEGER NOT NULL,codigo_local TEXT NOT NULL,realizada INTEGER NOT NULL DEFAULT 0,fecha TEXT,PRIMARY KEY(task_id,codigo_local));`);
const lifeEvent=db.prepare('SELECT id FROM events').all().find(r=>normalizeSearchText(db.prepare('SELECT nombre FROM events WHERE id=?').get(r.id).nombre).replace(/\s/g,'')==='habilidadesparalavida');
if(lifeEvent)db.prepare('INSERT OR IGNORE INTO event_tasks(event_id,nombre) VALUES (?,?)').run(lifeEvent.id,'Encuesta de línea base');

// Los eventos de tipo "cartas" registran un tipo de carta por participante, tomado de este catálogo.
if(!db.prepare('PRAGMA table_info(events)').all().some(c=>c.name==='tipo'))db.exec("ALTER TABLE events ADD COLUMN tipo TEXT NOT NULL DEFAULT 'general'");
db.exec('CREATE TABLE IF NOT EXISTS letter_types(clave TEXT PRIMARY KEY, nombre TEXT NOT NULL, orden INTEGER NOT NULL)');
const letterTypeInsert=db.prepare('INSERT OR IGNORE INTO letter_types VALUES (?,?,?)');
[['programada','Programada'],['respuesta','Respuesta'],['salida','Salida'],['regalo_grande','Regalo grande'],['regalo_pequeno','Regalo pequeño']].forEach(([clave,nombre],i)=>letterTypeInsert.run(clave,nombre,i+1));
for(const row of db.prepare('SELECT id,nombre FROM events').all())if(normalizeSearchText(row.nombre).replace(/\s/g,'')==='cartas13noviembre')db.prepare("UPDATE events SET tipo='cartas' WHERE id=?").run(row.id);
const eventTypes=['general','cartas','oraciones'];
// Eventos de oraciones: texto de cada oración y puntajes ACTS. El total inicial y la categoría se calculan aquí.
const prayerTextFields=['oracion_inicial','oracion_correccion','nota_hoja_inicial','nota_hoja_correccion','comentario'];
const prayerScoreFields={ini_a:1,ini_c:1,ini_t:1,ini_s:1,ini_orden:0.5,ini_coherencia:0.5,cor_a:1,cor_c:1,cor_t:1,cor_s:1,total_correccion:5};
const prayerInitialParts=['ini_a','ini_c','ini_t','ini_s','ini_orden','ini_coherencia'];
function prayerData(previous,body){
  const datos={};
  for(const f of prayerTextFields)datos[f]=String(body[f]??previous[f]??'').trim();
  for(const [f,max] of Object.entries(prayerScoreFields)){
    const raw=String(body[f]??previous[f]??'').trim().replace(',','.');
    if(raw===''){datos[f]='';continue;}
    const n=Number(raw);
    if(!Number.isFinite(n)||n<0||n>max||Math.round(n*4)!==n*4)throw Object.assign(new Error('Puntaje fuera de rango: '+f),{status:400});
    datos[f]=n;
  }
  const scored=prayerInitialParts.filter(f=>datos[f]!=='');
  datos.total_inicial=scored.length?prayerInitialParts.reduce((n,f)=>n+Number(datos[f]||0),0):'';
  datos.categoria=datos.total_inicial===''?'':datos.total_inicial>=4?'Saben':datos.total_inicial>=2.5?'A medias':'No saben';
  return datos;
}
// Cada evento de cartas lleva una tarea para marcar qué cartas están completas.
const letterTaskName='Carta completada';
const ensureLetterTask=id=>db.prepare('INSERT OR IGNORE INTO event_tasks(event_id,nombre) VALUES (?,?)').run(id,letterTaskName);
for(const row of db.prepare("SELECT id FROM events WHERE tipo='cartas'").all())ensureLetterTask(row.id);

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

function readJson(request) {
  return new Promise((resolvePromise, reject) => {
    let raw = '';
    request.on('data', (chunk) => { raw += chunk; if (raw.length > 1_000_000) request.destroy(); });
    request.on('end', () => { try { resolvePromise(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('JSON inválido')); } });
    request.on('error', reject);
  });
}

function escapeCsv(value) {
  const text = String(value ?? '');
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function currentLocalDateTime() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now - offset).toISOString().slice(0, 16);
}

function deliveryChecklist(record) {
  return {
    carta_por_hacer: record.carta_por_hacer,
    pago_10_por_ciento: record.pago_10_por_ciento,
    libreta_entregada: record.libreta_entregada,
    contraparte_requerida_usd: record.contraparte_requerida_usd,
    contraparte_pagada: record.contraparte_pagada
  };
}

function schoolRecords() {
  return db.prepare(`SELECT b.*, e.datos AS event_data FROM beneficiaries b
    LEFT JOIN event_students e ON e.codigo_local=b.codigo_local AND e.event_id=1
    ORDER BY b.codigo_local`).all().map(({event_data,...row})=>({
      ...row, ...(event_data ? JSON.parse(event_data) : {})
    }));
}

const contentTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8' };
const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (pathname === '/api/events' && request.method === 'GET') return json(response,200,db.prepare('SELECT *, (SELECT COUNT(*) FROM event_students WHERE event_id=events.id AND activo=1) AS participantes FROM events ORDER BY fecha_creacion DESC, id DESC').all());
    if (pathname === '/api/letter-types' && request.method === 'GET') return json(response,200,db.prepare('SELECT * FROM letter_types ORDER BY orden').all());
    const taskMatch=pathname.match(/^\/api\/events\/(\d+)\/tasks\/(\d+)\/students\/([^/]+)$/);
    if(taskMatch && request.method==='PUT'){
      const [,eventId,taskId,code]=taskMatch;
      const event=db.prepare('SELECT * FROM events WHERE id=?').get(eventId);
      if(!event)return json(response,404,{error:'Evento no encontrado'});
      if(event.estado!=='activo')return json(response,409,{error:'El evento está archivado'});
      if(!db.prepare('SELECT id FROM event_tasks WHERE id=? AND event_id=?').get(taskId,eventId)||!db.prepare('SELECT codigo_local FROM event_students WHERE event_id=? AND codigo_local=? AND activo=1').get(eventId,code))return json(response,404,{error:'Tarea o participante no encontrado'});
      const body=await readJson(request);if(typeof body.realizada!=='boolean')return json(response,400,{error:'Estado de tarea inválido'});
      db.prepare('INSERT INTO task_progress VALUES (?,?,?,?) ON CONFLICT(task_id,codigo_local) DO UPDATE SET realizada=excluded.realizada,fecha=excluded.fecha').run(taskId,code,body.realizada?1:0,body.realizada?new Date().toISOString():null);
      return json(response,200,{ok:true});
    }
    if (pathname === '/api/events' && request.method === 'POST') {
      const body=await readJson(request);
      const codes=Array.isArray(body.alumnos)?[...new Set(body.alumnos)]:[];
      const valid=new Set(db.prepare('SELECT codigo_local FROM beneficiaries').all().map(r=>r.codigo_local));
      const date=String(body.fecha||'');
      if(!String(body.nombre||'').trim()||!codes.length||codes.some(c=>!valid.has(c))||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date) return json(response,400,{error:'Completa nombre, fecha válida y al menos un alumno.'});
      const type=body.tipo??'general';
      if(!eventTypes.includes(type))return json(response,400,{error:'Tipo de evento inválido'});
      db.exec('BEGIN');
      try {
        const result=db.prepare('INSERT INTO events(nombre,notas,fecha_creacion,fecha_estimada,estado,tipo) VALUES (?,?,?,0,\'activo\',?)').run(String(body.nombre).trim(),String(body.notas||'').trim(),date,type);
        const id=Number(result.lastInsertRowid);
        for(const code of codes)db.prepare('INSERT INTO event_students(event_id,codigo_local,datos) VALUES (?,?,?)').run(id,code,JSON.stringify({observaciones:''}));
        if(type==='cartas')ensureLetterTask(id);
        db.exec('COMMIT');return json(response,201,{id});
      }catch(error){db.exec('ROLLBACK');throw error;}
    }
    const eventMatch = pathname.match(/^\/api\/events\/(\d+)(?:\/students\/([^/]+))?$/);
    if (eventMatch) {
      const event = db.prepare('SELECT * FROM events WHERE id=?').get(eventMatch[1]);
      if (!event) return json(response,404,{error:'Evento no encontrado'});
      if (request.method==='GET') return json(response,200,{...event,tareas:db.prepare('SELECT * FROM event_tasks WHERE event_id=?').all(event.id).map(t=>({...t,progreso:db.prepare('SELECT * FROM task_progress WHERE task_id=?').all(t.id)})),alumnos:db.prepare('SELECT e.codigo_local,b.nombre_beneficiario,e.datos FROM event_students e JOIN beneficiaries b ON b.codigo_local=e.codigo_local WHERE event_id=? AND e.activo=1 ORDER BY e.codigo_local').all(event.id).map(r=>({...r,datos:JSON.parse(r.datos)}))});
      if (request.method==='PUT') {
        const body=await readJson(request);
        if (!eventMatch[2]) {
          if('nombre' in body || 'notas' in body || 'alumnos' in body){
            if(event.estado!=='activo')return json(response,409,{error:'Reactiva el evento para editarlo'});
            const codes=Array.isArray(body.alumnos)?[...new Set(body.alumnos)]:null;
            const valid=new Set(db.prepare('SELECT codigo_local FROM beneficiaries').all().map(r=>r.codigo_local));
            const name=String(body.nombre??event.nombre).trim();
            const type=body.tipo??event.tipo;
            if(!name||name.length>200||!codes||codes.some(c=>!valid.has(c))||!eventTypes.includes(type))return json(response,400,{error:'Revisa el título, el tipo y la selección de participantes'});
            db.exec('BEGIN');try{
              db.prepare('UPDATE events SET nombre=?,notas=?,tipo=? WHERE id=?').run(name,String(body.notas??event.notas),type,event.id);
              if(type==='cartas')ensureLetterTask(event.id);
              db.prepare('UPDATE event_students SET activo=0 WHERE event_id=?').run(event.id);
              for(const code of codes)db.prepare('INSERT INTO event_students(event_id,codigo_local,datos,activo) VALUES (?,?,?,1) ON CONFLICT(event_id,codigo_local) DO UPDATE SET activo=1').run(event.id,code,JSON.stringify({observaciones:''}));
              db.exec('COMMIT');return json(response,200,{ok:true});
            }catch(error){db.exec('ROLLBACK');throw error;}
          }
          if (!['activo','archivado'].includes(body.estado)) return json(response,400,{error:'Estado inválido'});
          db.prepare('UPDATE events SET estado=? WHERE id=?').run(body.estado,event.id);
        } else {
          if(event.estado==='archivado') return json(response,409,{error:'Reactiva el evento para editarlo'});
          const row=db.prepare('SELECT datos FROM event_students WHERE event_id=? AND codigo_local=? AND activo=1').get(event.id,eventMatch[2]);
          if(!row) return json(response,404,{error:'Alumno no pertenece al evento'});
          const previous=JSON.parse(row.datos);
          const normalized=normalizeRecord({...previous,...body});
          const datos=Object.fromEntries(eventFields.map(f=>[f,normalized[f]]));
          if(event.tipo==='cartas'){
            const letterType=String(body.tipo_carta??previous.tipo_carta??'');
            if(letterType&&!db.prepare('SELECT clave FROM letter_types WHERE clave=?').get(letterType))return json(response,400,{error:'Tipo de carta inválido'});
            datos.tipo_carta=letterType;
          }
          if(event.tipo==='oraciones'){
            try{Object.assign(datos,prayerData(previous,body));}catch(error){if(error.status)return json(response,400,{error:error.message});throw error;}
          }
          db.prepare('UPDATE event_students SET datos=? WHERE event_id=? AND codigo_local=?').run(JSON.stringify(datos),event.id,eventMatch[2]);
        }
        return json(response,200,{ok:true});
      }
    }
    if(pathname==='/api/attendance' && request.method==='GET') return json(response,200,db.prepare('SELECT * FROM attendance ORDER BY fecha DESC').all().map(r=>({...r,presentes:JSON.parse(r.presentes)})));
    const attendanceMatch=pathname.match(/^\/api\/attendance\/(\d{4}-\d{2}-\d{2})$/);
    if(attendanceMatch) {
      const date=attendanceMatch[1];
      if(!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date) return json(response,400,{error:'Fecha inválida'});
      if(request.method==='GET') { const row=db.prepare('SELECT * FROM attendance WHERE fecha=?').get(date); return json(response,200,{fecha:date,guardada:!!row,presentes:row?JSON.parse(row.presentes):[]}); }
      if(request.method==='DELETE') {
        const result=db.prepare('DELETE FROM attendance WHERE fecha=?').run(date);
        return result.changes ? json(response,200,{ok:true}) : json(response,404,{error:'Lista no encontrada'});
      }
      if(request.method==='PUT' || request.method==='POST') {
        const body=await readJson(request); const valid=new Set(db.prepare('SELECT codigo_local FROM beneficiaries').all().map(r=>r.codigo_local));
        if(!Array.isArray(body.presentes)||body.presentes.some(c=>!valid.has(c))) return json(response,400,{error:'Selección inválida'});
        if(request.method==='POST' && db.prepare('SELECT fecha FROM attendance WHERE fecha=?').get(date)) return json(response,409,{error:'Ya existe una lista para esta fecha. Ábrela desde Listas tomadas para editarla.'});
        db.prepare('INSERT INTO attendance(fecha,presentes) VALUES (?,?) ON CONFLICT(fecha) DO UPDATE SET presentes=excluded.presentes,updated_at=CURRENT_TIMESTAMP').run(date,JSON.stringify([...new Set(body.presentes)]));
        return json(response,200,{ok:true});
      }
    }
    if (request.method === 'GET' && pathname === '/api/summary') {
      const rows=schoolRecords();
      const count=fn=>rows.filter(fn).length;
      const total=key=>rows.reduce((sum,row)=>sum+Number(row[key]||0),0);
      const summary={total:rows.length,tickets_entregados:count(r=>r.ticket_retirado==='Si'),tickets_pendientes:count(r=>r.ticket_retirado==='No'),zapatos_entregados:count(r=>r.zapatos_incluidos==='Si'&&r.zapatos_retirados==='Si'),zapatos_pendientes:count(r=>r.zapatos_incluidos==='Si'&&r.zapatos_retirados==='No'),cartas_pendientes:count(r=>r.carta_por_hacer==='Si'),contraparte_total:total('contraparte_requerida_usd'),contraparte_recaudada:total('contraparte_pagada')};
      return json(response, 200, summary);
    }
    if (request.method === 'GET' && pathname === '/api/beneficiaries') {
      const query = String(url.searchParams.get('q') || '').trim();
      const needle = normalizeSearchText(query);
      const rows = db.prepare('SELECT * FROM beneficiaries ORDER BY nombre_beneficiario').all()
        .filter(row => url.searchParams.get('estado')==='todos' || (url.searchParams.get('estado')==='archivado' ? row.archivado===1 : row.archivado===0))
        .filter((row) => !needle || normalizeSearchText(row.codigo_local).includes(needle) || normalizeSearchText(row.nombre_beneficiario).includes(needle));
      return json(response, 200, rows.map(present));
    }
    if (request.method === 'GET' && pathname === '/api/export') {
      const rows = schoolRecords().map(present);
      const csv = [fields.join(';'), ...rows.map((row) => fields.map((field) => escapeCsv(row[field])).join(';'))].join('\r\n');
      response.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="compassion-mqv-respaldo.csv"' });
      return response.end(`\uFEFF${csv}`);
    }
    if (request.method === 'GET' && pathname === '/api/backup') {
      const backup={version:1,fecha:new Date().toISOString(),alumnos:db.prepare('SELECT * FROM beneficiaries ORDER BY codigo_local').all(),eventos:db.prepare('SELECT * FROM events ORDER BY id').all(),participantes:db.prepare('SELECT * FROM event_students ORDER BY event_id,codigo_local').all().map(r=>({...r,datos:JSON.parse(r.datos)})),asistencias:db.prepare('SELECT * FROM attendance ORDER BY fecha').all().map(r=>({...r,presentes:JSON.parse(r.presentes)})),plantillas:db.prepare('SELECT * FROM letter_templates ORDER BY id').all(),tipos_carta:db.prepare('SELECT * FROM letter_types ORDER BY orden').all()};
      backup.tareas=db.prepare('SELECT * FROM event_tasks').all();backup.progreso_tareas=db.prepare('SELECT * FROM task_progress').all();
      response.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="mqv-respaldo-completo.json"','Cache-Control':'no-store'});
      return response.end(JSON.stringify(backup,null,2));
    }
    const archiveMatch=pathname.match(/^\/api\/beneficiaries\/([^/]+)\/archive$/);
    if(archiveMatch && request.method==='PUT') {
      const body=await readJson(request);
      if(typeof body.archivado!=='boolean')return json(response,400,{error:'Estado inválido'});
      const result=db.prepare('UPDATE beneficiaries SET archivado=?,updated_at=CURRENT_TIMESTAMP WHERE codigo_local=?').run(body.archivado?1:0,archiveMatch[1]);
      return result.changes ? json(response,200,{ok:true}) : json(response,404,{error:'Beneficiario no encontrado'});
    }
    const beneficiaryMatch = pathname.match(/^\/api\/beneficiaries\/([^/]+)$/);
    if (beneficiaryMatch && request.method === 'GET') {
      const row = db.prepare('SELECT * FROM beneficiaries WHERE codigo_local = ?').get(beneficiaryMatch[1]);
      return row ? json(response, 200, present(row)) : json(response, 404, { error: 'Beneficiario no encontrado' });
    }
    if (beneficiaryMatch && request.method === 'PUT') {
      const existing = db.prepare('SELECT * FROM beneficiaries WHERE codigo_local = ?').get(beneficiaryMatch[1]);
      if (!existing) return json(response, 404, { error: 'Beneficiario no encontrado' });
      const body = await readJson(request);
      const personalBody=Object.fromEntries(Object.entries(body).filter(([key])=>!eventFields.includes(key)));
      const record = normalizeRecord({ ...existing, ...personalBody, codigo_local: beneficiaryMatch[1] });
      const update = fields.filter((field) => field !== 'codigo_local').map((field) => `${field} = :${field}`).join(', ');
      db.prepare(`UPDATE beneficiaries SET ${update}, updated_at = CURRENT_TIMESTAMP WHERE codigo_local = :codigo_local`).run(record);
      return json(response, 200, db.prepare('SELECT * FROM beneficiaries WHERE codigo_local = ?').get(beneficiaryMatch[1]));
    }
    const deliveryMatch = pathname.match(/^\/api\/beneficiaries\/([^/]+)\/deliveries\/(ticket|zapatos)$/);
    if (deliveryMatch && request.method === 'POST') {
      return json(response,409,{error:'Gestiona las entregas desde el evento escolar'});
      const [, code, kind] = deliveryMatch;
      const body = await readJson(request);
      const row = db.prepare('SELECT * FROM beneficiaries WHERE codigo_local = ?').get(code);
      if (!row) return json(response, 404, { error: 'Beneficiario no encontrado' });
      const deliveredField = kind === 'ticket' ? 'ticket_retirado' : 'zapatos_retirados';
      if (row[deliveredField] === 'Si' && !body.force) return json(response, 409, { error: 'La entrega ya consta como registrada.', checklist: deliveryChecklist(row) });
      const dateField = kind === 'ticket' ? 'ticket_fecha_retiro' : 'zapatos_fecha_retiro';
      const receiverField = kind === 'ticket' ? null : 'zapatos_receptor';
      const date = currentLocalDateTime();
      if (receiverField) db.prepare(`UPDATE beneficiaries SET ${deliveredField} = 'Si', ${dateField} = ?, ${receiverField} = ?, updated_at = CURRENT_TIMESTAMP WHERE codigo_local = ?`).run(date, String(body.receiver || '').trim(), code);
      else db.prepare(`UPDATE beneficiaries SET ${deliveredField} = 'Si', ${dateField} = ?, updated_at = CURRENT_TIMESTAMP WHERE codigo_local = ?`).run(date, code);
      return json(response, 200, db.prepare('SELECT * FROM beneficiaries WHERE codigo_local = ?').get(code));
    }
    if (request.method === 'GET') {
      const requested = pathname === '/' ? '/index.html' : pathname;
      const filePath = resolve(publicDir, `.${requested}`);
      if (!filePath.startsWith(publicDir) || !existsSync(filePath)) return json(response, 404, { error: 'No encontrado' });
      response.writeHead(200, { 'Content-Type': contentTypes[extname(filePath)] || 'application/octet-stream' });
      return response.end(readFileSync(filePath));
    }
    return json(response, 405, { error: 'Método no permitido' });
  } catch (error) {
    console.error(error);
    return json(response, 500, { error: error.message || 'Error interno' });
  }
});

export { server, db };
if (process.env.MQV_NO_LISTEN !== '1') server.listen(port, '127.0.0.1', () => {
  console.log(`MQV listo en http://127.0.0.1:${port}`);
  console.log(`CSV inicial: ${basename(seedPath)}`);
});
