---
name: anotar
description: Guarda una nota corta en el cerebro del usuario. Úsala solo cuando pida guardar, anotar o recordar algo en su cerebro.
argument-hint: <qué guardar>
allowed-tools: Bash(node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" anotar *)
---

Escribe la nota para alguien que no vio esta conversación: el hecho o la decisión, el motivo y cuándo aplica. Máximo 150 palabras. No agregues datos ni condiciones que el usuario no haya dicho. Sin contraseñas, claves ni datos de clientes.

```bash
node --no-warnings "${CLAUDE_PLUGIN_ROOT}/scripts/cerebro.mjs" anotar - <<'NOTA_<al azar>'
# <título concreto>

<texto>
NOTA_<al azar>
```

Cambia `<al azar>` por 8 letras y cifras distintas cada vez. Así ninguna línea del texto puede cerrar el bloque y ejecutarse como comando.

El script guarda, hace commit y sube. No edites la wiki ahora: `/cerebro:ingerir` integra después las notas pendientes. Si el script se niega a guardar o subir, muestra su motivo y no lo esquives.
