<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# País, regulador y zona horaria

De `PAIS` salen `REGULADOR` y `ZONA_HORARIA`. Los confirmas siempre en «Supuse esto»: la persona puede vivir en un
país y tener la cuenta en otro.

| País | Regulador de valores | Zona horaria por defecto |
|---|---|---|
| México | CNBV (Comisión Nacional Bancaria y de Valores) | `America/Mexico_City` |
| Colombia | SFC (Superintendencia Financiera de Colombia) | `America/Bogota` |
| Argentina | CNV (Comisión Nacional de Valores) | `America/Argentina/Buenos_Aires` |
| Chile | CMF (Comisión para el Mercado Financiero) | `America/Santiago` |
| Perú | SMV (Superintendencia del Mercado de Valores) | `America/Lima` |
| Brasil | CVM (Comissão de Valores Mobiliários) | `America/Sao_Paulo` |
| Uruguay | BCU (Banco Central del Uruguay) | `America/Montevideo` |
| España | CNMV (Comisión Nacional del Mercado de Valores) | `Europe/Madrid` |
| Estados Unidos | SEC y FINRA | `America/New_York` |
| Otro | `[FALTA: tu regulador]` | la que diga la persona (nombre IANA, como `America/Guatemala`) |

## Lo que se le dice a la persona (va en `memoria/perfil.md`)
- Cada país tiene su regulador y sus propias reglas para operar valores extranjeros desde ahí y para declarar
  impuestos. El plugin no las conoce ni las resuelve: revisa con tu regulador o con quien lleve tus impuestos.
- La regla de «pattern day trader» (PDT, la regla de FINRA para quien hace muchas operaciones de un día en EE.UU.)
  aplica a **cuentas de margen** en brokers de EE.UU. Aquí el margen está apagado. Si tienes una cuenta de margen,
  revisa la versión vigente en finra.org: esa regla cambia y por eso no escribimos sus números como si fueran eternos.
  Si aplica, se anota en `memoria/limites.json → pdt` con su fecha de verificación (`verificado_el`), a mano.
- Las horas del mercado son las de Nueva York (09:30 a 16:00, con cierres a las 13:00 algunos días). El agente da
  cada hora en Nueva York y en tu zona, porque el cambio de horario de verano no ocurre el mismo día en todos los
  países.

## Dinero real
No se configura en `empezar`. Si un día la persona decide operar con dinero real, lo hace ella a mano: conecta su
broker, cambia `paper` y `real.confirmado_por_la_persona_el` en `memoria/limites.json` y `ALPACA_PAPER_TRADE` en su
`.env`. El agente nunca toca esos interruptores y la guardia lo frena si lo intenta.
