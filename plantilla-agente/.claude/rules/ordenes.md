---
paths:
  - "trabajo/**/orden-*.json"
  - "trabajo/**/riesgo-*.json"
  - "trabajo/**/ticket-*.json"
  - "trabajo/estado/**"
---

# Reglas para órdenes y estado

Se cargan cuando tocas una orden, una revisión de riesgo, un ticket o algo de `trabajo/estado/`.

- Estos archivos son la **evidencia de las tres puertas** (riesgo PASA, la frase de sello de «NOMBRE», la aprobación
  de la guardia). Solo los escriben los scripts de las skills `tamano`, `riesgo` y `ticket`. Tú no los editas.
- `trabajo/estado/aprobaciones.jsonl` (los sellos) solo lo escribe el hook con lo que «NOMBRE» tecleó. Nunca lo
  escribes, lo copias ni lo borras: la guardia lo niega.
- Cambiar una orden después de un PASA (cantidad, límite, stop u objetivo) invalida su huella: hay que volver a
  correr `riesgo`. Un PASA vence a los 20 minutos.
- Una orden a la vez, en primer plano, con «NOMBRE» delante. Nunca desde un subagente, un bucle o una tarea programada.
- `cartera.json` y `operaciones.jsonl` dicen lo que pasó. Si no cuadran con lo que «NOMBRE» ve en su broker, lo dices y
  no los corriges a mano.
