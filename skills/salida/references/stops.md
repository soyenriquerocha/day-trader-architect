<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Stops, objetivo y salidas por tiempo

## Los cuatro stops
| Tipo | Dónde queda | Cuándo usarlo |
|---|---|---|
| `vela` (por defecto) | Mínimo de la vela que disparó menos 0.1 ATR intradía | El más ajustado: si el precio regresa debajo de la vela que confirmó, la idea falló |
| `rango` | Mínimo del rango de los primeros 30 minutos | Más holgado; útil cuando el rango es angosto |
| `atr:K` | Entrada menos K veces el ATR de las últimas 10 velas (K = 1.5 si no lo das) | Se adapta a lo nerviosa que esté la acción hoy |
| `precio:X` | El precio que tú das | Cuando ya tienes un nivel claro en tu gráfica |

El **ATR intradía** es el rango verdadero promedio de las últimas 10 velas: cuánto se mueve una vela normal hoy. Si
hay menos de 10 velas, usa las que hay y lo avisa. Si no hay entrada del escáner (entrada a mano), el stop por defecto
pasa a `atr:1.5`.

## Banda de cordura
La distancia entre la entrada y el stop tiene que estar **entre 0.15 % y 3 %** de la entrada. Más cerca, el ruido
normal te saca; más lejos, ya no es una operación de un día. Fuera de la banda, el plan se rechaza (salida 1).

## Peor llenado
Una orden límite se pone un poco arriba de la entrada para llenarse en una ruptura: 0.1 % por defecto, el mismo
margen que usa `tamano` para el precio límite (se cambia con `--tolerancia-pct`). El objetivo en R y tu `r_minimo`
se miden desde ese **peor llenado**, igual que en `riesgo`. Así un stop corto no pasa aquí para morir después en la
revisión «relacion». El plan guarda los dos: `r_objetivo` (peor llenado) y `r_ideal` (entrada exacta).

## Objetivo
Por defecto **1.6R**: el objetivo está a 1.6 veces la distancia entre el peor llenado y el stop. Con 1.6R basta acertar 1 de cada 2.6 veces
(39 %) para quedar en cero antes de costos, y suele caber en una mañana. Se cambia con `--objetivo R:2` o
`--objetivo precio:42.10`.
Aviso `objetivo-lejos`: si lo que pide el objetivo (en USD) es más de lo que al día le queda de su rango típico (ATR
diario de 14 sesiones menos lo ya recorrido hoy), lo dice. No rechaza: avisa.

## Redondeos
- Stop: al centavo **hacia abajo** (nunca más cerca de lo calculado).
- Objetivo en R: al centavo **hacia arriba** (para no quedar en 1.59R con el peor llenado). Objetivo con
  `precio:X`: al centavo hacia abajo.

## Salidas por tiempo
- `plano_a`: 15 minutos antes del cierre (15:45 NY; 12:45 NY en día de cierre corto). Evita la subasta de cierre.
- `tiempo_max_min`: 120 minutos. Si en dos horas no llegó ni al stop ni al objetivo, la idea ya no es la que era.
Se sale con la que llegue primero. Los dos valores se cambian en `memoria/limites.json` (`horario`).

## Motivos de rechazo
- La entrada no está `disparada` (esperando, perseguida, vencida o sin datos).
- Pide un corto (`--lado venta`): aquí solo hay largos.
- Stop igual o arriba de la entrada, u objetivo igual o abajo.
- Stop fuera de la banda de 0.15 % a 3 %.
- Relación menor que tu `r_minimo` (1.3 si no tienes límites), medida con el peor llenado.
- Entrada fuera de tu ventana de entradas.
- Posición abierta con un stop más alto que el nuevo: el stop solo se mueve a favor.

## Ejemplo con números inventados
ZZAA disparó a las 10:10 NY con cierre en 41.30. La vela de disparo tuvo mínimo 41.00 y el ATR de las velas del día
es 0.38. Stop `vela` = 41.00 − 0.1 × 0.38 = 40.962 → 40.96. Distancia 0.34 (0.82 %, dentro de la banda). Peor
llenado: 41.30 × 1.001 = 41.3413 → 41.35, riesgo desde ahí 0.39. Objetivo 1.6R = 41.35 + 1.6 × 0.39 = 41.974 → 41.98
(1.62R con el peor llenado). Plano A: 15:45 NY.
