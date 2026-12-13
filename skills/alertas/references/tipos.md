<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Los 5 tipos de alerta

Todas viven en `trabajo/estado/alertas.json`. Cada regla tiene `id`, `tipo`, su número, `armada` y, cuando suena,
`sono_el` (hora NY) y `precio`.

| Tipo | Campos | Suena cuando |
|---|---|---|
| `cruza-arriba` | `simbolo`, `nivel` | el precio es igual o mayor que el nivel |
| `cruza-abajo` | `simbolo`, `nivel` | el precio es igual o menor que el nivel |
| `se-mueve` | `simbolo`, `pct` o (`atr` y `atr_valor`), `referencia` | el precio se aleja de la referencia más del % o más de `atr × atr_valor`. La referencia por defecto es el cierre previo (si lo da la fuente) o el primer precio visto |
| `hora` | `a` (HH:MM NY) o `antes_del_cierre` (minutos) | la hora NY llega a la indicada en un día hábil. Con `antes_del_cierre`, la hora se calcula cada día con el calendario (16:00 normal, 13:00 en cierre corto) |
| `campana` | `campana`: `apertura` o `cierre` | la hora NY llega a la apertura (09:30) o al cierre del día |

## Una sola vez y rearmado

Cada regla suena **una vez**. Así no te llena de avisos un precio que baila sobre el nivel.

Con `--rearmar`, una regla de precio vuelve a armarse cuando el precio se aleja 0.3 % del nivel hacia el lado de donde
venía. 0.3 % es más grande que el diferencial típico de una acción líquida, así que un rebote de un centavo no la
rearma, y lo bastante chico para que vuelva a servir en la misma mañana. Las de hora y campana no se rearman.

## `desde-plan`

Lee `plan-<SIM>.json` de la sesión y crea 4 reglas con `origen: plan`:

1. **stop**: `cruza-abajo` en el stop.
2. **objetivo**: `cruza-arriba` en el objetivo.
3. **a medio camino**: `cruza-arriba` en entrada + riesgo por acción (+1R). Es buen momento para revisar el plan,
   no para cambiarlo por impulso.
4. **hora de salida**: `hora` a la del `plano_a` del plan (la salida obligatoria antes del cierre).

Si ya existen reglas del mismo plan, no las duplica.

## Lo que imprime `vigilar`

Una línea JSON por aviso:
`{"id":"a3","simbolo":"ZZAA","tipo":"cruza-abajo","nivel":40.8,"precio":40.79,"hora_ny":"10:42","hora_local":"09:42"}`

Termina cuando sonaron todas las reglas activas o cuando cierra el mercado. Al terminar sale con 0.
