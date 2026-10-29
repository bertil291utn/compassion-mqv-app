# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Comandos

- `npm start` — inicia el servidor en `http://127.0.0.1:4173` (`PORT` lo cambia). `Abrir MQV.command` hace lo mismo y abre el navegador.
- `node test-events.mjs` — única suite de pruebas (script con `node:assert`, sin framework). Trabaja sobre una copia temporal de `data/compassion-mqv.before-events-20261008.sqlite`, así que no toca la base real. Imprime `PASS: ...` si todo pasa.
- No hay build, linter ni dependencias npm. Requiere un Node con `node:sqlite` (`DatabaseSync`, experimental).

Variables de entorno de `server.mjs`:
- `MQV_DATABASE` — ruta de la SQLite (por defecto `data/compassion-mqv.sqlite`).
- `MQV_SEED_CSV` — CSV para el primer arranque (por defecto `~/Downloads/compassion-mqv-base-datos-corregido.csv`).
- `MQV_NO_LISTEN=1` — importa `server.mjs` sin escuchar; las pruebas importan `{ server, db }` y escuchan en un puerto aleatorio.

## Arquitectura

**Backend (`server.mjs`)**: servidor `node:http` sin framework. Un único handler enruta a mano por `pathname` y método bajo `/api/*`; el resto sirve archivos estáticos de `public/`. Las excepciones se devuelven como JSON `{ error }` con 500.

**Esquema y migraciones**: viven al inicio de `server.mjs` y se ejecutan en cada arranque, por lo que deben ser idempotentes: `CREATE TABLE IF NOT EXISTS`, columnas nuevas vía `PRAGMA table_info` + `ALTER TABLE`, y migraciones de datos condicionadas (siembra del evento 1 desde `beneficiaries`, separación de notas, tarea "Encuesta de línea base").

**Modelo de datos**:
- `beneficiaries` — ficha del alumno (clave `codigo_local`).
- `events` + `event_students` — los datos de cada alumno en un evento se guardan como JSON en `datos`; `activo` marca participación. `events.tipo` es `general` o `cartas`; el listado se ordena por `fecha_creacion` descendente.
- `letter_types` — catálogo fijo de tipos de carta (sembrado en la migración). En eventos `cartas`, cada participante guarda `tipo_carta` (una clave del catálogo) dentro de `datos`; el servidor la valida. Todo evento `cartas` recibe automáticamente la tarea "Carta completada" (`ensureLetterTask`), que la UI muestra como Completa/Incompleta con filtro.
- `event_tasks` + `task_progress` — tareas por evento y avance por alumno.
- `attendance` — una fila por fecha; `presentes` es un array JSON de códigos.
- `letter_templates` — plantillas de cartas.

**Reglas de negocio que cubren las pruebas**:
- Un evento `archivado` rechaza ediciones con 409; hay que reactivarlo (`estado: 'activo'`).
- Una sola lista de asistencia por fecha (POST duplicado → 409); fechas o códigos inválidos → 400.
- `observaciones` (nota del evento, en `datos`) y `observaciones_personales` (ficha) son independientes.
- Quitar un alumno de un evento conserva su progreso de tareas si se vuelve a añadir.

**Frontend (`public/`)**: JS vanilla con módulos ES, sin build. `app.js` define `fields` (campo, etiqueta, tipo de input) y exporta helpers (`api`, `buildInput`, `escapeHtml`) que usa `sections.js` para Eventos y Asistencia. Tres `<main>` (home, events, attendance) se alternan con botones `data-page`. Fechas locales en zona `America/Guayaquil`.

**Listas de campos duplicadas**: `fields` existe en `server.mjs` y en `public/app.js`. Los campos de evento se derivan por posición (desde `apoyo_escolar_usd` en el servidor, `fields.slice(12)` en el cliente), así que añadir o reordenar campos exige actualizar ambos lados.

**Exportes**: `/api/export` genera el CSV escolar (BOM, separador `;`, CRLF); `/api/backup` devuelve un JSON con alumnos, eventos, asistencia y plantillas.

## Convenciones

- `data/compassion-mqv.sqlite` es la base real y está versionada. Antes de una migración se guarda una copia `data/compassion-mqv.before-<cambio>-<AAAAMMDD>.sqlite`.
- Interfaz, datos y nombres de dominio en español. El código usa estilo compacto (líneas largas, pocos comentarios).
