---
name: iniciar
description: Crea el cerebro o conecta esta computadora con uno existente.
argument-hint: "[carpeta] [url del repo privado]"
disable-model-invocation: true
allowed-tools: Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" iniciar *) Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" estado) Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" guardar iniciar *)
---

Argumentos: $ARGUMENTS

`C` es `node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs"`. Escribe cada argumento variable entre comillas simples y quita las comillas simples que contenga. Entre comillas dobles, el shell ejecuta lo que haya en `$()` o entre acentos graves.

1. Carpeta: la que indique el usuario o `~/cerebro-conocimiento`. No uses una carpeta dentro de otro proyecto.
2. Si el usuario ya tiene el cerebro en GitHub y la carpeta no existe aquí, clónalo primero en esa carpeta.
3. Ejecuta `C iniciar '<carpeta>'`. Si hay URL, agrega `--remoto '<url>'`.
4. Si no hay URL, explica que el conocimiento quedó solo en este equipo. Para respaldarlo debe crear en GitHub un repositorio **privado** y vacío llamado `cerebro-conocimiento` y repetir `/cerebro:iniciar <carpeta> <url>`.
5. Si es un cerebro nuevo, pregunta en un solo mensaje qué temas cubrirá y qué no debe guardarse. Escribe la respuesta en las secciones **Temas** y **No guardar** de su `CLAUDE.md`. Luego ejecuta `C guardar iniciar 'temas y límites'`.
6. Ejecuta `C estado` y resume el resultado en dos líneas.

Si el script responde que el repositorio es público, detente. El usuario debe volverlo privado. No uses `confirmar-privado` sin su confirmación.
