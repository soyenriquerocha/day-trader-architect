<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Factores que recortan el tamaño

Los factores se aplican **después** de la fórmula y salen de `memoria/limites.json` → `tamano`. Son reglas que la
persona eligió en la entrevista; el script solo las cumple y las lista en `porque.factores` de la orden.

| Situación | Campo | Valor por defecto | Efecto |
|---|---|---|---|
| El simulador dio «Sin ventaja clara» | `si_sin_ventaja` | `mitad` | la mitad de las acciones, hacia abajo |
| El simulador dio «En contra» | `si_en_contra` | `nada` | 0 acciones: el script sale con 1 y lo explica |
| Mala racha | `tras_mala_racha` | `mitad` | la mitad de las acciones |

Valores posibles de cada campo: `igual` (no recorta), `mitad`, `nada`.

## Qué cuenta como mala racha

Cualquiera de las dos, mirando `trabajo/estado/operaciones.jsonl`:

- La sesión anterior con operaciones cerró con una pérdida igual o mayor que tu pérdida máxima del día
  (`riesgo.por_dia_pct` de la cuenta).
- Tres o más pérdidas en tus últimas cinco operaciones cerradas. Cinco es poco a propósito: queremos ver la racha de
  esta semana, no el promedio del mes. Tres de cinco ya es más de la mitad.

## Si se juntan dos

No se multiplican: se aplica **el más estricto** y se listan los dos. Multiplicar dejaría un cuarto o menos, y un
tamaño tan chico deja de ser práctica de la operación real. Si alguno es `nada`, gana `nada`.

## Sin simulación

Si no hay `simulacion-<SIM>.json` de hoy, el script lo dice («sin simulación: no apliqué ese factor») y sigue. No
supone un veredicto.

## Por qué existen

Un veredicto de «sin ventaja clara» no dice que la idea sea mala; dice que tu plan, con estos datos, no se distingue
del azar. Recortar a la mitad te deja practicar la ejecución arriesgando menos. Tras una mala racha, el
error más común es la revancha: subir el tamaño para recuperar. El recorte automático corta ese impulso sin que
tengas que pelear contigo en el momento.
