const fields = [
  ['nombre_beneficiario', 'Nombre del beneficiario', 'text'], ['nivel', 'Nivel', 'text'],
  ['genero', 'Género', 'text'], ['fecha_nacimiento', 'Fecha de nacimiento', 'date'], ['edad', 'Edad', 'number'],
  ['lugar_vivienda', 'Lugar de vivienda', 'text'], ['institucion_educativa', 'Institución educativa', 'text'],
  ['telefono_beneficiario', 'Teléfono del beneficiario', 'tel'], ['representante_nombre', 'Nombre del representante', 'text'],
  ['telefono_representante', 'Teléfono del representante', 'tel'], ['gps_latitud', 'Latitud GPS', 'number'], ['gps_longitud', 'Longitud GPS', 'number'],
  ['apoyo_escolar_usd', 'Apoyo escolar (USD)', 'number'], ['pago_10_por_ciento', '10% pagado', 'select'],
  ['libreta_entregada', 'Libreta entregada', 'select'], ['carta_por_hacer', 'Carta por hacer', 'select'],
  ['contraparte_requerida_usd', 'Contraparte requerida (USD)', 'number'],
  ['ticket_retirado', 'Ticket retirado', 'select'], ['ticket_fecha_retiro', 'Fecha/hora de ticket', 'datetime-local'],
  ['zapatos_incluidos', 'Incluye zapatos', 'select'], ['lista_utiles_incluida', 'Incluye lista de útiles', 'select'],
  ['talla_zapato', 'Talla de zapato', 'text'], ['tipo_zapato', 'Tipo de zapato', 'select-type'], ['modelo_zapato', 'Modelo de zapato', 'text'],
  ['zapatos_retirados', 'Zapatos retirados', 'select'], ['zapatos_receptor', 'Quién recibió zapatos', 'text'], ['zapatos_fecha_retiro', 'Fecha/hora de zapatos', 'datetime-local'],
  ['observaciones', 'Observaciones del alumno en este evento', 'textarea'], ['estado_revision', 'Estado de revisión', 'textarea'],
  ['observaciones_personales', 'Observaciones personales', 'textarea']
];
let activeCode = null; let activeRecord = null; let activeFilter = 'all';
let view = 'cards'; let allRecords = []; let dirty = false; let photoDraft = null;
const $ = (selector) => document.querySelector(selector);

function escapeHtml(value) { return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[char]); }
function money(value) { return `$${Number(value || 0).toFixed(2)}`; }
function toInputDate(value) { return value ? String(value).slice(0, 16) : ''; }
async function api(path, options = {}) { const response = await fetch(path, { headers:{ 'Content-Type':'application/json' }, ...options }); const body = await response.json().catch(() => ({})); if (!response.ok) { const error = new Error(body.error || 'No se pudo completar la acción'); error.status = response.status; error.body = body; throw error; } return body; }

async function loadSummary() { const summary = await api('/api/summary'); $('#summary').innerHTML = [
  ['Total', summary.total], ['Tickets entregados', summary.tickets_entregados], ['Tickets pendientes', summary.tickets_pendientes], ['Zapatos entregados', summary.zapatos_entregados], ['Zapatos pendientes', summary.zapatos_pendientes, 'pending-shoes'], ['Cartas por hacer', summary.cartas_pendientes, 'pending-letters'], ['Contraparte', `${money(summary.contraparte_recaudada)} de ${money(summary.contraparte_total)}`]
].map(([label,value,filter]) => filter ? `<button class="metric metric-button ${activeFilter === filter ? 'active' : ''}" data-filter="${filter}"><strong>${value || 0}</strong><span>${label} · ver nombres</span></button>` : `<div class="metric"><strong>${value || 0}</strong><span>${label}</span></div>`).join('');
  document.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', () => { activeFilter = activeFilter === button.dataset.filter ? 'all' : button.dataset.filter; loadSummary(); search(); }));
}

