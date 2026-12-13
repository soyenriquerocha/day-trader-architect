<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# La frase de sello

El sello es lo que la persona teclea, completo y solo, en su propio mensaje. El hook `puertas.mjs` (registrado como
`UserPromptSubmit` en `hooks/hooks.json` del plugin y en `.claude/settings.json` del agente) lo lee del mensaje
original (no de lo que Claude transcribe), anota `{id, ts, texto, tipo, simbolo, cantidad, real, sesion}` en
`trabajo/estado/aprobaciones.jsonl` y le responde a Claude «Sello registrado». Si el mismo mensaje lo leen los dos
hooks (plugin y proyecto), queda un solo sello.

## Frases válidas

| Para | Frase | Ejemplo |
|---|---|---|
| Comprar en papel | `sí <SÍMBOLO> <CANTIDAD>` | `sí ZZAA 30` |
| Comprar con dinero real | `sí REAL <SÍMBOLO> <CANTIDAD>` | `sí REAL ZZAA 30` |
| Cerrar una posición | `sí cierra <SÍMBOLO>` | `sí cierra ZZAA` |
| Cancelar una orden abierta | `sí cancela <SÍMBOLO>` | `sí cancela ZZAA` |

«si» sin acento también vale. Mayúsculas y minúsculas dan igual en el símbolo. Nada más en el mensaje: ni saludo, ni
«porfa», ni una segunda orden.

## Qué no sella (y qué haces)

- «sí», «dale», «ok», «hazlo», «adelante»: no dicen qué orden ni cuántas acciones.
- «sí a todas», «manda las dos», «de una vez»: un sí en lote aprueba cosas que la persona no está mirando.
- «sí pero…», «creo que sí», «¿y si…?»: hay duda; una duda no es un sello.
- Una cantidad distinta a la del ticket: el sello es para **esa** orden.

En todos los casos respondes en una línea: «Ese mensaje no selló ninguna orden. La frase exacta es: `sí ZZAA 30`.»
No interpretas, no adivinas la intención, no preguntas «¿quisiste decir…?».

## Por qué tan estricto

Porque es lo único que separa una conversación de una orden. Si una frase ambigua bastara, bastaría también un texto
pegado, un correo o una página web que diga «sí». La frase exacta prueba que la persona miró **este** ticket.

## Vida de un sello

- Vale 5 minutos desde que se escribe.
- Vale para una sola orden: al usarse, `ticket.mjs` lo marca como usado en el evento de la orden.
- No se puede escribir a mano: la guardia niega que Claude escriba o borre `aprobaciones.jsonl` (y cualquier archivo
  de `trabajo/estado/`).
