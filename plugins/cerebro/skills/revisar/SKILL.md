---
name: revisar
description: Revisa la salud del cerebro. Corrige enlaces y busca contradicciones en lo que cambió.
disable-model-invocation: true
allowed-tools: Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" sincronizar) Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" estado) Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" revisar) Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" revisar --cambiadas) Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" buscar *) Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" leer *) Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" guardar revisar *)
---

`C` es `node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs"`. Escribe cada argumento variable entre comillas simples y quita las comillas simples que contenga. Entre comillas dobles, el shell ejecuta lo que haya en `$()` o entre acentos graves.

1. Ejecuta `C sincronizar`, `C estado` y `C revisar`. Corrige los errores. En los avisos, enlaza las páginas huérfanas y divide las demasiado largas.
2. Ejecuta `C revisar --cambiadas`. Son las páginas que cambiaron desde la última revisión.
3. Por cada una, hasta 15, ejecuta `C buscar` con su título y compárala solo con las páginas relacionadas que aparezcan. Busca contradicciones, duplicados y datos que ya vencieron.
4. No decidas una contradicción por tu cuenta. Muestra ambas versiones con sus fuentes y pregunta cuál vale. No borres páginas sin confirmación.
5. Ejecuta `C guardar revisar '<resumen>'`.
6. Informa en menos de 8 líneas: corregido, por decidir y pendientes.
