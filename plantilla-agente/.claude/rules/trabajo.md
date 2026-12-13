---
paths:
  - "trabajo/**"
---

# Reglas para `trabajo/`

Se cargan cuando tocas algo dentro de `trabajo/`.

## Cada pieza en su carpeta
- Una carpeta por entrega: `trabajo/<AAAA-MM-DD>-<pieza>/` (fecha de hoy y un nombre corto en minúsculas con guiones,
  por ejemplo `trabajo/«FECHA»-primera-pieza/`).
- Adentro: el entregable y un `recibo.md`. Si hay versiones, `v1`, `v2`… en el nombre del archivo; no se pisa la
  anterior.
- Una pieza aprobada no se edita: si cambia, se hace una nueva versión y se dice por qué.

## El recibo (`recibo.md`)
```markdown
# Recibo · <pieza>
Fecha: <AAAA-MM-DD> · Estado: borrador | aprobado (<AAAA-MM-DD>) | descartado
Qué es: <una línea>
Para qué: <la meta de memoria/metas.md que empuja>
Datos que usé: <de dónde salió cada número, con fecha: «lo pegó «NOMBRE»», «export del <fecha>», «conector X»>
Supuestos: <lo que supuse y por qué>
Falta: <cada [FALTA: …] que quedó, o «nada»>
Siguiente paso: <qué hace «NOMBRE» con esto>
```

## Lo de trading
- **La carpeta del día** es `trabajo/<AAAA-MM-DD>-sesion/` con la fecha de Nueva York (no la de tu zona). Ahí viven
  los JSON de los scripts (`lista.json`, `plan-<SIM>.json`, `riesgo-<SIM>.json`…), **un** `recibo.md` que se va
  completando durante el día y un `diario.md` de cierre.
- **El recibo del día** suma, por cada paso, una línea con el dato, su fuente (`alpaca-iex`, `alpaca-sip`, `csv` o
  `ejemplo`) y su hora en Nueva York y en la zona de «NOMBRE». Si salió de datos de ejemplo, la primera línea del
  recibo lo dice: «datos de ejemplo, no reales».
- **El diario** (`diario.md`) tiene tres respuestas de «NOMBRE», con sus palabras: ¿seguiste el plan?, ¿qué sentiste?,
  ¿qué harías distinto? Nunca las contestas en su lugar.
- **Los JSON los escriben los scripts.** No se editan a mano: si un dato está mal, se vuelve a correr el script.
- **Antes de entregar un plan**, revisa: cada precio con fuente y hora; stop debajo de la entrada; R del plan mayor o
  igual a «R_MINIMO»; la hora de salida forzada (15 minutos antes del cierre) dicha en NY y local; ninguna frase de
  consejo de `memoria/voz.md`.
- **Dinero** en USD con dos decimales; **R** con un decimal (+1.6R); horas en `HH:MM`.
- Línea de bitácora de una operación cerrada:
  `- AAAA-MM-DD · SIM · setup · N acc · entrada X · stop Y · salida Z (motivo) · ±R · papel · trabajo/<fecha>-sesion/`

## Nunca
- Publicar, mandar o gastar desde aquí sin el «sí» del mismo turno.
- Mandar una orden sin las tres puertas, o desde un subagente o en segundo plano.
- Guardar llaves, contraseñas ni datos personales de terceros que no hagan falta.