const genderLabel = value => ({Male:'Masculino', Female:'Femenino'})[value] || value || 'Sin registrar';
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function avatar(record) {
  const initials = record.nombre_beneficiario.split(/\s+/).slice(0,2).map(x=>x[0]).join('');
  return record.foto ? `<img class="avatar" src="${escapeHtml(record.foto)}" alt="Foto de ${escapeHtml(record.nombre_beneficiario)}" />` : `<span class="avatar initials" aria-hidden="true">${escapeHtml(initials)}</span>`;
}
async function reloadRecords() {
  allRecords = await api('/api/beneficiaries?estado='+$('#student-state').value);
  allRecords.sort((a,b) => a.codigo_local.localeCompare(b.codigo_local, 'es', { numeric:true }));
  for (const [id, field] of [['housing','lugar_vivienda'],['level','nivel'],['gender','genero']]) {
    const previous = $('#'+id).value;
    $('#'+id).innerHTML = '<option value="">Todos</option>' + [...new Set(allRecords.map(r=>r[field]).filter(Boolean))].sort().map(value=>`<option value="${escapeHtml(value)}">${escapeHtml(field==='genero'?genderLabel(value):value)}</option>`).join('');
    $('#'+id).value = previous;
  }
  search();
}
function search() {
  const needle = normalize($('#search').value);
  const records = allRecords.filter(r => {
    if (!normalize(r.nombre_beneficiario+' '+r.codigo_local).includes(needle)) return false;
    for (const [id,field] of [['housing','lugar_vivienda'],['level','nivel'],['gender','genero']]) if ($('#'+id).value && r[field] !== $('#'+id).value) return false;
    if ($('#age-min').value !== '' && (r.edad == null || r.edad < Number($('#age-min').value))) return false;
    if ($('#age-max').value !== '' && (r.edad == null || r.edad > Number($('#age-max').value))) return false;
    if (activeFilter === 'pending-shoes' && !(r.zapatos_incluidos==='Si' && r.zapatos_retirados==='No')) return false;
    if (activeFilter === 'pending-letters' && r.carta_por_hacer!=='Si') return false;
    return true;
  });
  $('#result-count').textContent = `${records.length} de ${allRecords.length} alumnos${activeFilter==='all'?'':' · pendientes de '+(activeFilter==='pending-letters'?'cartas':'zapatos')}`;
  $('#results').className = 'results '+view;
  const age = r => r.edad == null ? 'Sin fecha' : r.edad+' años';
  $('#results').innerHTML = !records.length ? '<p class="empty-state">No hay alumnos con estos filtros. Prueba otra búsqueda o limpia los filtros.</p>' : view === 'cards' ? records.map(r=>`<button class="student-card" data-code="${r.codigo_local}">${avatar(r)}<span class="student-code">${r.codigo_local}</span><strong>${escapeHtml(r.nombre_beneficiario)}</strong><span class="student-meta">${age(r)} · ${escapeHtml(r.nivel || 'Sin nivel')}</span><span class="location">${escapeHtml(r.lugar_vivienda || 'Vivienda sin registrar')}</span><span class="open-label">Ver ficha ↗</span></button>`).join('') : `<table><thead><tr><th>Alumno</th><th>Código</th><th>Edad</th><th>Vivienda</th><th>Nivel</th><th>Género</th></tr></thead><tbody>${records.map(r=>`<tr data-code="${r.codigo_local}"><td><button class="table-name" data-code="${r.codigo_local}">${avatar(r)}${escapeHtml(r.nombre_beneficiario)}</button></td><td>${r.codigo_local}</td><td>${age(r)}</td><td>${escapeHtml(r.lugar_vivienda)}</td><td>${escapeHtml(r.nivel)}</td><td>${escapeHtml(genderLabel(r.genero))}</td></tr>`).join('')}</tbody></table>`;
  $('#results').querySelectorAll('[data-code]').forEach(el=>el.addEventListener('click',e=>{e.stopPropagation(); openRecord(el.dataset.code);}));
}

