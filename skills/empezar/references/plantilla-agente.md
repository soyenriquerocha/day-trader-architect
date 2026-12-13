<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->
# Lo que se escribe en el proyecto

## Contenido
- [El árbol](#el-árbol)
- [Cada archivo](#cada-archivo)
- [Respuestas](#respuestas)
- [Qué hace el instalador con lo que ya existe](#qué-hace-el-instalador-con-lo-que-ya-existe)
- [Errores que tumban el agente](#errores-que-tumban-el-agente)

## El árbol
La plantilla está en `plantilla-agente/` del plugin. El instalador la copia al proyecto y rellena los campos
`«CAMPO»` con `.arquitecto/respuestas.json`.
```
CLAUDE.md                          quién es, aviso, límites duros, reglas, @memoria/…, qué skills usar y cuándo (< 200 líneas)
.claude/agents/gestor-de-riesgo.md      segunda opinión de riesgo antes de cada ticket (memory: project, effort high)
.claude/agents/analista-fundamental.md  fichas de empresas con lo reportado a la SEC (memory: project)
.claude/rules/trabajo.md           se carga al tocar trabajo/**: carpeta del día, recibo, diario
.claude/rules/ordenes.md           se carga al tocar órdenes, riesgo, tickets y trabajo/estado/**
.claude/rules/limites.md           se carga al tocar memoria/limites.json: solo se aprieta
.claude/settings.json              niega leer .env, niega órdenes masivas y de derivados, pide permiso para órdenes
.claude/hooks/guardia.mjs          la guardia, copia del plugin (sigue cuidando aunque exportes sin el plugin)
.claude/hooks/puertas.mjs          el hook de sellos y órdenes, copia del plugin (UserPromptSubmit y PreToolUse)
.mcp.json                          solo si eligió conector; llaves como ${VAR}; type explícito
memoria/voz.md marca.md metas.md bitacora.md aprendizajes.md          (núcleo)
memoria/perfil.md setups.md limites.json fuentes.json lista-base.txt  (trading)
trabajo/                           trabajo/<fecha>-sesion/ y trabajo/estado/ los crean los scripts
ESTADO.md                          Estado · Qué se hizo · Qué sigue · Decisiones
env.example                        vacío y comentado: de dónde sale cada llave
.gitignore                         .env fuera de git
```

## Cada archivo
- **`CLAUDE.md`**: lo lee Claude cada vez que se abre la carpeta. Importa con `@memoria/voz.md`, `@memoria/marca.md`,
  `@memoria/metas.md` y `@memoria/aprendizajes.md` (un `@ruta` mete ese archivo entero en el contexto). La bitácora
  **no** se importa: crece cada semana y llenaría el contexto; se lee cuando hace falta.
- **`.claude/agents/gestor-de-riesgo.md`** y **`analista-fundamental.md`**: subagentes con `memory: project`
  (recuerdan entre sesiones dentro de este proyecto), solo las herramientas que necesitan y `model`/`effort` escritos,
  para que no dependan del valor por defecto. Llevan `Bash` solo para correr los scripts de lectura del plugin
  (`riesgo`, `tamano`, `simulador`, `hechos`): dilo en «Supuse esto».
- **`.claude/rules/*.md`**: con `paths:` en el encabezado, Claude solo las carga cuando toca esos archivos.
  `trabajo.md` define el recibo y el diario; `ordenes.md` dice que la evidencia de las tres puertas solo la escriben
  los scripts; `limites.md` dice que los límites solo se aprietan.
- **`.claude/settings.json`**: modo normal, el modo «saltarse permisos» apagado, `.env` negado, permiso explícito para
  `git push`, `curl` y las herramientas de órdenes de Alpaca; niega cerrar o cancelar todo, opciones, cripto y cambiar
  la cuenta. Registra la guardia del proyecto (`.claude/hooks/guardia.mjs`) y el hook de puertas (`.claude/hooks/puertas.mjs`, también en UserPromptSubmit). Nunca `allow` amplios (`Bash(*)`,
  `Write(*)`) ni `bypassPermissions`.
- **`.mcp.json`**: solo si eligió conectores. Ver [conectores.md](conectores.md).
- **`memoria/`**: la memoria del agente. `voz` (cómo suena y las frases de consejo que nunca dice), `marca` (estilo
  y cuenta), `metas` (qué empuja y cómo se mide), `bitacora` (una línea por operación y cómo le fue), `aprendizajes`
  (lo que ya sabemos, con evidencia), `perfil` (país, regulador, horario, errores típicos), `setups` (las entradas que
  practica, en palabras), `lista-base.txt` (sus símbolos), `fuentes.json` (de dónde salen titulares) y
  **`limites.json`** (sus límites de riesgo: la única fuente de verdad de los scripts; el agente nunca los afloja).
- **`trabajo/`**: las entregas. Empieza vacío (`.gitkeep` es un archivo vacío para que git guarde la carpeta).
- **`ESTADO.md`**: dónde va el proyecto. El instalador le agrega una línea cada vez que corre.
- **`env.example`**: la lista de llaves sin valores. La persona copia el archivo como `.env` y llena las suyas.

## Respuestas
`.arquitecto/respuestas.json` es un objeto JSON. Cada clave en MAYÚSCULAS rellena su `«CAMPO»`. Texto, número o
sí/no se pegan tal cual; una lista se escribe como renglones «- …». `FECHA` la pone el instalador (hoy). La clave
`mcpServers` (en minúsculas) es opcional y escribe `.mcp.json`.

```json
{
  "NOMBRE": "Ana",
  "PAIS": "Colombia",
  "EXPERIENCIA": "menos de un año",
  "REGULADOR": "SFC (Superintendencia Financiera de Colombia)",
  "ZONA_HORARIA": "America/Bogota",
  "OBJETIVO": "Preparar cada mañana mi plan del día en papel: qué mirar, dónde entraría, dónde saldría y cuánto arriesgo, y llevar mi bitácora.",
  "VENTANA_INICIO": "09:40",
  "VENTANA_FIN": "11:30",
  "CAPITAL": 10000,
  "RIESGO_PCT": 0.5,
  "RIESGO_USD": "50.00",
  "PERDIDA_DIA_PCT": 1,
  "PERDIDA_DIA_USD": "100.00",
  "MAX_OPERACIONES_DIA": 2,
  "POSICION_MAX_PCT": 25,
  "R_MINIMO": 1.3,
  "ERRORES_TIPICOS": ["Mover el stop en contra cuando el precio se acerca."],
  "REGLAS": ["No mover el stop en contra una vez dentro."],
  "SETUPS": ["ruptura del rango inicial (la primera media hora)"],
  "LISTA_BASE": "ZZAA\nZZAB\nZZAC\nZZAD\nZZAE",
  "METRICA_PRINCIPAL": "R promedio por operación cerrada en papel",
  "FRECUENCIA": "cada viernes al cierre",
  "FUENTE_METRICAS": "trabajo/estado/operaciones.jsonl",
  "PUNTO_DE_PARTIDA": "0 operaciones registradas",
  "DATOS": "Alpaca Market Data con su llave de papel; sin llave, CSV que exporte o datos de ejemplo.",
  "DESTINO": "cuaderno",
  "CONECTORES": "Ninguno por ahora. Precios con tu llave de Alpaca papel o con CSV; órdenes al cuaderno de papel.",
  "MODO_EXPLICA": "sí",
  "NOMBRE_AGENTE": "el copiloto de Ana",
  "NEGOCIO": "la cuenta de práctica de Ana",
  "OFERTA": "Acciones y ETF de EE.UU., intradía, solo en largo.",
  "PUBLICO": "Solo Ana: el agente no publica ni le escribe a nadie.",
  "IDIOMA": "español",
  "TRATO": "tú",
  "VOZ_TONO": "Directo y sereno: datos, reglas y límites; sin hype.",
  "VOZ_SI": ["«cumple la regla»", "«tu plan dice»", "«tu límite es»", "«en el pasado reciente»"],
  "VOZ_NO": ["«te recomiendo comprar»", "«va a subir»", "«ganancia segura»"],
  "VOZ_EJEMPLOS": ["[FALTA: no hace falta; el agente no escribe por ti]"],
  "MARCA_FRASE": "Practico rupturas del rango inicial con riesgo fijo por operación.",
  "DIFERENCIA": "Todavía sin ventaja comprobada: por eso modo papel (supuesto).",
  "MARCA_NO": "No opero opciones, cripto, cortos ni con margen.",
  "NO_HACER": ["Recomendar comprar o vender.", "Prometer ganancias.", "Mandar órdenes sin las tres puertas.", "Mover el stop en contra.", "Aflojar límites."],
  "METAS": ["Registrar 40 operaciones en papel siguiendo el plan."],
  "PRIMERA_PIEZA": "el plan del día en papel para tu lista: el escáner y una entrada con su stop"
}
```
Los seis números (`CAPITAL`, `RIESGO_PCT`, `PERDIDA_DIA_PCT`, `MAX_OPERACIONES_DIA`, `POSICION_MAX_PCT`, `R_MINIMO`)
van como números de JSON, sin comillas y sin separador de miles: rellenan `memoria/limites.json`, que debe quedar
como JSON válido. `RIESGO_USD` y `PERDIDA_DIA_USD` los calculas tú (`CAPITAL × pct ÷ 100`, dos decimales) y
`revisar-limites.mjs` comprueba que cuadren. Con conector de Alpaca, suma la clave `mcpServers` de
[conectores.md](conectores.md).

Si en el plan sale como faltante un campo que no está en la tabla de
[entrevista.md](entrevista.md#de-respuesta-a-campo), la plantilla del plugin quedó a medias: no lo inventes, avísalo
como error del plugin.

## Qué hace el instalador con lo que ya existe
| Caso | Qué hace |
|---|---|
| El archivo no existe | Lo crea |
| Existe y es igual | Nada |
| Existe en `memoria/` o `trabajo/` | **Nada, nunca.** Es de la persona |
| `.gitignore` o `env.example` en la raíz | Agrega solo los renglones que faltan |
| `ESTADO.md` | Lo crea, o le agrega una línea en «Qué se hizo» |
| `.mcp.json` existente | Junta los servidores; los del mismo nombre se reemplazan (con copia) |
| Cualquier otro distinto | Lo pisa, con copia antes en `.respaldo/<fecha-hora>/` |

Se niega si el destino es el plugin, `~`, `~/.claude`, la raíz del disco, hay enlaces simbólicos en el camino, las
respuestas traen algo que parece una llave, o (con `--si`) falta un campo.

## Errores que tumban el agente
Lo mismo que revisa el `revisor`:
1. `CLAUDE.md` de 200 líneas o más, o con un `«CAMPO»` sin rellenar.
2. Un `@memoria/…` que apunta a un archivo que no existe.
3. `settings.json` con `bypassPermissions`, `allow` amplios o sin negar `.env`.
4. `.mcp.json` con una llave escrita en vez de `${VAR}`, o un servidor sin `type`.
5. Falta alguno de los cinco archivos de `memoria/`.
6. Reglas que contradicen la entrevista (por ejemplo, de usted cuando pidió de tú).
7. `memoria/limites.json` que no es JSON válido, sin `paper: true` o sin `require_stop: true`, con un permiso
   encendido o con números sobre los techos (lo comprueba `revisar-limites.mjs`).
8. `CLAUDE.md` sin el aviso «no es asesoría financiera» o sin las tres puertas.
