<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# De concepto XBRL a métrica

Cada métrica busca en una lista corta de conceptos, en orden; se queda con el primero que tenga datos. La misma lista
vive en `scripts/hechos.mjs` (constante `METRICAS`). Si cambias una, cambia la otra.

| Métrica | Conceptos, en orden | Unidad |
|---|---|---|
| ingresos | `RevenueFromContractWithCustomerExcludingAssessedTax`, `Revenues`, `SalesRevenueNet`, `RevenuesNetOfInterestExpense` | USD |
| utilidad bruta | `GrossProfit` | USD |
| utilidad operativa | `OperatingIncomeLoss` | USD |
| utilidad neta | `NetIncomeLoss`, `NetIncomeLossAvailableToCommonStockholdersBasic`, `ProfitLoss` | USD |
| utilidad por acción diluida | `EarningsPerShareDiluted`, `IncomeLossFromContinuingOperationsPerDilutedShare` | USD por acción |
| flujo operativo | `NetCashProvidedByUsedInOperatingActivities`, `NetCashProvidedByUsedInOperatingActivitiesContinuingOperations` | USD |
| inversión en activos | `PaymentsToAcquirePropertyPlantAndEquipment`, `PaymentsToAcquireProductiveAssets` | USD |
| caja | `CashAndCashEquivalentsAtCarryingValue`, `CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents` | USD |
| deuda | `LongTermDebt`, `LongTermDebtNoncurrent`, `DebtLongtermAndShorttermCombinedAmount` | USD |
| acciones | `WeightedAverageNumberOfDilutedSharesOutstanding`, `EntityCommonStockSharesOutstanding` (dei) | acciones |

Los conceptos de la lista vienen de la taxonomía pública US-GAAP. El orden pone primero el que usan la mayoría de las
empresas desde 2018 (ingresos por contratos con clientes) y deja los antiguos de respaldo.

## Cómo se arman los trimestres

1. **Por `frame`.** La SEC publica, para cada dato, un campo `frame` (por ejemplo `CY2026Q1` para un flujo de
   trimestre, `CY2026Q1I` para un saldo al cierre). Hay un solo dato por `frame`, y es la última versión presentada,
   así que las correcciones ya entran.
2. **Respaldo por duración.** Si un dato no trae `frame`, cuenta como trimestre si el periodo dura de 85 a 97 días (un
   trimestre fiscal de 13 semanas son 91 días; el margen cubre años de 52 y 53 semanas).
3. **Acumulados.** Muchas empresas reportan el flujo de caja solo acumulado en el año (6 y 9 meses). El trimestre sale
   de restar el acumulado anterior con el mismo inicio, y se marca `calculado`. El cuarto trimestre es casi siempre así:
   el año menos los primeros nueve meses (lo mismo que el año menos los otros tres trimestres).
4. **Si hay dos versiones del mismo periodo**, gana la presentada más tarde (`filed` más reciente).

## Qué avisa

| Aviso | Cuándo |
|---|---|
| `partidas-raras` | utilidad neta mayor que la operativa por más de 15 %, con operativa positiva. 15 % deja pasar diferencias normales de intereses e impuestos y marca las que suelen venir de algo que no se repite |
| `sin-margen-bruto` | no hay utilidad bruta reportada (bancos, aseguradoras): el margen queda vacío, no en cero |
| `atrasado` | en `submissions` hay un 10-Q o 10-K presentado después del dato más nuevo |
| `calculado` | el trimestre salió de restar acumulados |
