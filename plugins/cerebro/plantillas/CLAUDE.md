# Reglas del cerebro

Este repositorio es privado. `raw/` guarda las fuentes y no se modifica. `wiki/` contiene lo aprendido. El script genera `wiki/index.md` y escribe `wiki/log.md`.

## Temas

Sin definir.

## No guardar

- Contraseñas, claves, tokens y datos de tarjetas o cuentas.
- Datos personales de clientes.

## Páginas

Una página por concepto, entidad, comparación o decisión, en `wiki/<nombre-en-minusculas>.md`. Escribe en español y conserva los términos técnicos en su idioma.

```markdown
---
titulo: Nombre concreto
resumen: La respuesta en una frase, no una descripción de la página.
tipo: concepto
tags: [tema, otro]
fuentes: [raw/2026-01-31-ejemplo.md]
actualizado: 2026-01-31
---

Lo esencial en dos o tres frases.

## Título que responde a una pregunta
```

- `tipo` es `concepto`, `entidad`, `comparacion`, `decision` o `fuente`.
- La búsqueda devuelve secciones sueltas. Cada una debe entenderse sola y tener menos de 1500 caracteres.
- Escribe en `resumen`, `tags` y títulos las palabras con las que buscarías la página.
- Divide una página cuando pase de 8000 caracteres.
- Enlaza las páginas relacionadas con enlaces markdown relativos.
- Distingue lo que dice la fuente de lo que tú deduces.
- Si dos fuentes se contradicen, conserva ambas con su fecha.
- Resume con tus palabras. No copies la fuente.
