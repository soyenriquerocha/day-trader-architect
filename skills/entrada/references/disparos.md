<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Disparos y estados

## Las tres condiciones de un disparo
Una vela **cerrada** dispara solo si cumple las tres:
1. **Cierra arriba del nivel más un colchón.** Colchón = 0.05 % del nivel, mínimo 0.02 USD. Un centavo arriba no es
   ruptura: es ruido.
2. **Trae volumen.** Al menos 1.2 veces la mediana del volumen de las velas del día hasta ahí. Se puede apagar con
   `--sin-volumen` (por ejemplo, con un CSV sin volumen).
3. **No corrió demasiado.** La vela no mide más de 2.5 veces el rango medio de las velas anteriores del día. Si mide
   más, el estado es `perseguida`: entrar ahí es comprar lo que ya subió.

Además, el cierre de la vela tiene que caer dentro de la ventana: desde `entradas_desde` (9:40 NY por defecto) hasta
lo que pase primero entre `entradas_hasta` (11:30 NY por defecto) y 90 minutos antes del cierre (14:30 NY en un día
normal, 11:30 NY en un día de cierre corto).

## Los tres setups
- **`rango-inicial`.** Nivel = máximo de los primeros 30 minutos (9:30 a 10:00 NY). Solo cuentan velas que empiezan
  después del rango.
  *Ejemplo:* rango de ZZAA entre 40.70 y 41.10. La vela de 10:00 cierra en 41.30 (arriba de 41.10 + 0.02), con 1.5
  veces el volumen mediano y un tamaño normal: `disparada` a las 10:10 NY.
- **`nivel`.** Un precio que das tú o que trae `lista.json`.
  *Ejemplo:* «avísame cuando cierre arriba de 41.20». Colchón: 0.02. Hace falta un cierre de 41.22 o más, y antes al
  menos una vela cerrada por debajo de 41.20: si el precio ya venía arriba desde la primera vela, el estado es
  `ya-arriba` (no hubo ruptura que confirmar). El nivel tiene que ser mayor que 0.
- **`vwap`.** El VWAP es el precio medio del día ponderado por volumen (usa el precio típico de cada vela: máximo +
  mínimo + cierre, entre 3). Dispara la primera vela que cierra arriba del VWAP más el colchón después de **al menos
  3 velas seguidas cerradas por debajo**.
  *Ejemplo:* ZZAD pasa cuatro velas bajo su VWAP de 33.00 y la de 10:20 cierra en 33.15 con volumen: `disparada` a
  las 10:30 NY.

## Los seis estados
| Estado | Qué significa | Ejemplo |
|---|---|---|
| `esperando` | Ninguna vela confirmó todavía. Dice cuánto falta en USD y % | ZZAB: falta 0.07 USD (0.27 %) para cerrar sobre 25.70 + 0.02 |
| `disparada` | Una vela cerrada cumplió las tres condiciones | ZZAA: la vela de 10:00 cerró en 41.30 sobre 41.10 |
| `perseguida` | Cerró arriba, pero la vela era enorme: no cuenta | ZZAC: la vela de 10:00 midió 5 veces el rango medio |
| `ya-arriba` | Con `nivel`: el precio ya estaba arriba desde la primera vela, sin un cierre por debajo | ZZAB con nivel 25.30: abrió en 25.50 |
| `vencida` | Terminó la ventana sin confirmación | A las 11:31 NY, ZZAB seguía adentro de su rango |
| `sin-datos` | No hay velas cerradas, el rango no terminó o hoy no hay mercado | A las 9:52 NY el rango inicial todavía no termina |

## Vigilar
`vigilar` despierta 4 segundos después del cierre de cada vela (lo justo para que el proveedor la publique), revisa y
escribe una línea JSON. Termina con 0 al disparar y con 1 al vencer, si la vela salió perseguida o si el nivel ya venía superado. Solo lee.
