import { fields, buildInput, api, escapeHtml as esc } from './app.js';
const $ = s=>document.querySelector(s);
let attendanceDirty=false, attendanceDate='', students=[], selected=new Set(), savedSelection=new Set(), version=0;
let eventDirty=false;
let eventTab='activo';
let attendanceMode='new';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guayaquil',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const eventFields=[...fields.slice(12).filter(([f])=>f!=='observaciones_personales'),['contraparte_pagada','Contraparte pagada (USD)','number']];
const guard=()=>!(attendanceDirty||eventDirty)||confirm('Hay cambios sin guardar. ¿Descartarlos?');
for(const button of document.querySelectorAll('[data-page]')) button.addEventListener('click',async()=>{
  if(!guard())return;
  attendanceDirty=eventDirty=false;
  for(const name of ['home','events','attendance']) $('#'+name+'-page').hidden=name!==button.dataset.page;
  document.querySelectorAll('[data-page]').forEach(b=>b.setAttribute('aria-current',b===button?'page':'false'));
  try { if(button.dataset.page==='events')await loadEvents(); if(button.dataset.page==='attendance')await loadAttendance(); } catch(e){alert(e.message);}
});
async function loadEvents(){
  const events=await api('/api/events');
  document.querySelectorAll('[data-event-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.eventTab===eventTab)));
  $('#events-content').innerHTML=`<div class="event-cards">${events.filter(e=>e.estado===eventTab).map(e=>`<button class="event-card event-tile" data-event-id="${e.id}"><span class="event-badge">${e.estado==='activo'?'Activo':'Archivado'}${e.tipo==='cartas'?' · Cartas':e.tipo==='oraciones'?' · Oraciones':''}</span><h3>${esc(e.nombre)}</h3><p>${esc(e.fecha_creacion)}${e.fecha_estimada?' · estimada':''}</p><p>${e.participantes} alumnos</p><span>Ver ficha →</span></button>`).join('')||'<p>No hay eventos en esta pestaña.</p>'}</div>`;
  document.querySelectorAll('[data-event-id]').forEach(b=>b.onclick=()=>openEvent(b.dataset.eventId).catch(e=>alert(e.message)));
}
document.querySelectorAll('[data-event-tab]').forEach(b=>b.onclick=()=>{if(!guard())return;eventDirty=false;eventTab=b.dataset.eventTab;loadEvents().catch(e=>alert(e.message));});
$('#event-create').onclick=async()=>{
  if(!guard())return;eventDirty=false;
  try{
    const people=await api('/api/beneficiaries');people.sort((a,b)=>a.codigo_local.localeCompare(b.codigo_local));
    $('#events-content').innerHTML=`<form id="new-event" class="event-card"><h3>Crear evento</h3><label for="new-event-name">Nombre</label><input id="new-event-name" name="nombre" required maxlength="200" /><label for="new-event-notes">Notas generales</label><textarea id="new-event-notes" name="notas"></textarea><label for="new-event-date">Fecha</label><input id="new-event-date" name="fecha" type="date" required value="${today()}" />${eventTypeSelect('new-event-type','general')}<h4>Alumnos participantes</h4><label class="attendance-row"><input id="event-select-all" type="checkbox" />Seleccionar todos</label>${people.map(r=>`<label class="attendance-row"><input name="alumnos" value="${esc(r.codigo_local)}" type="checkbox" />${esc(r.codigo_local)} · ${esc(r.nombre_beneficiario)}</label>`).join('')}<div class="attendance-actions"><button type="submit">Crear evento</button><button type="button" id="cancel-event" class="secondary">Cancelar</button></div><p role="status"></p></form>`;
    $('#new-event').oninput=()=>{eventDirty=true;};
    $('#event-select-all').onchange=e=>{document.querySelectorAll('#new-event [name=alumnos]').forEach(c=>c.checked=e.target.checked);};
    $('#cancel-event').onclick=()=>{if(!guard())return;eventDirty=false;loadEvents();};
    $('#new-event').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('[type=submit]');const data=new FormData(form);button.disabled=true;try{const result=await api('/api/events',{method:'POST',body:JSON.stringify({nombre:data.get('nombre'),notas:data.get('notas'),fecha:data.get('fecha'),tipo:data.get('tipo'),alumnos:data.getAll('alumnos')})});eventDirty=false;eventTab='activo';await openEvent(result.id);}catch(error){form.querySelector('[role=status]').textContent=error.message;}finally{button.disabled=false;}};
  }catch(e){alert(e.message);}
};
const eventTypeSelect=(id,value)=>`<label for="${id}">Tipo de evento</label><select id="${id}" name="tipo"><option value="general" ${value==='general'?'selected':''}>General</option><option value="cartas" ${value==='cartas'?'selected':''}>Cartas</option><option value="oraciones" ${value==='oraciones'?'selected':''}>Oraciones</option></select>`;
const letterTypeSelect=(types,value)=>`<div class="field"><label for="tipo_carta">Tipo de carta</label><select id="tipo_carta" name="tipo_carta"><option value="">Sin tipo de carta</option>${types.map(t=>`<option value="${esc(t.clave)}" ${value===t.clave?'selected':''}>${esc(t.nombre)}</option>`).join('')}</select></div>`;
async function openEvent(id){
  const event=await api('/api/events/'+id);
  const letterTypes=event.tipo==='cartas'?await api('/api/letter-types'):null;
  const letterName=key=>letterTypes?.find(t=>t.clave===key)?.nombre||'Sin tipo de carta';
  const archived=event.estado==='archivado';
  const total=key=>event.alumnos.reduce((n,r)=>n+Number(r.datos[key]||0),0);
  $('#events-content').innerHTML=`<article class="event-card"><h3>${esc(event.nombre)}</h3><p>${esc(event.notas)}</p><p>Creación: 01/09/2026 · fecha estimada</p><p>${archived?'Archivado · solo consulta':'Activo · editable'} · ${event.alumnos.length} alumnos</p><button id="event-toggle" class="secondary">${archived?'Reactivar evento':'Archivar evento'}</button><div class="event-summary"><p>Apoyo económico: $${total('apoyo_escolar_usd').toFixed(2)}</p><p>Contraparte: $${total('contraparte_pagada').toFixed(2)} de $${total('contraparte_requerida_usd').toFixed(2)}</p><p>Tickets entregados: ${event.alumnos.filter(r=>r.datos.ticket_retirado==='Si').length} · Zapatos entregados: ${event.alumnos.filter(r=>r.datos.zapatos_retirados==='Si').length}</p></div><label for="event-search">Buscar participante</label><input id="event-search" placeholder="Nombre o código" /><div id="event-students"></div></article>`;
  $('#events-content').insertAdjacentHTML('afterbegin','<button id="event-back" class="secondary">← Volver a eventos</button>');
  $('#event-back').onclick=()=>{if(!guard())return;eventDirty=false;loadEvents();};
  $('#events-content .event-card > p').textContent=event.tipo==='oraciones'?'Clasificación de oraciones según ACTS. La rúbrica y las recomendaciones están debajo de la tabla.':`Notas generales del evento: ${event.notas || 'Sin notas'}`;
  $('#events-content .event-card > p:nth-of-type(2)').textContent=`Fecha: ${event.fecha_creacion}${event.fecha_estimada?' · estimada':''}`;
  if(event.id!==1)$('.event-summary').hidden=true;
  if(!archived){$('#event-toggle').insertAdjacentHTML('beforebegin','<button id="event-edit">Editar evento</button> ');$('#event-edit').onclick=()=>{if(!guard())return;eventDirty=false;editEvent(event).catch(e=>alert(e.message));};}
  const prayers=event.tipo==='oraciones';
  if(prayers){$('#event-search').previousElementSibling.insertAdjacentHTML('beforebegin','<section id="prayer-ranking" class="task-panel"></section>');renderPrayerRanking(event);}
  if(event.tareas?.length){
    $('.event-summary').insertAdjacentHTML('afterend','<section id="event-tasks"></section>');
    for(const task of event.tareas)renderTask(task,event,archived,letterTypes&&task.nombre==='Carta completada'?letterName:null);
  }
  $('#event-toggle').onclick=async()=>{if(!guard()||!confirm(archived?'¿Reactivar este evento para editar?':'¿Archivar y bloquear la edición?'))return; try{await api('/api/events/'+id,{method:'PUT',body:JSON.stringify({estado:archived?'activo':'archivado'})});eventDirty=false;eventTab=archived?'activo':'archivado';await loadEvents();}catch(e){alert(e.message);}};
  for(const row of event.alumnos){
    const detail=document.createElement('details'); detail.className='secondary-details'; detail.dataset.search=(row.codigo_local+' '+row.nombre_beneficiario).toLowerCase();
    detail.innerHTML=`<summary>${esc(row.codigo_local)} · ${esc(row.nombre_beneficiario)}${letterTypes?` · <span class="letter-type">${esc(letterName(row.datos.tipo_carta))}</span>`:''}</summary><form><fieldset ${archived?'disabled':''}><legend>Apoyos, checklist y entregas</legend>${archived?'':'<div class="attendance-actions"><button type="button" data-delivery="ticket" class="secondary">Registrar entrega de ticket</button><button type="button" data-delivery="zapatos" class="secondary">Registrar entrega de zapatos</button></div>'}<div class="form-grid">${eventFields.map(([f,l,t])=>buildInput(f,l,t,row.datos[f])).join('')}</div>${archived?'':'<button type="submit">Guardar seguimiento</button>'}</fieldset><p role="status"></p></form>`;
    // Each form has unique label targets, while field names remain stable.
    if(prayers){detail.querySelector('legend').textContent='Oraciones del participante';detail.querySelector('.attendance-actions')?.remove();detail.querySelector('.form-grid').innerHTML=prayerForm(row.datos);}
    else if(event.id!==1){detail.querySelector('legend').textContent='Observaciones del participante';detail.querySelector('.attendance-actions')?.remove();detail.querySelector('.form-grid').innerHTML=(letterTypes?letterTypeSelect(letterTypes,row.datos.tipo_carta):'')+buildInput('observaciones','Observaciones del alumno en este evento','textarea',row.datos.observaciones);}
    detail.querySelectorAll('[id]').forEach(el=>{const old=el.id;el.id=row.codigo_local+'-'+old;detail.querySelector(`label[for="${old}"]`)?.setAttribute('for',el.id);});
    detail.querySelector('form').oninput=()=>{detail.dataset.dirty='true';eventDirty=true;};
    detail.querySelector('form').onsubmit=async e=>{
      e.preventDefault();const form=e.currentTarget,save=form.querySelector('[type=submit]');save.disabled=true;
      try{
        const data=Object.fromEntries(new FormData(form));
        await api('/api/events/'+id+'/students/'+row.codigo_local,{method:'PUT',body:JSON.stringify(data)});
        row.datos={...row.datos,...data};
        if(letterTypes)detail.querySelector('.letter-type').textContent=letterName(row.datos.tipo_carta);
        if(prayers){Object.assign(row.datos,(await api('/api/events/'+id)).alumnos.find(r=>r.codigo_local===row.codigo_local)?.datos);renderPrayerRanking(event);}
        $('.event-summary').innerHTML=`<p>Apoyo económico: $${total('apoyo_escolar_usd').toFixed(2)}</p><p>Contraparte: $${total('contraparte_pagada').toFixed(2)} de $${total('contraparte_requerida_usd').toFixed(2)}</p><p>Tickets entregados: ${event.alumnos.filter(r=>r.datos.ticket_retirado==='Si').length} · Zapatos entregados: ${event.alumnos.filter(r=>r.datos.zapatos_retirados==='Si').length}</p>`;
        detail.dataset.dirty='false';eventDirty=!!$('#event-students').querySelector('[data-dirty="true"]');detail.querySelector('[role=status]').textContent='Guardado.';
      }catch(error){detail.querySelector('[role=status]').textContent=error.message;}finally{save.disabled=false;}
    };
    detail.querySelectorAll('[data-delivery]').forEach(button=>button.onclick=()=>{
      const kind=button.dataset.delivery;
      const status=detail.querySelector(`[name="${kind}_retirado${kind==='zapatos'?'s':''}"]`);
      if(!confirm(`¿Registrar entrega de ${kind} y guardar el seguimiento de este alumno?${status.value==='Si'?' Ya estaba entregado; se actualizará la fecha.':''}`))return;
      const date=new Date();
      const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guayaquil',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
      const part=name=>parts.find(p=>p.type===name).value;
      status.value='Si';
      detail.querySelector(`[name="${kind}_fecha_retiro"]`).value=`${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
      detail.dataset.dirty='true';eventDirty=true;detail.querySelector('form').requestSubmit();
    });
    $('#event-students').append(detail);
  }
  $('#event-search').oninput=e=>{for(const detail of $('#event-students').children)detail.hidden=!detail.dataset.search.includes(e.target.value.toLowerCase());};
}
const prayerMark=v=>v===''||v==null?'—':Number(v)===1?'✓':Number(v)===0.5?'½':Number(v)===0?'✗':String(v);
const prayerNumber=v=>v===''||v==null?'—':String(v).replace('.',',');
const prayerIcons={'Saben':'✅','A medias':'🟡','No saben':'🔴'};
function renderPrayerRanking(event){
  const rows=event.alumnos.filter(r=>r.datos.total_inicial!==''&&r.datos.total_inicial!=null).sort((a,b)=>b.datos.total_inicial-a.datos.total_inicial||a.nombre_beneficiario.localeCompare(b.nombre_beneficiario));
  const acts=(d,p)=>['a','c','t','s'].map(k=>prayerMark(d[p+'_'+k])).join(' ');
  $('#prayer-ranking').innerHTML=`<h3>Tabla de clasificación</h3><p>${rows.length} de ${event.alumnos.length} participantes con oración calificada. Categoría según la oración inicial: ✅ Saben = 4 a 5 · 🟡 A medias = 2,5 a 3,75 · 🔴 No saben = menos de 2,5.</p><div class="prayer-summary">${Object.entries(prayerIcons).map(([c,icon])=>{const names=rows.filter(r=>r.datos.categoria===c);return `<p><strong>${icon} ${c} (${names.length})</strong> ${names.map(r=>esc(r.nombre_beneficiario)).join(', ')||'—'}</p>`;}).join('')}</div><div class="table-scroll"><table class="prayer-table"><thead><tr><th>Alumno</th><th>Inicial A C T S</th><th>Orden</th><th>Coher.</th><th>Total inicial</th><th>Categoría</th><th>Corrección A C T S</th><th>Total corrección</th><th>Comentario</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.nombre_beneficiario)}</td><td>${acts(r.datos,'ini')}</td><td>${prayerNumber(r.datos.ini_orden)}</td><td>${prayerNumber(r.datos.ini_coherencia)}</td><td><strong>${prayerNumber(r.datos.total_inicial)}</strong></td><td>${prayerIcons[r.datos.categoria]||''} ${esc(r.datos.categoria)}</td><td>${acts(r.datos,'cor')}</td><td><strong>${prayerNumber(r.datos.total_correccion)}</strong></td><td>${esc(r.datos.comentario)}</td></tr>`).join('')||'<tr><td colspan="9">Todavía no hay oraciones calificadas.</td></tr>'}</tbody></table></div><p class="task-status">✓ = completo · ½ = parcial · ✗ = falta</p>${event.notas?`<details class="secondary-details"><summary>Rúbrica, patrones del grupo y recomendaciones</summary><div class="prayer-notes">${esc(event.notas)}</div></details>`:''}`;
}
function prayerForm(d){
  const score=(f,l,max)=>`<div class="field"><label for="${f}">${l}</label><input id="${f}" name="${f}" type="number" min="0" max="${max}" step="${max===5?0.25:max===1?0.5:0.25}" value="${esc(d[f]??'')}" /></div>`;
  return `${buildInput('oracion_inicial','Oración 1 (inicial, sin indicaciones)','textarea',d.oracion_inicial)}${buildInput('nota_hoja_inicial','Nota escrita en la hoja (inicial)','text',d.nota_hoja_inicial)}${buildInput('oracion_correccion','Oración 2 (corrección, con indicaciones)','textarea',d.oracion_correccion)}${buildInput('nota_hoja_correccion','Nota escrita en la hoja (corrección)','text',d.nota_hoja_correccion)}<h4 class="field full">Puntaje inicial · total ${prayerNumber(d.total_inicial)} ${d.categoria?'· '+prayerIcons[d.categoria]+' '+esc(d.categoria):''}</h4>${score('ini_a','A – Adoración',1)}${score('ini_c','C – Confesión',1)}${score('ini_t','T – Acción de gracias',1)}${score('ini_s','S – Súplica',1)}${score('ini_orden','Orden',0.5)}${score('ini_coherencia','Coherencia',0.5)}<h4 class="field full">Puntaje de la corrección</h4>${score('cor_a','A – Adoración',1)}${score('cor_c','C – Confesión',1)}${score('cor_t','T – Acción de gracias',1)}${score('cor_s','S – Súplica',1)}${score('total_correccion','Total corrección',5)}${buildInput('comentario','Comentario de la clasificación','textarea',d.comentario)}${buildInput('observaciones','Observaciones del alumno en este evento','textarea',d.observaciones)}`;
}
async function editEvent(event){
  const people=await api('/api/beneficiaries?estado=todos');people.sort((a,b)=>a.codigo_local.localeCompare(b.codigo_local));
  const chosen=new Set(event.alumnos.map(r=>r.codigo_local));
  $('#events-content').innerHTML=`<form id="edit-event" class="event-card"><h3>Editar evento</h3><label for="edit-title">Título</label><input id="edit-title" name="nombre" required maxlength="200" value="${esc(event.nombre)}" /><label for="edit-description">Descripción</label><textarea id="edit-description" name="notas">${esc(event.notas)}</textarea>${eventTypeSelect('edit-type',event.tipo)}<h4>Participantes</h4><p>Al retirar a un alumno, su seguimiento se conserva para cuando lo vuelvas a añadir.</p><label for="edit-search">Buscar alumno</label><input id="edit-search" type="search" placeholder="Nombre o código" /><div class="attendance-actions"><button type="button" id="edit-all" class="secondary">Seleccionar todos</button><button type="button" id="edit-none" class="secondary">Desmarcar todos</button></div><p id="edit-count"></p><div id="edit-people"></div><div class="attendance-actions"><button type="submit">Guardar evento</button><button type="button" id="edit-cancel" class="secondary">Cancelar</button></div><p id="edit-message" role="status"></p></form>`;
  const visible=()=>people.filter(r=>searchText(r.codigo_local+' '+r.nombre_beneficiario).includes(searchText($('#edit-search').value)));
  const draw=()=>{$('#edit-count').textContent=`${chosen.size} participantes seleccionados`;$('#edit-people').innerHTML=visible().map(r=>`<label class="attendance-row"><input type="checkbox" value="${r.codigo_local}" ${chosen.has(r.codigo_local)?'checked':''} />${esc(r.codigo_local)} · ${esc(r.nombre_beneficiario)}</label>`).join('');};
  $('#edit-search').oninput=draw;
  $('#edit-people').onchange=e=>{e.target.checked?chosen.add(e.target.value):chosen.delete(e.target.value);eventDirty=true;draw();};
  $('#edit-event').oninput=e=>{if(e.target.id!=='edit-search')eventDirty=true;};
  $('#edit-all').onclick=()=>{visible().forEach(r=>chosen.add(r.codigo_local));eventDirty=true;draw();};
  $('#edit-none').onclick=()=>{visible().forEach(r=>chosen.delete(r.codigo_local));eventDirty=true;draw();};
  $('#edit-cancel').onclick=()=>{if(!guard())return;eventDirty=false;openEvent(event.id);};
  $('#edit-event').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector('[type=submit]');const data=new FormData(form);button.disabled=true;try{await api('/api/events/'+event.id,{method:'PUT',body:JSON.stringify({nombre:data.get('nombre'),notas:data.get('notas'),tipo:data.get('tipo'),alumnos:[...chosen]})});eventDirty=false;await openEvent(event.id);}catch(error){$('#edit-message').textContent=error.message;}finally{button.disabled=false;}};draw();
}
function renderTask(task,event,archived,letterName){
  const section=document.createElement('section');section.className='task-panel';
  // Las cartas usan Completa/Incompleta y muestran el tipo de carta; la encuesta conserva sus textos.
  const words=letterName?{done:'Completa',pending:'Incompleta',doneMany:'completas',pendingMany:'incompletas',help:'Marca la casilla cuando la carta del alumno esté completa. Se guarda automáticamente.'}:{done:'Realizada',pending:'Pendiente',doneMany:'completados',pendingMany:'pendientes',help:'Marca Realizada cuando el alumno termine la encuesta. Se guarda automáticamente.'};
  section.innerHTML=`<h3>${esc(task.nombre)}</h3><p class="task-count" aria-live="polite"></p><div class="task-filters"><label>Buscar alumno<input type="search" placeholder="Nombre o código" /></label><label>Mostrar<select><option value="all">Todos</option><option value="pending">${letterName?'Incompletas':'Pendientes'}</option><option value="done">${letterName?'Completas':'Completados'}</option></select></label></div><p class="task-status" role="status">${archived?'Evento archivado: solo consulta.':words.help}</p><div class="task-list"></div>`;
  const completed=new Set(task.progreso.filter(r=>r.realizada).map(r=>r.codigo_local));
  const draw=()=>{
    const count=event.alumnos.filter(r=>completed.has(r.codigo_local)).length;
    section.querySelector('.task-count').textContent=`${count} ${words.doneMany} · ${event.alumnos.length-count} ${words.pendingMany} · ${event.alumnos.length} participantes`;
    const query=searchText(section.querySelector('input[type=search]').value),filter=section.querySelector('select').value;
    section.querySelector('.task-list').innerHTML=event.alumnos.filter(r=>searchText(r.codigo_local+' '+r.nombre_beneficiario).includes(query)&&(filter==='all'||(filter==='done')===completed.has(r.codigo_local))).map(r=>`<label class="attendance-row"><input type="checkbox" value="${r.codigo_local}" ${completed.has(r.codigo_local)?'checked':''} ${archived?'disabled':''}/><span>${esc(r.codigo_local)} · ${esc(r.nombre_beneficiario)}<small class="task-state">${completed.has(r.codigo_local)?words.done:words.pending} · ${esc(letterName?letterName(r.datos.tipo_carta):task.nombre)}</small></span></label>`).join('')||'<p>No hay alumnos con este filtro.</p>';
  };
  section.querySelector('input[type=search]').oninput=draw;section.querySelector('select').onchange=draw;
  section.querySelector('.task-list').onchange=async e=>{const checkbox=e.target,code=checkbox.value,value=checkbox.checked;checkbox.disabled=true;try{await api(`/api/events/${event.id}/tasks/${task.id}/students/${code}`,{method:'PUT',body:JSON.stringify({realizada:value})});value?completed.add(code):completed.delete(code);section.querySelector('.task-status').textContent='Seguimiento guardado.';}catch(error){section.querySelector('.task-status').textContent=error.message;}finally{draw();}};
  $('#event-tasks').append(section);draw();
}
const attendanceEditor=document.createElement('section');attendanceEditor.id='attendance-editor';attendanceEditor.hidden=true;
const dateLabel=$('#attendance-page label');dateLabel.before(attendanceEditor);
while(attendanceEditor.nextElementSibling?.tagName!=='H3')attendanceEditor.append(attendanceEditor.nextElementSibling);
const historyPanel=document.createElement('section');historyPanel.id='attendance-history-panel';historyPanel.hidden=true;
$('#attendance-page').append(historyPanel);historyPanel.append($('#attendance-page h3'),$('#attendance-history'));
attendanceEditor.insertAdjacentHTML('beforebegin','<div class="subtabs"><button id="attendance-take-tab" aria-pressed="true">Tomar asistencia</button><button id="attendance-history-tab" aria-pressed="false">Listas tomadas</button></div><div id="attendance-start"><p>Inicia una lista nueva sin alumnos seleccionados.</p><button id="attendance-new">＋ Tomar lista nueva</button></div>');
attendanceEditor.insertAdjacentHTML('afterbegin','<h3 id="attendance-editor-title">Nueva lista</h3>');
$('#attendance-date').value=today();
function attendanceTab(history){
  $('#attendance-take-tab').setAttribute('aria-pressed',String(!history));$('#attendance-history-tab').setAttribute('aria-pressed',String(history));
  historyPanel.hidden=!history;$('#attendance-start').hidden=history;attendanceEditor.hidden=true;
}
$('#attendance-new').onclick=()=>{if(!guard())return;startAttendance(today(),false).catch(e=>alert(e.message));};
$('#attendance-take-tab').onclick=()=>{if(!guard())return;attendanceDirty=false;selected.clear();attendanceTab(false);};
$('#attendance-history-tab').onclick=()=>{if(!guard())return;attendanceDirty=false;showAttendanceHistory().catch(e=>alert(e.message));};
function renderAttendance(){
  const visible=visibleStudents();
  const filtered=$('#attendance-search').value.trim()!=='';
  $('#attendance-all').textContent=filtered?'Seleccionar resultados':'Seleccionar todos';
  $('#attendance-none').textContent=filtered?'Desmarcar resultados':'Limpiar selección';
  $('#attendance-results').textContent=`${visible.length} de ${students.length} alumnos visibles`;
  $('#attendance-list').innerHTML=visible.map(r=>`<label class="attendance-row"><input type="checkbox" value="${esc(r.codigo_local)}" ${selected.has(r.codigo_local)?'checked':''} /> <span>${esc(r.codigo_local)} · ${esc(r.nombre_beneficiario)}</span></label>`).join('')||'<p>No se encontraron alumnos con esa búsqueda.</p>';
  $('#attendance-list').onchange=e=>{e.target.checked?selected.add(e.target.value):selected.delete(e.target.value);attendanceDirty=true;updateCount();}; updateCount();
}
const searchText=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function visibleStudents(){const query=searchText($('#attendance-search').value.trim());return students.filter(r=>searchText(r.codigo_local+' '+r.nombre_beneficiario).includes(query));}
$('#attendance-search').addEventListener('input',renderAttendance);
function updateCount(){ attendanceDirty=selected.size!==savedSelection.size||[...selected].some(code=>!savedSelection.has(code)); $('#attendance-status').textContent=`${selected.size} de ${students.length} presentes${attendanceDirty?' · cambios sin guardar':''}`; }
async function loadAttendance(){
  ++version;attendanceDirty=false;selected.clear();savedSelection.clear();attendanceTab(false);
}
async function showAttendanceHistory(){
  ++version;attendanceDirty=false;selected.clear();savedSelection.clear();attendanceTab(true);
  const history=await api('/api/attendance');
  const months=new Map();
  for(const row of history){const month=row.fecha.slice(0,7);if(!months.has(month))months.set(month,[]);months.get(month).push(row);}
  $('#attendance-history').innerHTML=[...months].map(([month,rows],index)=>`<details class="attendance-month" ${index===0?'open':''}><summary>${esc(new Intl.DateTimeFormat('es-EC',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z')))} <span>· ${rows.length} ${rows.length===1?'lista':'listas'}</span></summary><div class="attendance-month-lists">${rows.map(r=>`<button class="event-card event-tile" data-date="${r.fecha}"><strong>${r.fecha}</strong><p>${r.presentes.length} presentes</p><span>Ver lista →</span></button>`).join('')}</div></details>`).join('')||'<p>Todavía no hay asistencias guardadas.</p>';
  $('#attendance-history').querySelectorAll('[data-date]').forEach(b=>b.onclick=()=>viewAttendance(b.dataset.date).catch(e=>alert(e.message)));
}
async function viewAttendance(date){
  const [people,day]=await Promise.all([api('/api/beneficiaries?estado=todos'),api('/api/attendance/'+date)]);
  $('#attendance-history').innerHTML=`<article class="event-card"><h3>Asistencia del ${date}</h3><p>${day.presentes.length} presentes</p><div class="attendance-actions"><button id="edit-attendance">Editar lista</button><button id="back-attendance" class="secondary">Volver a listas</button></div>${people.sort((a,b)=>a.codigo_local.localeCompare(b.codigo_local)).map(r=>`<p>${day.presentes.includes(r.codigo_local)?'✓ Presente':'— No asistió'} · ${esc(r.codigo_local)} · ${esc(r.nombre_beneficiario)}</p>`).join('')}</article>`;
  $('#edit-attendance').onclick=()=>startAttendance(date,true).catch(e=>alert(e.message));$('#back-attendance').onclick=()=>showAttendanceHistory();
  $('#attendance-history article').insertAdjacentHTML('beforeend','<details class="secondary-details quiet-actions"><summary>Más opciones de esta lista</summary><p>La eliminación de esta lista no se puede deshacer.</p><button type="button" id="delete-attendance" class="tertiary danger">Eliminar lista</button><p id="delete-attendance-status" role="status"></p></details>');
  $('#delete-attendance').onclick=async()=>{
    if(!confirm(`¿Eliminar la lista de asistencia del ${date}? Se borrará el registro de esta fecha. Esta acción no se puede deshacer.`))return;
    $('#delete-attendance').disabled=true;
    try{await api('/api/attendance/'+date,{method:'DELETE'});await showAttendanceHistory();}
    catch(e){$('#delete-attendance-status').textContent=e.message;$('#delete-attendance').disabled=false;}
  };
}
async function startAttendance(date,editing){
  const token=++version;
  attendanceMode=editing?'edit':'new';attendanceTab(false);$('#attendance-start').hidden=true;attendanceEditor.hidden=false;
  $('#attendance-date').value=date;$('#attendance-date').disabled=editing;
  $('#attendance-editor-title').textContent=editing?'Editar lista guardada':'Nueva lista';
  $('#attendance-list').innerHTML='Cargando alumnos…';$('#attendance-save').disabled=true;
  $('#attendance-all').disabled=$('#attendance-none').disabled=true;
  const [people,day]=await Promise.all([api('/api/beneficiaries'+(editing?'?estado=todos':'')),api('/api/attendance/'+date)]);if(token!==version)return;
  students=people.sort((a,b)=>a.codigo_local.localeCompare(b.codigo_local));attendanceDate=date;attendanceDirty=false;
  selected=new Set(editing?day.presentes:[]);savedSelection=new Set(selected);$('#attendance-search').value='';renderAttendance();
  if(!editing&&day.guardada){$('#attendance-list').innerHTML='<p>Ya hay una lista guardada para esta fecha.</p><button id="open-existing-attendance" class="secondary">Abrir lista existente</button>';$('#open-existing-attendance').onclick=()=>{attendanceTab(true);viewAttendance(date);};$('#attendance-status').textContent='Elige otra fecha o abre la lista existente para editarla.';return;}
  $('#attendance-save').disabled=false;$('#attendance-all').disabled=$('#attendance-none').disabled=false;
}
$('#attendance-date').onchange=()=>{if(!guard()){$('#attendance-date').value=attendanceDate;return;}if($('#attendance-date').value)startAttendance($('#attendance-date').value,false).catch(e=>alert(e.message));};
$('#attendance-all').onclick=()=>{visibleStudents().forEach(r=>selected.add(r.codigo_local));renderAttendance();};
$('#attendance-none').onclick=()=>{visibleStudents().forEach(r=>selected.delete(r.codigo_local));renderAttendance();};
$('#attendance-save').onclick=async()=>{const button=$('#attendance-save');button.disabled=true;try{if(!attendanceDate||attendanceDate!==$('#attendance-date').value)throw new Error('Selecciona una fecha y espera a que cargue.');await api('/api/attendance/'+attendanceDate,{method:attendanceMode==='new'?'POST':'PUT',body:JSON.stringify({presentes:[...selected]})});attendanceDirty=false;selected.clear();savedSelection.clear();await showAttendanceHistory();}catch(e){alert(e.message);}finally{button.disabled=false;}};
window.addEventListener('beforeunload',e=>{if(attendanceDirty||eventDirty){e.preventDefault();e.returnValue='';}});
