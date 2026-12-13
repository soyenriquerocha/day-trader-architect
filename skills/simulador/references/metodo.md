<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Cómo funciona el simulador

## Contenido
- [La idea en una frase](#la-idea-en-una-frase)
- [Paso a paso](#paso-a-paso)
- [Qué significa cada número](#qué-significa-cada-número)
- [El veredicto](#el-veredicto)
- [Avisos](#avisos)
- [Límites del método](#límites-del-método)

## La idea en una frase
Armamos 6,000 versiones posibles del resto del día pegando pedacitos de días reales recientes de esa misma acción, y
contamos en cuántas el precio llegó primero al objetivo, en cuántas al stop y en cuántas se acabó el tiempo.

## Paso a paso
1. **Historia.** Las últimas 45 sesiones normales de velas de 10 minutos (39 velas por sesión, de 9:30 a 16:00 NY).
   Una sesión entra si trae al menos 35 de sus 39 velas: con el feed gratuito (`iex`) una vela sin operaciones no
   llega, y las que faltan se rellenan planas con el cierre anterior (el script lo avisa). Los días de cierre corto
   no entran. Con menos de 25 sesiones no simulamos: los pedacitos se
   repetirían demasiado.
2. **Cada vela como cambio.** Cada vela se guarda como cuatro cambios porcentuales (en logaritmos) contra el cierre de
   la vela anterior: cuánto abrió, cuánto subió, cuánto bajó y cuánto cerró. La primera vela del día se mide contra su
   propia apertura: el salto de la noche no pasa dentro de una sesión.
3. **Tramos del día.** El día se parte en tres: apertura (hasta las 11:00), medio, y cierre (desde las 14:30). Cada
   tramo se comporta distinto: la mañana se mueve más que el mediodía.
4. **Juegos de días.** Las 6,000 réplicas se reparten en 200 juegos de 30. Cada juego saca, con reemplazo, 45
   sesiones de la historia (algunas se repiten, otras faltan) y simula solo con esas. Así se ve cuánto depende el
   resultado de qué días tocaron, no solo del azar de la simulación.
5. **Bloques de 3 velas.** Para simular lo que falta del día, pegamos bloques de 3 velas seguidas, tomados al azar de
   días pasados **del mismo tramo**. Bloques y no velas sueltas porque la volatilidad viene en rachas: tres velas
   seguidas conservan esa memoria corta.
6. **Recorrer el plan.** Desde la hora de entrada hasta la salida por tiempo (15 minutos antes del cierre o el tiempo
   máximo, lo que llegue primero). En cada vela: si el mínimo toca el stop, sale en el stop (o en la apertura si abrió
   más abajo); si el máximo toca el objetivo, sale en el objetivo. **Si la misma vela toca los dos, cuenta como
   stop**: es lo prudente, porque dentro de una vela no sabemos qué pasó primero.
7. **Costos.** A cada réplica le restamos 3 puntos base (0.03 %) por lado, la estimación de deslizamiento y diferencial
   en acciones líquidas. Se cambia con `--costo-bps`.
8. **Semilla.** El azar sale de una semilla fija (del símbolo y la fecha, o `--semilla`). Misma semilla, mismos
   números: cualquiera puede repetir la corrida.

## Qué significa cada número
- **Primero al objetivo / al stop / por tiempo:** porcentaje de réplicas que terminó de cada forma. Suman 100.
- **R esperado:** el promedio del resultado de las 6,000 réplicas, medido en R (1R = lo que arriesgas por acción) y
  ya con costos.
- **Rango de 90 % si los días hubieran sido otros:** cuánto cambia el R esperado de un juego de días a otro (sin el
  ruido propio de simular pocas réplicas por juego), más el ruido de la simulación completa; 1.645 veces esa
  desviación para cada lado (el cuantil de la normal para 90 %). Mide la incertidumbre de haber visto solo 45 días.
- **p10, p50, p90:** el resultado que deja abajo al 10 %, al 50 % y al 90 % de las réplicas.
- **Histograma:** 15 barras con cuántas réplicas cayeron en cada tramo de R.
- **Abanico:** para cada vela, el precio p10, p50 y p90 de las réplicas (con los primeros 1,500 caminos de las 6,000 réplicas).
- **Historia real:** la misma regla (mismas distancias en porcentaje) aplicada a los días reales a esa misma hora.
- **Ambiguas:** réplicas donde una misma vela tocó stop y objetivo.

## El veredicto
Tres frases fijas, nada más:
- **«A favor»:** el límite de abajo del rango está arriba de +0.10R **y** al menos 60 % de las réplicas tocó stop u
  objetivo. Si la mayoría termina por tiempo, el promedio describe cómo cerró el reloj, no si el plan funciona.
- **«En contra»:** el límite de arriba del rango está abajo de −0.10R.
- **«Sin ventaja clara»:** cualquier otro caso.
Por qué 0.10R: menos de una décima de R se la comen el deslizamiento y un mal llenado en la vida real. Siempre termina
con «N réplicas · semilla S · H sesiones · costos incluidos. Describe el pasado reciente; no predice.»

## Avisos
- **Ambiguas de más de 8 %:** la vela es muy gruesa para este stop; conviene velas más chicas o un stop menos ajustado.
- **Más de 35 % por tiempo:** el plan muchas veces no se resuelve en la ventana.
- **Promedio positivo sin resolverse:** el rango está arriba de +0.10R pero menos de 60 % de las réplicas se resolvió:
  sale «Sin ventaja clara» y se explica por qué.
- **Velas rellenadas:** cuántas velas sin operaciones se rellenaron planas en la historia.
- **La historia real contradice:** veredicto «A favor» con R promedio real negativo, o «En contra» con positivo.

## Límites del método
- Supone que las próximas horas se parecerán a las últimas 45 sesiones. Un día con noticia fuerte no se parece.
- No ve el libro de órdenes, ni llenados parciales, ni que tu orden mueva el precio.
- Con `feed=iex` las velas son de una sola bolsa; los máximos y mínimos pueden diferir un poco del total.
- 6,000 réplicas bastan: el error de una proporción cercana a 50 % ya ronda 0.65 puntos y más réplicas no cambian el
  veredicto.
