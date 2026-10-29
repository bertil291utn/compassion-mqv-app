# Aplicación local MQV

## Abrir

La forma más simple es hacer doble clic en `Abrir MQV.command` dentro de esta carpeta. La primera vez macOS podría pedir confirmación para abrirlo.

También puedes iniciarla desde Terminal:

```bash
cd /Users/bertil-pc/Documents/compassion-mqv-app
npm start
```

Luego abre `http://127.0.0.1:4173` en el navegador.

En el primer arranque, la aplicación importa el CSV corregido desde Descargas y crea la base local en `data/compassion-mqv.sqlite`. Los cambios posteriores quedan en SQLite. Al pie de la app puedes descargar el respaldo completo (alumnos, eventos, asistencia y plantillas) o el CSV escolar.

Home muestra el directorio y las fichas personales. Eventos contiene el inicio del período escolar 2026–2027 con sus 35 participantes y el seguimiento de apoyos y entregas. Se inicia archivado y puede reactivarse para editarlo. La fecha de creación del 1 de septiembre de 2026 es estimada.

Eventos separa Activos y Archivados en tarjetas, ordenadas por fecha de creación (la más reciente primero). Crear evento permite definir nombre, notas, fecha, tipo (General o Cartas) y participantes. Los eventos incluyen observaciones por participante; los de tipo Cartas añaden el tipo de carta de cada alumno (Programada, Respuesta, Salida, Regalo grande o Regalo pequeño), definido en la tabla `letter_types`. También tienen el panel "Carta completada" para marcar a cada alumno como Completa o Incompleta y filtrar quién falta.

Asistencia separa Tomar asistencia y Listas tomadas. Una lista nueva comienza vacía; al guardar se cierra y aparece en el historial. Desde allí se puede consultar y editar cada fecha. Solo se permite una lista por fecha.

La migración conserva los datos originales y se respaldó en `data/compassion-mqv.before-events-20261008.sqlite`. Las pruebas de eventos y asistencia se ejecutan con `node test-events.mjs`, sobre una copia temporal de ese respaldo.
