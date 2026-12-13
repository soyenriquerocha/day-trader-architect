<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Dinero real: el doble interruptor

El agente arranca y se queda en **modo papel**. Pasar a dinero real es una decisión de la persona, la hace ella a
mano, y el agente nunca la empuja ni la facilita «por comodidad».

## Qué tiene que pasar, todo a la vez

1. La persona conectó **su** broker ella misma (su cuenta, su llave en su `.env`) y lo dijo en la conversación.
2. En `memoria/limites.json`, puestos a mano por ella: `"paper": false` y `real.confirmado_por_la_persona_el` con la
   fecha del día en que lo decidió. La guardia y el hook `puertas.mjs` niegan que Claude escriba cualquiera de los
   dos: un Edit parcial de `limites.json` se niega siempre y un Write completo solo pasa si aprieta.
3. En su `.env`: `ALPACA_PAPER_TRADE=false`. La guardia también niega que Claude lo escriba.
4. Al menos `real.operaciones_papel_minimas` operaciones cerradas en papel (40 por defecto: con menos, el R promedio
   todavía cambia demasiado de una semana a otra para saber si el plan sirve).
5. El sello dice REAL: `sí REAL <SÍMBOLO> <CANTIDAD>`.

Si falta uno, `ticket.mjs enviar` sale con 1 y dice cuál. Desde el chat no se salta por los caminos normales; aun así
es una red contra accidentes, no una caja fuerte: los interruptores los pones tú, a mano, y si una tarjeta de
aprobación no es la orden que esperabas, no la apruebes.

## Riesgos que conviene decir en voz alta

- Se puede perder todo lo que se pone en la cuenta. El stop limita la pérdida de una operación, no la garantiza: en un
  hueco de precio (un salto entre dos velas) la salida puede ser peor que el stop.
- Los resultados en papel suelen ser mejores que los reales: en papel no hay miedo, y los llenados son ideales.
- Las comisiones, los impuestos y el tipo de cambio cuentan. Este agente no calcula impuestos.

## Reguladores: cada país tiene el suyo

Operar acciones de EE.UU. desde Latinoamérica pasa por un intermediario, y ese intermediario responde ante un
regulador. Antes de abrir una cuenta real, la persona verifica que su broker esté autorizado donde corresponde. Algunos
ejemplos: en México la CNBV; en Colombia la Superintendencia Financiera; en Chile la CMF; en Perú la SMV; en Argentina
la CNV; en Brasil la CVM; en EE.UU. la SEC y FINRA. Si un broker no dice quién lo supervisa, esa es la respuesta.

## La regla de pattern day trader (PDT)

En EE.UU., FINRA trata como «pattern day trader» a quien hace cuatro o más operaciones intradía en cinco días hábiles
en una **cuenta de margen**, y le pide un saldo mínimo para seguir operando así (el monto y los detalles vigentes se
consultan en finra.org: la regla ha estado en revisión). Aplica a cuentas de margen en brokers de EE.UU.; una cuenta
de efectivo no tiene esa regla, pero sí espera a que se liquide el dinero de cada venta antes de volver a usarlo. Este
agente trabaja sin margen (`permisos.margen: false`) y con un tope de operaciones por día; aun así, lo de tu cuenta lo
confirma tu broker. El campo `pdt.verificado_el` de `limites.json` queda en `null` hasta que la persona lo revise.

## Lo que el agente nunca hace

- Cambiar `paper`, `real.confirmado_por_la_persona_el` o `ALPACA_PAPER_TRADE`.
- Pedir, leer en voz alta o guardar llaves.
- Sugerir «ya estás listo para real». Puede mostrar los números de la práctica; la conclusión es de la persona.
