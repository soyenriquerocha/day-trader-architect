<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# La fórmula del tamaño

Todo sale de `memoria/limites.json`, del plan del día y, si existe, de la cartera. Nada se adivina.

## Los tres límites

| Límite | De dónde sale | Fórmula |
|---|---|---|
| Riesgo por operación | `riesgo.por_operacion_pct` × `cuenta.capital` | `riesgo_usd ÷ (precio_limite − stop)` |
| Posición máxima | `riesgo.posicion_max_pct` × `cuenta.capital` | `posicion_max_usd ÷ precio_limite` |
| Efectivo libre | efectivo de la cartera (o el capital, si no hay cartera) menos el colchón `cuenta.colchon_efectivo_pct` y menos lo que ya está invertido | `efectivo_libre ÷ precio_limite` |

`acciones = piso(el menor de los tres)`. El que dio el menor es **el límite que manda**: se dice siempre, porque
explica qué mover si un día quieres otra cosa (y casi siempre la respuesta es «nada»).

## Por qué el precio límite y no la entrada

En una ruptura, el precio corre. Una orden a mercado puede llenarse lejos de lo que pensabas. Por eso la orden por
defecto es **límite** con `precio_limite = entrada × (1 + tolerancia)`, con tolerancia de 0.1 % (un décimo de punto:
alcanza para que se llene en una ruptura normal sin pagar de más). El riesgo se calcula con ese precio: si te llenan
en el peor lugar permitido, la pérdida al stop sigue dentro de tu límite.

Con `--tipo mercado` no hay precio límite, pero el cálculo usa el mismo precio de referencia y el script te avisa que
el llenado real puede ser peor.

## Redondeos

- El precio límite se redondea **hacia arriba** al centavo (peor caso).
- Las acciones van **hacia abajo** al entero (nunca fracciones: `permisos.fraccionarias` está en `false`).
- Riesgo y costo se informan con dos decimales.

## Ejemplo (datos de ejemplo, no reales)

Cuenta de 8,000 USD, riesgo por operación 0.5 % (40 USD), posición máxima 25 % (2,000 USD), colchón 5 %.
Plan de `ZZAA`: entrada 41.35, stop 40.94.

- Precio límite: 41.35 × 1.001 = 41.39135 → **41.40**.
- Riesgo por acción: 41.40 − 40.94 = 0.46.
- Por riesgo: 40 ÷ 0.46 = 86.9 → 86.
- Por posición: 2,000 ÷ 41.40 = 48.3 → 48.
- Por efectivo: (8,000 − 400) ÷ 41.40 = 183.5 → 183.
- **48 acciones**; manda «posición máxima». Riesgo real: 48 × 0.46 = 22.08 USD (0.28 % de la cuenta).

## Cuándo el script sale con 1

- Caben 0 acciones (stop demasiado lejos para tu riesgo, o sin efectivo libre).
- El plan es de otra sesión: un plan viejo trae precios que ya no son.
- El stop está arriba del precio límite (no es un plan largo).
- Un número de tus límites pasa un techo de cordura (más de 2 % por operación o 50 % por posición) y no escribiste a
  mano `"acepto_techos": true`.
- El factor de tus reglas da «nada» (por ejemplo, el simulador dio «En contra»).
