<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Conectores y llaves

## Contenido
- [Cómo entran los datos](#cómo-entran-los-datos-en-este-orden-de-preferencia)
- [Los conectores de trading](#los-conectores-de-trading)
- [Cómo se escribe en `respuestas.json`](#cómo-se-escribe-en-respuestasjson)
- [Lo que dices al ofrecer un conector](#lo-que-dices-al-ofrecer-un-conector)
- [Si la persona pega una llave en el chat](#si-la-persona-pega-una-llave-en-el-chat)

Un conector (servidor MCP: un programa que le da a Claude herramientas para leer o hacer cosas en otro servicio) es
opcional. El agente funciona sin ninguno: los datos entran porque la persona los pega o exporta.

## Cómo entran los datos (en este orden de preferencia)
1. **Lo pega o exporta la persona** (un CSV, una captura, un texto). Gratis, sin llaves. Recomiéndalo para el primer
   agente.
2. **Un conector que ella conecta** con su cuenta (MCP). Cómodo para leer métricas cada semana.
3. **Una API oficial con su propia llave.** Solo si el conector no existe.

Nunca: scraping (un robot que abre la página y copia datos). Ni de trading ni de ningún otro sitio.

## Los conectores de trading
Solo conectores oficiales o los que la persona conecta ella misma. Ninguno es requisito: sin conector, los scripts
leen precios con la llave de Alpaca papel de su `.env`, con un CSV que ella exporte o con datos de ejemplo
(`--offline`). Recomienda «ninguno por ahora» en el primer agente.

| Conector | Qué lee o hace | ¿Escribe? | Tipo | Comando oficial | Variables | De dónde sale la llave |
|---|---|---|---|---|---|---|
| Alpaca · perfil lectura (el recomendado si quiere conector) | Su cuenta de papel, activos, precios y titulares | No: sin el grupo `trading` el servidor no expone herramientas de órdenes | `stdio` | `uvx alpaca-mcp-server==2.4.1` (versión fija; necesita [uv](https://docs.astral.sh/uv/)); repo oficial `alpacahq/alpaca-mcp-server` | `ALPACA_API_KEY`, `ALPACA_SECRET_KEY`, `ALPACA_PAPER_TRADE`, `ALPACA_TOOLSETS` | https://app.alpaca.markets → Paper Trading → API Keys |
| Alpaca · perfil papel con órdenes | Lo anterior + órdenes en la cuenta de papel | Sí: cada orden pasa por las tres puertas (riesgo PASA, su frase de sello, la aprobación de la guardia) | `stdio` | igual, con `ALPACA_TOOLSETS` que incluye `trading` | igual | igual |
| Otro broker | Lo que exponga su servidor | Sí, con las mismas tres puertas. Dentro de la carpeta del agente, el hook `puertas.mjs` trata como orden toda herramienta que no empiece por un verbo de lectura (`get`, `list`, `search`, `read`…) y cuyo nombre traiga órdenes, operaciones o posiciones como palabra (`place_order`, `placeOrder`, `buy_stock`, `execute_trade`, `orders_post`, `close_position`…) o cuyos argumentos traigan símbolo con cantidad o lado, y la niega si no coincide con un ticket sellado; la guardia pide aprobación para las que reconoce por su nombre. Un nombre muy raro puede escapar a la guardia: revisa con `/mcp` qué herramientas expone y desconfía de las que no entiendas | el suyo | lo conecta la persona por su cuenta | — | — |

Nunca se ofrecen los grupos de opciones, cripto ni préstamos de acciones. Costos: `s/d` (sin dato); consulta la
página de precios de Alpaca (https://alpaca.markets/pricing) el día que conectes. En la v1 no se conectan servicios de
mensajería ni hojas de cálculo.

Lo que se escribe en `respuestas.json` (los valores por defecto son los seguros):
```json
{
  "mcpServers": {
    "alpaca": {
      "type": "stdio",
      "env": {
        "ALPACA_PAPER_TRADE": "${ALPACA_PAPER_TRADE:-true}",
        "ALPACA_TOOLSETS": "${ALPACA_TOOLSETS:-account,assets,stock-data,news}",
        "ALPACA_API_KEY": "${ALPACA_API_KEY}",
        "ALPACA_SECRET_KEY": "${ALPACA_SECRET_KEY}"
      },
      "command": "uvx",
      "args": ["alpaca-mcp-server==2.4.1"]
    }
  }
}
```
**Por qué esa versión y cómo comprobar el perfil.** `ALPACA_TOOLSETS` y sus grupos (`account`, `trading`,
`watchlists`, `assets`, `stock-data`, `news`…) están documentados en el repo oficial para la serie 2 del servidor; la
versión queda fija (`==2.4.1`, la vigente al publicar este plugin) para que una actualización no cambie qué
herramientas aparecen. Después de conectar, pide a la persona que escriba `/mcp`, abra el servidor `alpaca` y mire su
lista de herramientas: en el perfil de lectura no debe aparecer ninguna de órdenes (ni `close_position`, ni
`place_stock_order`, ni las de cancelar o reemplazar una orden). Si aparece alguna, el perfil no se respetó: díselo,
y recuerda que igual la guardia pide aprobación y el hook de puertas la niega sin un ticket sellado.

Perfil «papel con órdenes»: el mismo bloque; la persona pone en su `.env`
`ALPACA_TOOLSETS=account,assets,stock-data,news,trading` ella misma. Anótalo en el brief («papel con órdenes»): el
revisor solo acepta `trading` si el brief lo dice.

**Cómo llegan las llaves al conector.** Claude Code rellena los `${VAR}` de `.mcp.json` con las variables del entorno
con que se abrió. Claude no lee `.env`, así que la persona las carga ella en su terminal antes de abrir Claude Code
en la carpeta, por ejemplo: `set -a; source .env; set +a; claude`. Dile ese paso literal.

**APIs sin conector** (las usan los scripts de las skills, con `--offline` para practicar sin red): Alpaca Market
Data con la llave de papel, SEC EDGAR (pide `SEC_USER_AGENT` con nombre y correo que pone la persona), los archivos
públicos de la Cámara de Representantes y RSS públicos de `memoria/fuentes.json`.

## Cómo se escribe en `respuestas.json`
La clave `mcpServers` va igual que en `.mcp.json`. Reglas que el instalador comprueba por código:
- Cada servidor con `"type"` explícito: `"http"`, `"sse"` o `"stdio"`.
- `http`/`sse` con `"url"` que empieza con `https://`. `stdio` con `"command"`.
- Todo valor en `env` y `headers` lleva `${VARIABLE}`, nunca la llave escrita.
- Si algo en las respuestas parece una llave real, el instalador se niega.

```json
{
  "mcpServers": {
    "ejemplo-http": {
      "type": "http",
      "url": "https://mcp.ejemplo.com/mcp",
      "headers": { "Authorization": "Bearer ${EJEMPLO_API_KEY}" }
    },
    "ejemplo-local": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "paquete-oficial-del-servicio"],
      "env": { "EJEMPLO_TOKEN": "${EJEMPLO_TOKEN}" }
    }
  }
}
```
El instalador agrega a `env.example` cada variable que encuentra (vacía y comentada). La persona copia `env.example`
como `.env` y pone sus llaves ella misma, fuera del chat.

## Lo que dices al ofrecer un conector
- Qué va a poder leer o hacer el agente, en una línea.
- Si puede escribir (publicar, mandar), que eso siempre espera su «sí» y la guardia lo frena si no.
- Cuánto cuesta, solo si lo sabes con fuente y fecha; si no, `s/d` (sin dato) y dónde consultarlo.
- Dónde saca la llave (página oficial) y que la pone en `.env`, nunca en el chat.

## Si la persona pega una llave en el chat
No la repitas. Dile que la cambie en su servicio hoy mismo, que la nueva va solo en `.env`, y sigue sin usarla.
