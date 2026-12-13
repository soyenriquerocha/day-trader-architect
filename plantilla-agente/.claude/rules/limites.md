---
paths:
  - "memoria/limites.json"
---

# Reglas para `memoria/limites.json`

Se cargan cuando tocas los límites de riesgo de «NOMBRE». Es la única fuente de verdad de los scripts.

- **Nunca aflojas.** No subes el riesgo por operación ni la pérdida del día, no subes las operaciones por día, no
  apagas `paper` ni `require_stop`, no enciendes cortos, margen, opciones, cripto ni fraccionarias, no quitas símbolos
  de `bloqueados`, no cambias `real.*`, `acepto_techos` ni el destino. El hook de puertas lo niega aunque te lo pidan:
  compara el archivo completo con el actual, así que un Edit por pedazos se niega siempre y solo pasa un Write entero
  que apriete.
- **Apretar se propone.** Menos riesgo, menos operaciones, ventana más corta o pausas más largas se muestran como diff,
  con su evidencia (normalmente desde `evolucionar`), y se aplican con el «sí» de «NOMBRE» y su aprobación en la
  tarjeta de la guardia.
- **Dinero real** lo pone «NOMBRE» a mano: `paper: false`, `real.confirmado_por_la_persona_el` con fecha y
  `ALPACA_PAPER_TRADE=false` en su `.env`. Tú no tocas esos interruptores ni le dictas cómo saltarlos.
- Los números van sin comillas y sin separador de miles (`10000`, no `10,000`). Después de un cambio aprobado, corre
  `revisar-limites.mjs` de la skill `empezar` si está disponible.

## Por qué cada valor fijo
- `colchon_efectivo_pct: 5`: que una comisión o un mal llenado no deje la cuenta en cero.
- `posicion_max_pct` (25 por defecto): cuatro ideas caben sin que una sola pese la cuenta.
- `r_minimo` (1.3 por defecto): con menos, hay que acertar más de 43 % de las veces solo para empatar.
- `pausa_tras_racha: 2 pérdidas → 30 minutos`: corta la revancha, que es cuando más se rompen las reglas.
- `minutos_antes_del_cierre: 15`: sales antes de la subasta de cierre, donde no controlas el precio.
- `tiempo_max_min: 120`: si en dos horas no llegó ni al stop ni al objetivo, la idea ya no es la que era.
- `tamano`: con «sin ventaja clara» del simulador, la mitad; «en contra», nada; tras una mala racha, la mitad.
- `real.operaciones_papel_minimas: 40`: con menos, el R promedio todavía cambia demasiado de una semana a otra para
  saber si el plan sirve.
- Techos de cordura: riesgo por operación hasta 2 %, pérdida del día hasta 6 %, posición hasta 50 %, hasta 6
  operaciones por día. Por encima, los scripts salen con 1 y explican; solo «NOMBRE» puede saltarlos escribiendo a mano
  `"acepto_techos": true`.