function check(label, done, detail = '') { return `<div class="check ${done ? 'done' : ''}">${done ? '✓' : '○'} ${label}${detail ? ` · ${detail}` : ''}</div>`; }
function buildInput(field, label, type, value) {
  if (field === 'edad') return `<div class="field"><label>Edad actual</label><input value="${value == null ? '' : value+' años'}" disabled /><small>Calculada desde la fecha de nacimiento</small></div>`;
  const safe = escapeHtml(value);
  if (field === 'nivel' || field === 'genero') {
    const options = field === 'nivel' ? ['1ro BGU','2do BGU','3ro BGU'] : ['Male','Female'];
    if (value && !options.includes(value)) options.unshift(value);
    return `<div class="field"><label for="${field}">${label}</label><select id="${field}" name="${field}"><option value="">Sin registrar</option>${options.map(option=>`<option value="${escapeHtml(option)}" ${value===option?'selected':''}>${escapeHtml(option)}</option>`).join('')}</select></div>`;
  }
  if (type === 'select') return `<div class="field"><label for="${field}">${label}</label><select id="${field}" name="${field}"><option ${value === 'Si' ? 'selected' : ''}>Si</option><option ${value === 'No' ? 'selected' : ''}>No</option></select></div>`;
  if (type === 'select-type') return `<div class="field"><label for="${field}">${label}</label><select id="${field}" name="${field}"><option value=""></option><option ${value === 'Casual' ? 'selected' : ''}>Casual</option><option ${value === 'Deportivo' ? 'selected' : ''}>Deportivo</option></select></div>`;
  if (type === 'textarea') return `<div class="field full"><label for="${field}">${label}</label><textarea id="${field}" name="${field}">${safe}</textarea></div>`;
  const inputValue = type === 'datetime-local' ? toInputDate(value) : safe;
  const numberOptions = field === 'gps_latitud' || field === 'gps_longitud' ? 'step="any"' : type === 'number' ? 'min="0" step="0.01"' : '';
  return `<div class="field"><label for="${field}">${label}</label><input id="${field}" name="${field}" type="${type}" value="${inputValue}" ${numberOptions} /></div>`;
}

