<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# De dónde salen los precios

En este orden:

1. **Lo que pega la persona**: `--precios ZZAA=41.20,ZZAB=18.05`. Se marca `fuente: pegado` con la hora en que se
   corrió el script.
2. **Alpaca Market Data** con la llave de papel de la persona (`ALPACA_API_KEY` y `ALPACA_SECRET_KEY` en su `.env`):
   la instantánea de cada símbolo (último precio y cierre previo). Con el plan gratuito, la fuente es `iex` (una sola
   bolsa): el precio puede diferir unos centavos del consolidado. Se marca `fuente: alpaca-iex` o `alpaca-sip`.
3. **Datos de ejemplo** con `--offline` (`scripts/fixtures/`): se marca `fuente: ejemplo` y cada salida lo dice.

Sin llave y sin precios pegados, el script sale con 2 y explica las dos salidas.

## `precios.json`

Cada revisión deja en la carpeta del día `precios.json` con `{precios: {SIM: {precio, hora_ny}}, fuente, hecho_el}`.
`riesgo` y `tamano` lo leen para saber si tienen un precio fresco (de hace 3 minutos o menos).

## Ritmo

`vigilar` consulta cada 30 segundos por defecto: con pocas reglas son 2 peticiones por minuto, muy por debajo del
límite del plan gratuito. El mínimo es 15 segundos; más seguido no agrega información útil para alguien que decide a
mano y sí gasta peticiones.
