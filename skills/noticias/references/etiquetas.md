<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Etiquetas por tema y lo ya visto

## Las 8 etiquetas
El script busca palabras en español y en inglés en el titular y usa la primera etiqueta que encaje, en este orden.
Si ninguna encaja, queda `otro`.

| Etiqueta | Qué entra | Algunas palabras |
|---|---|---|
| `resultados` | Reportes trimestrales, ingresos, utilidad | resultados, ingresos, utilidad, earnings, revenue |
| `pronostico` | Lo que la empresa espera para adelante | pronóstico, perspectiva, guidance, outlook |
| `analistas` | Cambios de recomendación o precio objetivo de terceros | analista, precio objetivo, upgrade, downgrade |
| `fusiones-y-compras` | Compras, fusiones, ofertas por la empresa | fusión, adquisición, merger, takeover |
| `dinero` | Emisiones de acciones, recompras, dividendos, deuda | oferta de acciones, recompra, dividendo, offering |
| `gente` | Directivos que llegan o se van | nombra, renuncia, director general, CEO |
| `legal-y-reguladores` | Demandas, investigaciones, multas, aprobaciones | demanda, investigación, regulador, lawsuit |
| `operacion` | Productos, contratos, retiros del mercado, paros | contrato, suministro, recall, strike |

Los avisos 8-K toman la etiqueta de su primer ítem conocido (por ejemplo 2.02 → `resultados`, 5.02 → `gente`).

Una etiqueta es una ayuda para leer rápido, no un juicio. Si el titular confunde, dilo y abre la fuente.

## Lo ya visto
- Cada noticia tiene un `id` (huella de su fuente y su enlace). La primera vez que aparece queda en
  `trabajo/estado/vistos.json` y la siguiente corrida ya no la muestra (`--todo` la vuelve a mostrar).
- Lo visto se olvida a los **21 días**: tres semanas cubren un reporte trimestral y sus secuelas sin que el archivo
  crezca sin fin.
- Ese archivo solo guarda huellas y fechas, nunca el texto de tus mensajes.

## «Se mueve fuera de lo normal»
Una acción «se mueve» si la distancia entre su precio y el cierre de ayer ya llegó a 0.8 veces su ATR diario (su
rango típico de 14 sesiones): gastó casi todo lo que suele moverse en un día. Sin velas diarias, se usa 4 %. Moverse
no es una señal: es una razón para buscar qué pasó.