async function openRecord(code) {
  dirty = false; photoDraft = null;
  activeCode = code; activeRecord = await api(`/api/beneficiaries/${code}`); const template = $('#detail-template').content.cloneNode(true); const detail = $('#detail'); detail.classList.remove('empty'); detail.replaceChildren(template);
  $('#detail-code').textContent = activeRecord.codigo_local+(activeRecord.archivado?' · Archivado':''); $('#detail-name').textContent = activeRecord.nombre_beneficiario; $('#detail-level').textContent = activeRecord.nivel; $('#detail-support').textContent = `Apoyo ${money(activeRecord.apoyo_escolar_usd)}`;
  const counterpartDone = Number(activeRecord.contraparte_requerida_usd) === 0 || Number(activeRecord.contraparte_pagada) >= Number(activeRecord.contraparte_requerida_usd);
  $('#checklist-items').innerHTML = [
    check('Carta por hacer', activeRecord.carta_por_hacer === 'No', activeRecord.carta_por_hacer === 'Si' ? 'pendiente' : 'sin pendiente'),
    check('Pago del 10%', activeRecord.pago_10_por_ciento === 'Si', activeRecord.pago_10_por_ciento === 'Si' ? 'pagado' : 'pendiente'),
    check('Libreta', activeRecord.libreta_entregada === 'Si', activeRecord.libreta_entregada === 'Si' ? 'entregada' : 'pendiente'),
    check('Contraparte', counterpartDone, Number(activeRecord.contraparte_requerida_usd) ? `${money(activeRecord.contraparte_pagada)} de ${money(activeRecord.contraparte_requerida_usd)}` : 'no requerida')
  ].join('');
  $('#shoe-details-content').innerHTML = activeRecord.zapatos_incluidos === 'Si'
    ? [['Talla', activeRecord.talla_zapato || 'Por confirmar'], ['Tipo', activeRecord.tipo_zapato || 'Por confirmar'], ['Modelo', activeRecord.modelo_zapato || 'Por confirmar']]
      .map(([label, value]) => `<div class="shoe-value"><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`).join('')
    : '<div class="shoe-value"><span>Estado</span><strong>No tiene zapatos registrados</strong></div>';
  $('#ticket-status').textContent = activeRecord.ticket_retirado === 'Si' ? `Ticket entregado: ${activeRecord.ticket_fecha_retiro || 'sin fecha'}` : 'Ticket pendiente de entrega';
  $('#shoe-status').textContent = activeRecord.zapatos_incluidos === 'Si' ? (activeRecord.zapatos_retirados === 'Si' ? `Zapatos entregados: ${activeRecord.zapatos_fecha_retiro || 'sin fecha'}` : 'Zapatos pendientes de entrega') : 'No tiene zapatos registrados';
  $('#counterpart-paid').value = Number(activeRecord.contraparte_pagada || 0);
  $('#counterpart-required').textContent = Number(activeRecord.contraparte_requerida_usd || 0) ? `Debe pagar ${money(activeRecord.contraparte_requerida_usd)}` : 'No requiere contraparte';
  $('#shoe-receiver').value = activeRecord.zapatos_receptor || '';
  const sections = [['Datos personales',fields.slice(0,5)], ['Observaciones personales',fields.filter(([f])=>f==='observaciones_personales')], ['Vivienda y estudios',fields.slice(5,7)], ['Contacto y representante',fields.slice(7,10)], ['Ubicación GPS',fields.slice(10,12)]];
  $('#form-fields').innerHTML = sections.map(([title,group])=>`<h3 class="field full group-title">${title}</h3>${group.map(([f,l,t])=>buildInput(f,l,t,activeRecord[f])).join('')}`).join('');
  $('#form-fields').insertAdjacentHTML('beforeend', `<details class="secondary-details field full"><summary>Apoyos y seguimiento</summary><div class="form-grid">${fields.slice(12).filter(([f])=>f!=='observaciones_personales').map(([f,l,t])=>buildInput(f,l,t,activeRecord[f])).join('')}</div></details>`);
  const formElement = $('#beneficiary-form');
  $('.detail-header').after(formElement);
  const supportDetails = formElement.querySelector('.secondary-details');
  supportDetails.className = 'secondary-details';
  supportDetails.querySelectorAll('input, select, textarea').forEach(input => input.setAttribute('form', 'beneficiary-form'));
  supportDetails.addEventListener('input', () => { dirty = true; });
  formElement.after(supportDetails);
  for (const selector of ['.checklist','.shoe-details','.delivery-actions']) {
    const section = detail.querySelector(selector);
    const disclosure = document.createElement('details');
    disclosure.className = 'secondary-details';
    const summary = document.createElement('summary');
    summary.textContent = section.querySelector('h3').textContent;
    section.querySelector('h3').remove();
    section.before(disclosure);
    disclosure.append(summary, section);
  }
  detail.querySelector('.secondary-details > summary').after($('#detail-support'));
  $('#beneficiary-form').insertAdjacentHTML('afterbegin',`<div class="photo-editor"><div id="photo-preview">${avatar(activeRecord)}</div><div class="photo-options"><label for="photo-file">Foto desde archivo</label><input id="photo-file" type="file" accept="image/jpeg,image/png,image/webp" /><small>JPG, PNG o WebP · máximo 8 MB</small><label for="photo-url">O foto desde URL</label><input id="photo-url" type="url" placeholder="https://ejemplo.com/foto.jpg" value="${escapeHtml(/^https?:\/\//.test(activeRecord.foto || '') ? activeRecord.foto : '')}" /><small>Enlace directo a una imagen. Se cargará desde ese sitio, no se copiará al equipo.</small><span id="photo-status" role="status"></span></div></div>`);
  $('#photo-file').addEventListener('change', preparePhoto);
  $('#photo-url').addEventListener('input', preparePhotoUrl);
  $('#beneficiary-form').addEventListener('input',()=>{dirty=true;});
  $('#fecha_nacimiento').addEventListener('change',()=>{ const birth=$('#fecha_nacimiento').value; const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guayaquil',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); const n=Number(today.slice(0,4))-Number(birth.slice(0,4))-(today.slice(5)<birth.slice(5)?1:0); const ageInput=$('#form-fields input[disabled]'); ageInput.value=birth&&n>=0?n+' años':''; });
  if (!$('#student-dialog').open) $('#student-dialog').showModal();
  $('#beneficiary-form').addEventListener('submit', saveRecord); $('#save-counterpart').addEventListener('click', saveCounterpart); $('#deliver-ticket').addEventListener('click', () => deliver('ticket')); $('#deliver-shoes').addEventListener('click', () => deliver('zapatos'));
  detail.querySelectorAll(':scope > .secondary-details').forEach(section=>section.remove());
  detail.insertAdjacentHTML('beforeend',`<details class="secondary-details quiet-actions"><summary>Administrar alumno</summary><p>Al archivar, se oculta del directorio activo y de las listas nuevas. Su ficha e historial se conservan.</p><button type="button" id="archive-student" class="tertiary">${activeRecord.archivado?'Reactivar alumno':'Archivar alumno'}</button><p id="archive-status" role="status"></p></details>`);
  $('#archive-student').onclick=async()=>{
    const archived=!!activeRecord.archivado;
    if(dirty&&!confirm('Hay cambios sin guardar. ¿Descartarlos para continuar?'))return;
    if(!confirm(`${archived?'¿Reactivar':'¿Archivar'} a ${activeRecord.nombre_beneficiario}?${archived?'':' Sus datos e historial se conservarán.'}`))return;
    const button=$('#archive-student');button.disabled=true;
    try{await api(`/api/beneficiaries/${activeCode}/archive`,{method:'PUT',body:JSON.stringify({archivado:!archived})});dirty=false;photoDraft=null;await reloadRecords();$('#student-dialog').close();}
    catch(e){$('#archive-status').textContent=e.message;button.disabled=false;}
  };
  search();
}

function checklistText() { const c = activeRecord; const counterpart = Number(c.contraparte_requerida_usd) === 0 || Number(c.contraparte_pagada) >= Number(c.contraparte_requerida_usd) ? 'contraparte al día/no requerida' : 'contraparte pendiente'; return `Checklist actual:\n• Carta: ${c.carta_por_hacer === 'Si' ? 'pendiente' : 'sin pendiente'}\n• 10%: ${c.pago_10_por_ciento === 'Si' ? 'pagado' : 'pendiente'}\n• Libreta: ${c.libreta_entregada === 'Si' ? 'entregada' : 'pendiente'}\n• ${counterpart}\n\nLa entrega se registrará aunque haya pendientes.`; }
async function deliver(kind) {
  if (kind === 'zapatos' && activeRecord.zapatos_incluidos !== 'Si' && !confirm('Esta ficha indica que no tiene zapatos. ¿Registrar entrega de todas formas?')) return;
  const delivered = kind === 'ticket' ? activeRecord.ticket_retirado === 'Si' : activeRecord.zapatos_retirados === 'Si';
  if (!confirm(`${checklistText()}\n\n¿Confirmar entrega de ${kind}?`)) return;
  if (delivered && !confirm('La entrega ya estaba registrada. ¿Deseas confirmarla nuevamente y actualizar la fecha?')) return;
  try { await api(`/api/beneficiaries/${activeCode}/deliveries/${kind}`, { method:'POST', body:JSON.stringify({ force:delivered, receiver:$('#shoe-receiver')?.value || '' }) }); await loadSummary(); await openRecord(activeCode); } catch (error) { alert(error.message); }
}
async function saveRecord(event) { event.preventDefault(); const form = new FormData(event.currentTarget); const body = {}; for (const [field] of fields) if(field!=='edad' && form.has(field)) body[field] = form.get(field); if(photoDraft!==null) body.foto=photoDraft; try { activeRecord = await api(`/api/beneficiaries/${activeCode}`, { method:'PUT', body:JSON.stringify(body) }); dirty=false; photoDraft=null; await reloadRecords(); $('#save-message').textContent = 'Cambios guardados.'; } catch (error) { $('#save-message').textContent = error.message; } }
async function preparePhoto(event) {
  const file=event.target.files[0]; if(!file)return;
  const save=$('#beneficiary-form button[type="submit"]'); save.disabled=true;
  try {
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024) throw new Error('Elige una foto JPG, PNG o WebP de hasta 8 MB.');
    const bitmap=await createImageBitmap(file); const canvas=document.createElement('canvas'); const scale=Math.min(1,640/Math.max(bitmap.width,bitmap.height)); canvas.width=Math.round(bitmap.width*scale); canvas.height=Math.round(bitmap.height*scale); canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height); bitmap.close(); photoDraft=canvas.toDataURL('image/jpeg',0.82); $('#photo-url').value=''; $('#photo-url').setCustomValidity(''); $('#photo-status').textContent=''; $('#photo-preview').innerHTML=avatar({...activeRecord,foto:photoDraft}); dirty=true; $('#save-message').textContent='Foto lista. Guarda los cambios para conservarla.';
  } catch(error){ $('#save-message').textContent=error.message; event.target.value=''; }
  finally {save.disabled=false;}
}
function preparePhotoUrl() {
  const input = $('#photo-url');
  const value = input.value.trim();
  input.setCustomValidity('');
  $('#photo-status').textContent = '';
  dirty = true;
  if (!value) {
    photoDraft = '';
    $('#photo-preview').innerHTML = avatar({...activeRecord, foto:''});
    return;
  }
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    photoDraft = url.href;
    $('#photo-file').value = '';
    $('#photo-preview').innerHTML = avatar({...activeRecord, foto:photoDraft});
    const preview = $('#photo-preview img');
    preview.referrerPolicy = 'no-referrer';
    preview.addEventListener('error', () => { $('#photo-status').textContent = 'No se pudo cargar la imagen. Revisa que sea un enlace directo y accesible.'; });
    $('#save-message').textContent = 'URL lista. Guarda los cambios para conservarla.';
  } catch {
    input.setCustomValidity('Ingresa una URL HTTP o HTTPS válida, sin credenciales.');
    $('#photo-status').textContent = 'Ingresa una URL HTTP o HTTPS válida.';
  }
}
async function saveCounterpart() { const paid = $('#counterpart-paid').value; try { activeRecord = await api(`/api/beneficiaries/${activeCode}`, { method:'PUT', body:JSON.stringify({ ...activeRecord, contraparte_pagada: paid }) }); await openRecord(activeCode); } catch (error) { alert(error.message); } }

