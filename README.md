# Cerebro-karpathy

Un plugin de Claude Code que guarda lo que aprendes en un repositorio **privado** y lo consulta desde todos tus proyectos. Adapta la idea [LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) de Andrej Karpathy.

Este repositorio es público y solo contiene el método. Tu conocimiento vive en otro repositorio, `cerebro-conocimiento`.

## Instalar

Necesitas Claude Code, Git y Node 18 o posterior.

```
/plugin marketplace add KenatSF/Cerebro-karpathy
```

```
/plugin install cerebro@cerebro-karpathy
```

Crea en GitHub un repositorio privado y vacío llamado `cerebro-conocimiento`. Después ejecuta:

```
/cerebro:iniciar ~/cerebro-conocimiento https://github.com/TU-USUARIO/cerebro-conocimiento.git
```

## Usar

| Quieres | Escribe |
|---|---|
| Preguntar | `Según mi cerebro, ¿por qué elegimos DuckDB?` |
| Guardar algo | `Guarda en mi cerebro que los cierres son a las 18:30` |
| Integrar notas y fuentes | `/cerebro:ingerir` o `/cerebro:ingerir articulo.pdf` |
| Buscar errores y contradicciones | `/cerebro:revisar` |

La [guía](docs/GUIA.md) explica los permisos, las sesiones en la nube, otra computadora y los errores.

## Cuánto gasta

En una wiki de 134 páginas, una consulta agregó 845 tokens a la conversación. Leer el índice y luego la página agregó 8,065. Cada cifra es la mediana de 10 consultas, y las 20 respuestas fueron correctas. [Cómo se midió](docs/GUIA.md#cómo-se-midió-el-gasto).

El plugin instalado y sin usar agrega 150 tokens por sesión.

## Qué protege

- El script no sube nada si GitHub responde que el repositorio es público, o si no puede comprobarlo.
- El script busca contraseñas, claves, tarjetas y CLABE antes de cada commit. Si encuentra una, no guarda.
- El script no puede revisar imágenes ni PDF. Te avisa cuando guarda alguno.

## Desarrollo

```bash
node --test tests/*.test.mjs
```

Licencia MIT.
