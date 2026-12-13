# Seguridad

## Cómo reportar un problema
Si encuentras una falla de seguridad (por ejemplo, una forma de que el agente publique, mande mensajes o gaste sin tu
«sí», o de que lea tu `.env`), **no abras un issue público**. Usa el reporte privado de GitHub:
pestaña **Security → Report a vulnerability** en
[github.com/soyenriquerocha/day-trader-architect](https://github.com/soyenriquerocha/day-trader-architect/security/advisories/new).

Incluye qué escribiste, qué pasó y qué esperabas. Nunca mandes llaves reales: si una se filtró, cámbiala primero en su
servicio. Te respondo en cuanto pueda y te aviso cuando salga el arreglo.

## Qué protege la guardia
La guardia (`scripts/guardia.mjs`) es un hook (un programa que corre antes de cada acción de Claude) que viene con el
plugin. Hace esto:

- **Pide aprobación** antes de cualquier acción con efecto afuera: publicar, mandar mensajes, gastar dinero o
  créditos, desplegar, y lo propio de trading: mandar, cerrar o cancelar una orden con la skill `ticket` (en tu
  cuaderno o en tu broker), usar una herramienta de órdenes de cualquier broker conectado por MCP, cambiar una lista
  de seguimiento del broker y cambiar `memoria/limites.json`. Claude Code te muestra la pregunta y tú decides. Para
  órdenes, el comando además debe traer `ARQ_SI=1`; sin eso, se niega.
- **Se niega siempre** (aunque lo apruebes, dentro de lo que sus reglas alcanzan a ver): cerrar o cancelar todo de un golpe; opciones, cripto, futuros y divisas;
  vender en corto; cambiar la configuración de tu cuenta del broker; llamar a la API del broker a mano; órdenes en
  segundo plano, en bucle, encadenadas o programadas; poner `ALPACA_PAPER_TRADE` en falso; aflojar tus límites
  (apagar el modo papel o el stop, encender cortos, margen, opciones o cripto); escribir, mover o borrar el archivo de
  sellos (`trabajo/estado/aprobaciones.jsonl`), el permiso del hook o la evidencia de las puertas (`riesgo-`, `orden-` y
  `ticket-*.json`, todo `trabajo/estado/`), también entrando con `cd`, por su nombre suelto o con comodines (`aprob*`);
  borrar o mover `trabajo/` o `memoria/`; tocar `ALPACA_PAPER_TRADE` o `ALPACA_TOOLSETS` en `.mcp.json`; poner
  `ARQ_PRUEBAS`; navegadores automáticos y endpoints no oficiales sobre portales financieros.
- **El hook `scripts/puertas.mjs`** hace lo que una regla de texto no puede ver: anota tu frase de sello cuando tú la
  tecleas (UserPromptSubmit); niega una orden en segundo plano (`run_in_background`) o desde un subagente; niega
  cualquier comando que nombre `ticket.mjs` y no sea su forma exacta, y solo ante la forma exacta de una orden deja un
  permiso de un solo uso que `ticket.mjs` exige y borra (cualquier otra llamada lo revoca); niega escribir por la
  terminal en `memoria/`, `trabajo/`, `.mcp.json` y `.claude/`, y editar `.claude/hooks` o `.claude/settings`; niega
  un Edit de `.mcp.json` que cambie el modo papel o los grupos del conector; trata como orden toda herramienta MCP que
  no empiece por un verbo de lectura y nombre órdenes, operaciones o posiciones (o reciba símbolo con cantidad o lado),
  y fuera de la carpeta de un agente no niega comercio que no es de un broker; niega una
  herramienta de órdenes de un broker MCP que no coincida con el ticket sellado (símbolo, lado, cantidad, límite, una
  sola vez), una venta sin cierre sellado y un cambio de orden; y niega un Edit parcial de `memoria/limites.json` o
  un Write que afloje cualquier límite (`paper`, `require_stop`, permisos, porcentajes, `real.*`, `acepto_techos`,
  destino, horario, bloqueados).
- **Se niega** a las acciones con efecto cuando Claude corre sin supervisión: en modo `bypassPermissions` o `dontAsk`,
  o con `claude -p`. Ahí no hay nadie para decir «sí», así que la respuesta es no.
- **Protege tus llaves**: frena lecturas de `.env` y búsquedas amplias que lo incluirían.

Las reglas exactas de este plugin están en `scripts/guardia-reglas.json`. La carpeta del agente trae una copia idéntica
en `.claude/hooks/`, así que sigue protegida aunque uses las skills sin el plugin.

## Las tres puertas de una orden
| Puerta | Evidencia | Quién la comprueba |
|---|---|---|
| 1 · Riesgo PASA | `riesgo-<SIM>.json` con huella, vigente 20 minutos, atada a tus límites y hecha con el reloj real | el script de `ticket` (y `puertas.mjs` para un broker MCP); la guardia niega que Claude escriba ese archivo |
| 2 · Tu «sí» para ESA orden | la frase exacta que tecleas tú (`sí ZZAA 30`), para ese símbolo y esa cantidad, de hace menos de 5 minutos y de un solo uso | `puertas.mjs` la anota; el script de `ticket` la exige; la guardia niega que Claude escriba ese archivo |
| 3 · Aprobación de la guardia | la tarjeta de permiso con el comando o la herramienta exacta | `guardia.mjs` + `guardia-reglas.json` |

## Qué no protege
- Es una red contra accidentes, no una caja fuerte. Claude corre con los permisos de tu usuario: un programa escrito a
  propósito para saltarse las reglas (por ejemplo, uno que Claude escriba y luego corra) puede escapar a lo que una
  regla de texto o un hook alcanzan a ver. Por eso las puertas se dicen en voz alta y tú apruebas cada tarjeta: si una
  tarjeta no es la orden que esperabas, no la apruebes. Si encuentras un camino así, repórtalo en privado.
- Lo que apruebas tú: si dices «sí», la acción pasa.
- Las skills copiadas con `exportar` a una carpeta **sin** agente instalado: ahí no hay guardia del proyecto.
- Un broker que conectes por fuera de este proyecto, los errores de tu broker y la calidad de los datos de mercado.
- Tu cuenta, tu computadora o los servicios que conectes: cuida tus llaves y usa permisos mínimos en cada servicio.

## Versiones con soporte
Solo la última versión publicada recibe arreglos de seguridad. Actualiza con
`claude plugin update day-trader-architect@day-trader-architect`.
