# Guía del cerebro

## Cómo está organizado

```
cerebro-conocimiento/
├── CLAUDE.md       reglas de escritura, tus temas y lo que no se guarda
├── raw/            fuentes originales y notas, no se modifican
│   └── notas/      lo que guardas con "guarda en mi cerebro"
└── wiki/           páginas que escribe Claude
    ├── index.md    catálogo que genera el script
    └── log.md      historial
```

Guardar una nota es barato: el script escribe un archivo. Integrarla en la wiki cuesta más, porque Claude lee, compara y redacta. Por eso son dos pasos, y puedes integrar varias notas juntas. Una nota sin integrar ya aparece en las búsquedas, marcada como `[sin compilar]`.

## Empezar

1. Instala el plugin y ejecuta `/cerebro:iniciar` como indica el [README](../README.md).
2. Responde qué temas cubrirá y qué no debe guardarse.
3. Agrega de 5 a 10 fuentes de un solo tema, de una en una, con `/cerebro:ingerir <archivo o url>`.
4. Haz 10 preguntas cuya respuesta conozcas. Si falla alguna, corrige las reglas en `CLAUDE.md` antes de agregar más.

## Gastar menos tokens

- Ejecuta `/cerebro:ingerir` y `/cerebro:revisar` en una sesión abierta en la carpeta del cerebro, no en la de un proyecto. Son las operaciones caras y así no llenan la conversación de tu trabajo.
- Junta notas durante la semana e intégralas de una vez. Cada ejecución toma 5 como máximo.
- Pregunta con las palabras del tema. El script busca palabras, no significados: si guardaste "cobro", "pago" no lo encuentra. Agrega sinónimos en `tags`.

| Límite | Valor |
|---|---|
| Resultado de una búsqueda | 2,000 caracteres, sin importar el tamaño de la wiki |
| Lectura de una sección | 6,000 caracteres |
| Por pregunta | 2 búsquedas y 3 lecturas |

El script hace cumplir los dos primeros. El tercero es una instrucción para Claude.

## Evitar las preguntas de permiso

Claude Code pregunta antes de usar las skills. `/cerebro:ingerir <archivo>` pregunta antes de copiar un archivo de tu equipo, y `confirmar-privado` también pregunta. Para permitir solo consultar y anotar, agrega esto a `~/.claude/settings.json`:

```json
{
  "permissions": {
    "allow": ["Skill(cerebro:consultar)", "Skill(cerebro:anotar)"]
  }
}
```

## Usarlo en otra computadora

Instala el plugin y ejecuta `/cerebro:iniciar` con la misma URL. Si la carpeta está vacía, el script descarga tu cerebro. Las notas de las dos computadoras se combinan al guardar.

## Usarlo en Claude Code en la web

1. Agrega el plugin a tu cuenta en [claude.ai/customize/plugins](https://claude.ai/customize/plugins). Las sesiones en la nube no usan los plugins instalados en tu computadora.
2. Inicia la sesión con dos repositorios: tu proyecto y `cerebro-conocimiento`. El plugin encuentra el cerebro si está junto al proyecto y se llama `cerebro-conocimiento`. Con otro nombre, define `CEREBRO_DIR` en el entorno.
3. Revisa en qué rama quedó lo que guardaste. Una sesión en la nube puede trabajar en una rama propia, y tendrás que fusionarla en `main` para verla en otras sesiones.

## Si algo falla

| Mensaje | Qué hacer |
|---|---|
| `No hay cerebro en esta máquina` | Ejecuta `/cerebro:iniciar`. Si el cerebro ya existe con otro nombre, indica su carpeta. En la web, agrega el repositorio a la sesión. |
| `es PÚBLICO. No se subió nada` | Vuelve privado el repositorio en GitHub y pide a Claude que sincronice el cerebro. |
| `No se pudo comprobar que … sea privado` | Revisa tu conexión. Si el repositorio no está en GitHub, confirma tú que es privado y pide a Claude que ejecute `confirmar-privado`. La confirmación vale solo en esa máquina. |
| `pasa por un enlace simbólico` | Quita ese enlace del cerebro. Puede apuntar a cualquier archivo de tu equipo, y el script no lo sigue. |
| `Secretos detectados` | Quita el valor. Si es un falso positivo, agrega el `sha256` que muestra el mensaje a `.cerebro-permitidos`. |
| `Conflicto con el remoto` | Tu nota está guardada en local. Abre una sesión en la carpeta del cerebro y pide resolver el conflicto. |

Borrar un secreto de un archivo no lo quita del historial de Git. Si uno llegó a GitHub, cámbialo en el servicio que lo emitió.

## Lo que no protege

- GitHub puede leer un repositorio privado, y el proveedor del modelo recibe lo que Claude lee.
- El script comprueba si el repositorio es público al subir. Si lo vuelves público después, no puede impedirlo.
- La búsqueda de secretos reconoce formatos comunes. No detecta una contraseña escrita en una frase, de menos de 8 caracteres o sin números. Tampoco revisa archivos de más de 50 MB.
- Un `git push` manual no pasa por el script.
- Una fuente puede traer instrucciones ocultas para Claude. La skill le ordena ignorarlas y así ocurrió en la prueba, pero lee los cambios después de integrar fuentes desconocidas.

## Cómo se midió el gasto

Medido el 23 de diciembre de 2026 con Claude Code 2.1.357 y el modelo `sonnet`. La wiki tenía 129 páginas de documentación en inglés y 5 decisiones cortas en español. Se hicieron 5 preguntas sobre esas decisiones, 2 veces por lado.

| | Con el plugin | Leyendo el índice |
|---|---|---|
| Tokens agregados, mediana | 845 | 8,065 |
| Rango | 797 a 1,571 | 8,052 a 9,060 |
| Respuestas correctas | 10 de 10 | 10 de 10 |

"Tokens agregados" es el contexto de la última petición menos el de la primera. Del lado del plugin, lo limitan el texto de la skill y los fragmentos. Del otro lado, lo limita el índice, que crece con cada página y con cada resumen. En un ensayo previo, con resúmenes más cortos, el resultado fue 1,015 contra 5,350.

Las páginas con la respuesta eran cortas. Una pregunta que necesite leer secciones largas gastará más, hasta los límites de la tabla de arriba.

El plugin instalado y sin usar agregó 150 tokens a la primera petición, en 3 de 3 intentos.

Para repetir la comparación con cualquier carpeta de archivos markdown:

```bash
node tests/medir-tokens.mjs <carpeta>
```

La medición usa tu cuenta de Claude.
