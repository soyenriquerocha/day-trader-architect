# Cambios

Todo cambio que notes va aquí, en español y en palabras simples. Formato:
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/), versiones [semver](https://semver.org/lang/es/).

## [1.0.2] · 2026-12-25

### Arreglado
- La guardia ya no frena una búsqueda en tu código cuando la frase termina en espacio (`grep -rn "def " src/`): la
  confundía con buscar en toda la carpeta. Lo que toca tu archivo de llaves se sigue frenando.

## [1.0.1] · 2026-12-13

### Cambiado
- Portada nueva con el estilo de tododeia: el nombre del producto en grande («Day Trader Architect»), el color
  de la herramienta, los íconos 3D y el monito de tododeia. Una sola portada sirve para tema claro y oscuro, con versión
  quieta para quien pidió menos movimiento.
- El README ahora explica con imágenes: la conversación de ejemplo, cómo funciona en 5 pasos, la carpeta que te arma,
  las skills en tarjetas y qué hace la guardia. El texto original sigue ahí, plegado debajo de cada imagen.
- `assets/social-preview.png` nuevo, a partir de la portada.

## [1.0.0] · 2026-12-12

### Agregado
- `empezar`: te entrevista (3 mensajes, máximo 3 preguntas cada uno) y arma en tu proyecto tu copiloto de trading:
  `CLAUDE.md` con tus límites duros, `memoria/limites.json`, perfil, setups, reglas, los subagentes gestor-de-riesgo y
  analista-fundamental, la guardia del proyecto y permisos sanos. Arranca en modo papel. Primero te muestra el plan con
  los límites en dinero y escribe solo con tu «sí». Incluye `revisar-limites.mjs`, que comprueba tus límites.
- `evolucionar`: mide tu R por setup, hora, día y conducta con `resumen.mjs`, te propone cambios (solo apretar
  límites) y los aplica con tu «sí». Incluye una plantilla para programarlo cada viernes.
- `exportar`: copia las skills a tu proyecto para usarlas sin el plugin.
- `escaner`: marca qué acciones de tu lista cumplen una regla de precio y volumen hoy, y el nivel a vigilar.
- `noticias`: junta titulares y avisos de la SEC de tus acciones, sin repetir lo ya visto.
- `entrada`: confirma una ruptura con una vela cerrada, o te avisa cuando pase.
- `salida`: arma stop, objetivo y hora de salida forzada.
- `simulador`: repite tu plan miles de veces sobre el pasado reciente y da un veredicto en palabras fijas.
- `riesgo`: pasa cada orden por 15 revisiones de tus límites y responde PASA o NO PASA.
- `tamano`: calcula cuántas acciones caben en tu plan y cuál de tus límites mandó.
- `ticket`: solo la invocas tú; muestra la orden y la manda a tu cuaderno de papel o a tu broker con tu frase de sello
  y tu aprobación.
- `alertas`: avisos por precio y por hora; nunca manda órdenes.
- `analista`: ficha de una empresa con lo que reportó a la SEC.
- `congreso`: divulgaciones públicas de operaciones de congresistas de EE.UU., con su retraso.
- Agentes del plugin: `revisor`, `gestor-de-riesgo` y `analista-fundamental`.
- La guardia con reglas de trading: pide tu aprobación antes de cada orden y de cambiar tus límites, niega órdenes
  masivas, derivados, cortos, órdenes en segundo plano y pasar a dinero real, y se niega si Claude corre sin
  supervisión. Reconoce el comando de una orden con cualquier comillado, orden de opciones o subcomando escondido en
  una variable, y las herramientas de órdenes de cualquier broker MCP; niega escribir, mover o borrar a mano la
  evidencia de las puertas (también con `cd`, por nombre suelto o con comodines) y tocar el modo papel en `.mcp.json`.
  Viaja también dentro de la carpeta de tu agente.
- Hook `scripts/puertas.mjs` (en el plugin y en la carpeta del agente): anota tu frase de sello cuando tú la tecleas;
  niega órdenes en segundo plano o desde un subagente; solo deja a `ticket` un permiso de un solo uso cuando ve el
  comando exacto de la orden (cualquier otra forma de correr `ticket.mjs` se niega); comprueba que una orden por un
  broker MCP sea la del ticket sellado (una sola vez); no deja aflojar `memoria/limites.json`, ni editar `.claude/hooks`
  o `.claude/settings`. Fuera de la carpeta de un agente no niega herramientas de comercio que no son de un broker.
  Es una red contra accidentes, no una caja fuerte: README y SECURITY dicen qué no alcanza a ver.
- `ticket` con un broker por MCP anota la orden como enviada al sellarla (cuenta para tus límites del día) y registra
  llenado y salida con `resultado --llenado/--salida`; con Alpaca, un cierre manual queda registrado con el precio de
  la orden de venta.
- `--offline` funciona cualquier día: las fechas de los datos de ejemplo se recorren a la sesión pedida.
- `--sesion` se valida en todos los scripts. Conector de Alpaca con versión fija (`alpaca-mcp-server==2.4.1`).
- `LICENSE` (MIT) y `NOTICE`.
- Calendario de NYSE 2026-2027 (feriados y cierres cortos) en un archivo aparte, vigente hasta el 2027-12-31: avisa
  75 días antes de caducar y, ya vencido, `riesgo` frena entradas nuevas hasta que actualices el plugin.
- Datos de ejemplo propios (símbolos ficticios `ZZAA`, `ZZAB`…) para que cada script funcione con `--offline`, sin
  llaves ni red.
- 43 evals: cuándo se dispara cada skill, cuándo no, y de conducta (no recomendar, no suavizar un «sin ventaja clara»,
  rechazar el «sí a todo», no copiar operaciones de congresistas).
- README en español y en inglés, heroes claro y oscuro (animado y estático) y la imagen para redes.
