<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Las 15 revisiones

## Contenido
- [Forma (2)](#forma-2)
- [Permisos (3)](#permisos-3)
- [Tamaño (4)](#tamaño-4)
- [Día (6)](#día-6)
- [Ventas que cierran una posición](#ventas-que-cierran-una-posición)
- [Avisos que no bloquean](#avisos-que-no-bloquean)
- [Techos de cordura](#techos-de-cordura)
- [La huella y su vencimiento](#la-huella-y-su-vencimiento)

Todas se miden con el **peor llenado posible**: el precio límite de la orden, no la entrada ideal del plan.

## Forma (2)
| Revisión | Qué mira | Cómo se arregla |
|---|---|---|
| `forma` | Orden límite o a mercado, acciones enteras, vigencia de día, con stop y objetivo (bracket completo: la orden de entrada lleva pegadas su salida de stop y su salida de objetivo) | Rehaz la orden con `tamano` |
| `activo` | Acción o ETF de EE.UU. (sin opciones, cripto ni futuros) | Este agente solo opera acciones y ETF |

## Permisos (3)
| Revisión | Qué mira | Cómo se arregla |
|---|---|---|
| `solo-largos` | Es una compra (sin cortos) | No hay cortos aquí |
| `sin-margen` | El costo cabe en el efectivo menos el colchón | Menos acciones |
| `lista-negra` | El símbolo no está en `bloqueados` | Si lo bloqueaste tú, quítalo a mano en `memoria/limites.json` |

## Tamaño (4)
| Revisión | Qué mira | Cómo se arregla |
|---|---|---|
| `stop` | Hay stop y queda debajo del precio límite (`require_stop`) | Arma el plan con `salida` |
| `riesgo-por-operacion` | Cantidad × (precio límite − stop) ≤ tu riesgo por operación | Menos acciones o un stop más cerca |
| `posicion-max` | Lo que pesa esta posición (más lo que ya tengas de esa acción) ≤ tu tope | Menos acciones |
| `relacion` | (objetivo − precio límite) ÷ (precio límite − stop) ≥ tu R mínimo | Otro objetivo u otro stop con `salida` |

## Día (6)
| Revisión | Qué mira | Cómo se arregla |
|---|---|---|
| `perdida-del-dia` | Pérdidas cerradas hoy + riesgo de lo abierto + el riesgo de esta ≤ tu pérdida máxima del día | Ya no hoy, o menos acciones |
| `operaciones-del-dia` | Las entradas enviadas hoy no llegaron a tu máximo | Mañana |
| `ventana` | Día hábil, dentro de tu horario de entradas, no pegado al cierre, calendario vigente | Espera la ventana; si el calendario venció, actualiza el plugin |
| `racha` | Tras 2 pérdidas seguidas hoy, pausa de 30 minutos (o lo que diga `pausa_tras_racha`) | Espera: la pausa corta la revancha |
| `duplicada` | Esta misma orden (misma huella) no se envió ya hoy | No mandes dos veces lo mismo |
| `frescura` | Precio de hace 3 minutos o menos, y no más de 0.3R arriba de la entrada del plan | Actualiza el precio; si ya corrió, deja ir la operación: sería perseguir |

## Ventas que cierran una posición
Una venta solo pasa por `forma`, `activo` y que la cantidad no supere lo que tienes (aparece como `solo-largos`). Salir
de una posición nunca se bloquea por límites del día.

## Avisos que no bloquean
- `pdt`: si `pdt.cuenta_de_margen_eeuu` es verdadero, recuerda que la regla de pattern day trader de EE.UU. (FINRA)
  aplica a cuentas de margen. La versión vigente se revisa en finra.org y con el broker.
- Calendario por caducar: faltan 75 días o menos para que venza el calendario de mercado.

## Techos de cordura
Si `memoria/limites.json` pide más de 2 % por operación, 6 % por día, 50 % por posición o 6 operaciones por día, el
script no revisa nada y lo explica. Solo la persona puede saltar los techos, escribiendo a mano `"acepto_techos": true`.

## La huella y su vencimiento
- La huella son los primeros 20 caracteres de un sha256 de: versión, fecha, símbolo, lado, cantidad, precio límite,
  stop, objetivo, modo y la huella de tus límites. Cualquier cambio en la orden o en tus límites da otra huella.
- Vale **20 minutos** (dos velas de 10: tiempo de leer el ticket sin que el precio sea otro). Después hay que volver a
  revisar.
- `ticket` exige un `riesgo-<SIM>.json` en PASA, vigente y con la misma huella. Es la puerta 1 de 3.
