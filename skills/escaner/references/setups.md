<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Las reglas del escáner, en palabras

Todas las reglas se miden en **ATR** (rango verdadero promedio: cuánto se mueve la acción en un día normal, promedio
de 14 sesiones). Así una regla vale igual en una acción tranquila que en una nerviosa. Los ejemplos usan una acción
ficticia (ZZAA) y números inventados.

Antes de cualquier regla, dos filtros:
- **Precio de al menos 8 USD.** Más abajo, un centavo de diferencial (la distancia entre quien compra y quien vende)
  ya pesa demasiado en el stop.
- **Volumen de hoy de al menos 0.6 veces su mediana de 21 sesiones.** Si hoy casi nadie la opera, ninguna regla
  significa mucho.

## 1. maximo-de-mes
**Qué pide:** el cierre de hoy queda por encima del mayor máximo de las 21 sesiones anteriores (más o menos un mes de
bolsa) y además cierra en el tercio superior de su rango del día.
**Por qué el tercio superior:** si rompió el máximo pero cerró abajo de su rango, el día terminó vendiendo.
**Ejemplo:** el máximo de 21 sesiones de ZZAA es 41.40. Hoy hizo mínimo 40.70, máximo 41.70 y cerró en 41.43. Cerró
arriba de 41.40 y en el 73 % de su rango: cumple. Nivel a vigilar: el máximo de hoy, 41.70.

## 2. pausa-tras-impulso
**Qué pide:** entre la sesión −9 y la −4 (contando hoy como 0) subió al menos 2.5 ATR, y las últimas 3 sesiones caben
dentro de 1.2 ATR, con el cierre arriba de su media de 9 sesiones.
**Por qué:** un avance fuerte seguido de días quietos es una pausa, no un final. La media de 9 confirma que la pausa
ocurre arriba.
**Ejemplo:** ATR de 0.60. Pasó de 22.40 a 25.50 (5.2 ATR) y los últimos tres días se movió entre 25.30 y 25.75
(0.75 ATR). Cumple. Nivel a vigilar: el máximo de esos tres días, 25.75.

## 3. rebote-en-media
**Qué pide:** la media de 21 sesiones va subiendo (hoy está más alta que hace 5 sesiones), el mínimo de hoy quedó a no
más de 0.4 ATR de esa media, y el cierre quedó arriba de la apertura y arriba de la media.
**Por qué:** en una tendencia que sube, regresar a la media y rebotar el mismo día es una regla clásica de continuidad.
**Ejemplo:** media de 21 en 61.05, ATR de 1.08. Mínimo de hoy 60.90 (a 0.14 ATR), abrió en 61.00 y cerró en 61.60.
Cumple. Nivel a vigilar: el máximo de hoy.

## 4. hueco-con-volumen
**Qué pide:** abrió al menos 1.0 ATR arriba del cierre de ayer, con volumen de al menos 1.8 veces su mediana, y cerró
igual o arriba de su apertura (no regaló el hueco).
**Por qué:** un hueco grande con volumen y sin devolverse dice que hubo una razón; la skill `noticias` ayuda a saber cuál.
**Ejemplo:** ayer cerró en 31.40, ATR de 0.85. Hoy abrió en 33.00 (1.9 ATR arriba), volumen de 2.5 veces lo normal,
cerró en 33.40. Cumple.

## 5. rango-inicial (modo apertura)
**Qué pide:** el rango de los primeros 30 minutos (de 9:30 a 10:00 NY, tres velas de 10 minutos) mide entre 0.25 % y
4 % del precio, y luego una vela **cerrada** termina por encima del máximo del rango más un colchón (0.05 % del nivel,
mínimo 2 centavos), con volumen de al menos 1.2 veces el promedio de las velas del rango.
**Por qué esos topes:** un rango de menos de 0.25 % es ruido; uno de más de 4 % deja el stop demasiado lejos para
operar en el día.
**Cuándo corre:** desde las 10:10 NY (ya cerró la primera vela después del rango) hasta el fin de tu ventana de
entradas (11:30 NY si no dijiste otra).
**Ejemplo:** rango de ZZAA entre 40.70 y 41.10 (0.97 %). La vela de 10:00 cierra en 41.30 con 1.5 veces el volumen
del rango: cumple, señal a las 10:10 NY. Nivel a vigilar: 41.10.

## Lo que no hay a propósito
No hay reglas de «sobreventa» (comprar lo que cayó mucho). Es el error típico de quien empieza, y este agente solo
opera largos a favor del movimiento. Si la persona lo pide, explícale por qué no está y que puede escribir su propia
regla en `memoria/setups.md`.
