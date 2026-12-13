---
name: exportar
description: >-
  ES: Copia las skills de trading del plugin a la carpeta .claude/skills/ del proyecto, para que el agente las tenga
  aunque el plugin no esté instalado (otra compu, un equipo, un repo compartido). Muestra el plan primero y copia con
  «sí». Úsala cuando digan «exporta las skills», «quiero usarlo sin el plugin», «pásame las skills a mi proyecto»,
  «que mi equipo lo tenga sin instalar nada», aunque no digan «exportar». No es para armar el agente (skill empezar).
  EN: Copies the plugin's domain skills into the project's .claude/skills/. Use when «use it without the plugin».
license: MIT
metadata:
  version: "1.0.0"
  autor: "Enrique Rocha · tododeia"
  repo: "soyenriquerocha/day-trader-architect"
allowed-tools: Read Glob Bash(node "${CLAUDE_SKILL_DIR}/scripts/exportar.mjs" *)
---
<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com · id er-42cd01a6 -->
<!-- Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com -->

# exportar

Copias las skills de dominio del plugin a `.claude/skills/` del proyecto. Así viajan con la carpeta: quien la abra en
Claude Code las tiene, con o sin el plugin.

## Reglas

1. **Plan primero, copia con «sí».** Sin `--si` el script solo dice qué haría. El «sí» es explícito y en el mismo
   turno del plan.
2. **Nunca borra nada.** Lo que ya existe y es distinto se pisa, pero antes queda copia en `.respaldo/<fecha-hora>/`.
3. **Solo al proyecto.** El script se niega si el destino es el plugin, la carpeta personal o `~/.claude`.
4. **Avisa lo que no viaja.** `empezar` (necesita la plantilla del plugin) y `exportar` no se copian. Las skills que
   usan archivos del plugin (`${CLAUDE_PLUGIN_ROOT}`) se copian, pero esa parte no funciona sin el plugin: dilo.
5. **La guardia del plugin no viaja, la del proyecto sí.** Si la carpeta tiene un agente armado con `empezar`, trae
   su propia guardia en `.claude/hooks/guardia.mjs`: sigue frenando órdenes por código sin el plugin. Si no lo tiene,
   dilo en el plan: las reglas de `CLAUDE.md` siguen pidiendo «sí», pero ya no hay un portero por código.
6. **Las órdenes siguen con sus tres puertas.** Sin el plugin, la orden se escribe `/ticket <SÍMBOLO>` (sin el prefijo
   `day-trader-architect:`); `ticket` sigue exigiendo riesgo en PASA y la frase de sello que teclea la persona, así que
   en una carpeta sin agente se niega a mandar. Esto no es asesoría financiera, con o sin plugin.

## Pasos

### 1. Plan
Desde la carpeta del proyecto, corre (ejecútalo, no lo leas):
`node "${CLAUDE_SKILL_DIR}/scripts/exportar.mjs" --destino .`
Si pidió solo algunas: agrega `--skills nombre1,nombre2`. Muestra el plan: qué skills, cuántos archivos nuevos, cuáles
pisaría (con copia) y los avisos. Cierra con «¿Las copio?».
**Listo cuando** la persona vio el plan y dijo «sí» o «no».

### 2. Copiar
Con el «sí», el mismo comando con `--si`. Anota en `ESTADO.md` (Decisiones) qué se exportó y la versión del plugin.
**Listo cuando** el script dice «Listo» y sale con 0.

### 3. Entregar
Di en 3 líneas: dónde quedaron, que para actualizarlas tras una versión nueva del plugin se repite esta skill (el
calendario de mercado que viaja con cada skill también caduca), y si la carpeta tiene o no su propia guardia.

## Cuándo leer más
- Si no sabes qué skills trae el plugin: lista `skills/` del plugin con Glob (menos `empezar` y `exportar`).
- Opciones del script (`--skills`, `--json`): `node "${CLAUDE_SKILL_DIR}/scripts/exportar.mjs" --help`.

## Qué NO hace
- No borra skills ni archivos del proyecto.
- No copia la guardia, los hooks ni la plantilla (la guardia del proyecto la pone `empezar`).
- No manda órdenes ni abre tickets.
- No escribe en `~/.claude` ni en el plugin.
