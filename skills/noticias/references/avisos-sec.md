<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Avisos 8-K de la SEC y su semáforo

Un **8-K** es el aviso que una empresa que cotiza en EE.UU. presenta ante la SEC (el regulador de valores) cuando pasa
algo importante. Cada aviso trae uno o varios **ítems** numerados. El criterio del semáforo es uno solo: **¿esto puede
cambiar el plan de hoy?**

## Rojo: cambia el plan de hoy
| Ítem | Qué es |
|---|---|
| 1.03 | Quiebra o concurso mercantil |
| 3.01 | Aviso de baja de la bolsa o de que no cumple sus reglas |
| 4.02 | Los estados financieros anteriores ya no son confiables |

## Ámbar: léelo antes de operar esa acción
| Ítem | Qué es |
|---|---|
| 1.01 | Firmó un contrato importante |
| 1.02 | Terminó un contrato importante |
| 2.01 | Compró o vendió activos relevantes |
| 2.02 | Reportó resultados de operación |
| 2.05 | Costos por reestructura o cierre |
| 2.06 | Deterioro de activos (algo vale menos de lo que decía) |
| 4.01 | Cambió de auditor |
| 5.02 | Salió o llegó un directivo o consejero |

Cualquier otro ítem queda sin color (por ejemplo 7.01 o 8.01, comunicados y otros eventos; 9.01 son anexos). No
significa que no importe: significa que normalmente no cambia una operación de hoy.

## Cómo citar un aviso
- Abre el enlace del aviso (la página índice de EDGAR) y luego el documento principal.
- Resume en dos líneas qué dice, con el número de ítem y la fecha de presentación.
- Cita así: «8-K de ZZAC presentado el 2026-12-11, ítem 4.02 (enlace)».
- Si el titular y el documento no coinciden, manda el documento y lo dices.

## Reglas de acceso de la SEC
La SEC pide que todo programa se identifique con un nombre y un correo de contacto. Por eso el script exige
`SEC_USER_AGENT` en el `.env` de la persona (por ejemplo `"Ana Pérez ana@ejemplo.com"`) y va a 4 peticiones por
segundo, menos de la mitad del máximo que permite. Detalles: https://www.sec.gov/os/accessing-edgar-data
