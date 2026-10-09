# Aplicación local MQV

## Abrir

La forma más simple es hacer doble clic en `Abrir MQV.command` dentro de esta carpeta. La primera vez macOS podría pedir confirmación para abrirlo.

También puedes iniciarla desde Terminal:

```bash
cd /Users/bertil-pc/Documents/compassion-mqv-app
npm start
```

Luego abre `http://127.0.0.1:4173` en el navegador.

En el primer arranque, la aplicación importa el CSV corregido desde Descargas y crea la base local en `data/compassion-mqv.sqlite`. Los cambios posteriores quedan en SQLite; usa **Exportar respaldo CSV** para descargar una copia actualizada.

Para reiniciar completamente con el CSV original, cierra la aplicación y elimina únicamente `data/compassion-mqv.sqlite`.
