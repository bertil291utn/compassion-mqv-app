import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, 'public');
const databaseDir = join(root, 'data');
const databasePath = join(databaseDir, 'compassion-mqv.sqlite');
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
  ['gps_latitud', 'REAL'], ['gps_longitud', 'REAL'], ['foto', 'TEXT'], ['lugar_vivienda', 'TEXT']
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
  'gps_latitud', 'gps_longitud', 'apoyo_escolar_usd',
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

const contentTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8' };
const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);
  try {
    if (request.method === 'GET' && pathname === '/api/summary') {
      const summary = db.prepare(`SELECT
        COUNT(*) AS total,
        SUM(ticket_retirado = 'Si') AS tickets_entregados,
        SUM(ticket_retirado = 'No') AS tickets_pendientes,
        SUM(zapatos_incluidos = 'Si' AND zapatos_retirados = 'Si') AS zapatos_entregados,
        SUM(zapatos_incluidos = 'Si' AND zapatos_retirados = 'No') AS zapatos_pendientes,
        SUM(carta_por_hacer = 'Si') AS cartas_pendientes,
        SUM(contraparte_requerida_usd) AS contraparte_total,
        SUM(contraparte_pagada) AS contraparte_recaudada
        FROM beneficiaries`).get();
      return json(response, 200, summary);
    }
    if (request.method === 'GET' && pathname === '/api/beneficiaries') {
      const query = String(url.searchParams.get('q') || '').trim();
      const needle = normalizeSearchText(query);
      const rows = db.prepare('SELECT * FROM beneficiaries ORDER BY nombre_beneficiario').all()
        .filter((row) => !needle || normalizeSearchText(row.codigo_local).includes(needle) || normalizeSearchText(row.nombre_beneficiario).includes(needle));
      return json(response, 200, rows.map(present));
    }
    if (request.method === 'GET' && pathname === '/api/export') {
      const rows = db.prepare(`SELECT ${fields.join(', ')} FROM beneficiaries ORDER BY codigo_local`).all().map(present);
      const csv = [fields.join(';'), ...rows.map((row) => fields.map((field) => escapeCsv(row[field])).join(';'))].join('\r\n');
      response.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="compassion-mqv-respaldo.csv"' });
      return response.end(`\uFEFF${csv}`);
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
      const record = normalizeRecord({ ...existing, ...body, codigo_local: beneficiaryMatch[1] });
      const update = fields.filter((field) => field !== 'codigo_local').map((field) => `${field} = :${field}`).join(', ');
      db.prepare(`UPDATE beneficiaries SET ${update}, updated_at = CURRENT_TIMESTAMP WHERE codigo_local = :codigo_local`).run(record);
      return json(response, 200, db.prepare('SELECT * FROM beneficiaries WHERE codigo_local = ?').get(beneficiaryMatch[1]));
    }
    const deliveryMatch = pathname.match(/^\/api\/beneficiaries\/([^/]+)\/deliveries\/(ticket|zapatos)$/);
    if (deliveryMatch && request.method === 'POST') {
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

server.listen(port, '127.0.0.1', () => {
  console.log(`MQV listo en http://127.0.0.1:${port}`);
  console.log(`CSV inicial: ${basename(seedPath)}`);
});
