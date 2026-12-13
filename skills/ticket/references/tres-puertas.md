<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Las tres puertas de una orden

Una orden existe solo si pasa las tres, en este orden. Cada una la comprueba **código distinto**, así que un error
de Claude (o un texto engañoso dentro de un archivo) no alcanza para abrirlas por accidente. Son una red contra
accidentes, no una caja fuerte: Claude corre con los permisos de tu usuario, y un programa escrito a propósito para
saltárselas podría escapar a lo que un hook alcanza a ver. Por eso cada orden se cuenta en voz alta y la persona
aprueba la tarjeta.

| Puerta | Evidencia | Quién la comprueba |
|---|---|---|
| 1 · Riesgo en PASA | `trabajo/<fecha>-sesion/riesgo-<SIM>.json` con veredicto PASA, vigente 20 minutos, con la misma huella que la orden, atado a la versión actual de `memoria/limites.json` y hecho con el reloj real (no de práctica). La guardia y `puertas.mjs` niegan que Claude escriba `riesgo-`, `orden-` y `ticket-*.json` o algo de `trabajo/estado/`, también con `cd`, por nombre suelto o con comodines | `ticket.mjs` (y el hook `puertas.mjs` cuando la orden va por un broker conectado como MCP: compara la llamada con la autorización del ticket sellado) |
| 2 · Sello de la persona | una línea en `trabajo/estado/aprobaciones.jsonl` escrita por el hook con lo que la persona tecleó: mismo símbolo, misma cantidad, de hace menos de 5 minutos, sin usar | `puertas.mjs` la escribe; `ticket.mjs` la exige; la guardia niega que Claude escriba ese archivo |
| 3 · Aprobación de la guardia | la tarjeta de permiso con el comando exacto; sin persona delante (modos sin permisos, `claude -p`, tareas programadas) se niega. Además, `puertas.mjs` solo deja un permiso de un solo uso (`trabajo/estado/permiso-orden.json`, 3 minutos) cuando ve el comando en su forma exacta, y cualquier otra forma de nombrar `ticket.mjs` se niega | `guardia.mjs` + `guardia-reglas.json`; el permiso, `puertas.mjs` y `ticket.mjs` |

## Qué revisa `enviar`, en orden

Falla cerrado: al primer problema sale con 1 y no manda nada.

1. Corre con `ARQ_SI=1` (lo exige la guardia; sin la variable el comando ni siquiera se ofrece), en primer plano y no
   desde un subagente (lo niega `puertas.mjs`), sin `--ahora` ni `--offline`.
2. Trae el permiso de un solo uso que dejó `puertas.mjs` al ver el comando exacto
   `ARQ_SI=1 node "<ruta>/skills/ticket/scripts/ticket.mjs" enviar --simbolo SIM`, del mismo subcomando y símbolo y
   de hace menos de 3 minutos. Se borra al leerlo. Una invocación indirecta (el subcomando en una variable, una copia
   del script, otro programa que lo importa) no lo trae.
3. `memoria/limites.json` existe y es válido.
4. Hay `riesgo-<SIM>.json` en PASA, no venció y no es de práctica.
5. La huella de la orden de hoy es la misma que revisó `riesgo` (la orden no cambió) y los límites son los mismos.
6. Hay un ticket `listo` de esa orden (se mostró antes).
7. Hay un sello para ese símbolo y esa cantidad, de hace menos de 5 minutos y sin usar. Si la orden es de dinero
   real, el sello debe traer la palabra REAL.
8. No es un duplicado: esa huella no se envió antes.
9. Si es dinero real: los interruptores de `references/dinero-real.md`, todos.

## Por qué 20 y 5 minutos

- **20 minutos para el riesgo**: dos velas de 10. Alcanza para leer el ticket con calma; más tarde, el precio ya es
  otro y la revisión ya no describe la orden.
- **5 minutos para el sello**: un «sí» de hace rato ya no es un «sí» a este precio.

## Por qué la huella

Es una firma corta (20 caracteres: los primeros de un sha256) calculada con la versión de la fórmula, la fecha de la
sesión, el símbolo, el lado, la cantidad, el precio límite, el stop, el objetivo, el modo y la huella de los límites.
El tipo, la vigencia y el destino no entran en la huella, pero `enviar` comprueba aparte que sigan iguales a los del
ticket mostrado. Si alguien cambia un número después del PASA, la huella deja de coincidir y hay que volver a `riesgo`.
En Alpaca la huella va como `client_order_id`: si por error se manda dos veces, el broker rechaza la segunda.
