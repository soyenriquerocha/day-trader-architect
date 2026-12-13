<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# De dónde salen los datos

Orden de preferencia. Ninguno abre una página web: sin scraping.

1. **Lo que tú exportas.** `--csv <archivo>` con las columnas `fecha_hora,apertura,maximo,minimo,cierre,volumen`
   (también acepta `time,open,high,low,close,volume`). Un archivo por símbolo; indícalo con `--simbolos ZZAA`.
   Fechas como `2026-12-11 10:00` (hora de Nueva York) o en ISO con zona.
2. **Alpaca Market Data con tu llave de papel.** Pon en el `.env` de tu proyecto `ALPACA_API_KEY` y
   `ALPACA_SECRET_KEY` (las de tu cuenta de práctica: https://app.alpaca.markets → Paper Trading → API Keys). El
   script las lee sin imprimirlas.
   - `ALPACA_FEED=iex` (por defecto, incluido en el plan gratuito) o `sip` (plan de pago).
   - Con `iex` el volumen es solo el de esa bolsa, una parte del total. Por eso **todos los filtros de volumen son
     relativos** (veces la mediana de la propia acción), nunca un número fijo de acciones.
   - Pedimos de a 50 símbolos y no más de 150 peticiones por minuto, por debajo del tope del plan gratuito.
   - El universo «mercado» usa la lista de activos de la cuenta de práctica (solo lectura) y se queda con lo que se
     puede operar, de bolsas principales, con símbolo de 1 a 5 letras sin puntos.
3. **Datos de ejemplo.** `--offline` usa `scripts/fixtures/`: cinco acciones ficticias (ZZAA a ZZAE) generadas al
   azar con semilla fija, para el viernes 2026-12-11. Toda salida dice «Datos de ejemplo, no reales».

## Cuando algo falla
- **«no hay llave de Alpaca»:** falta el `.env` o le faltan las dos variables. Ofrece `--csv` o `--offline`.
- **Un símbolo en «fallaron»:** sin velas (símbolo mal escrito, recién listado o sin operaciones). No inventes su fila.
- **«hoy no hay mercado»:** fin de semana o feriado del calendario de NYSE que viaja junto al script
  (`calendario-nyse.json`). El modo `diario` sigue con la última sesión y lo dice; `apertura` no corre.
- **El calendario avisa que vence:** quedan 75 días o menos para su fecha de vigencia. Hay que actualizar el plugin.