$('#search').addEventListener('input', search); $('#clear-search').addEventListener('click', () => { for(const id of ['search','age-min','age-max','housing','level','gender']) $('#'+id).value=''; activeFilter = 'all'; loadSummary(); search(); });
for(const id of ['age-min','age-max','housing','level','gender']) $('#'+id).addEventListener('input',search);
for(const mode of ['cards','table']) $('#'+mode+'-view').addEventListener('click',()=>{view=mode; for(const item of ['cards','table']) {$('#'+item+'-view').setAttribute('aria-pressed',String(item===mode)); $('#'+item+'-view').classList.toggle('secondary',item!==mode);} search();});
function closeDetail(){if(dirty&&!confirm('Hay cambios sin guardar. ¿Cerrar la ficha?'))return; $('#student-dialog').close();}
$('#close-detail').addEventListener('click',closeDetail);
$('#student-dialog').addEventListener('cancel',event=>{event.preventDefault();closeDetail();});
$('.filter-disclosure .filters').insertAdjacentHTML('afterbegin','<div><label for="student-state">Mostrar alumnos</label><select id="student-state"><option value="activo">Activos</option><option value="archivado">Archivados</option></select></div>');
$('#student-state').onchange=()=>reloadRecords().catch(e=>alert(e.message));
Promise.all([loadSummary(), reloadRecords()]).catch((error) => { document.body.innerHTML = `<main><h1>No se pudo cargar la aplicación</h1><p>${escapeHtml(error.message)}</p></main>`; });
export { fields, buildInput, api, escapeHtml };
