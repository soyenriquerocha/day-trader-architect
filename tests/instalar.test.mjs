// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// instalar.mjs: plan sin --si, rellena campos, no pisa memoria/ ni trabajo/, respalda lo que pisa, combina listas,
// anota ESTADO.md, se niega en el plugin, en $HOME y con llaves, y escribe .mcp.json solo con ${VAR}.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rellenar, anotarEstado, lineasQueFaltan, buscarSecretos, revisarMcp, planear, revisarLimitesRellenos } from "../skills/empezar/scripts/instalar.mjs";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(RAIZ, "skills", "empezar", "scripts", "instalar.mjs");
const PLANTILLA_REAL = path.join(RAIZ, "plantilla-agente");

const temporal = (p = "inst-") => fs.mkdtempSync(path.join(os.tmpdir(), p));
const escribir = (base, rel, texto) => {
  const r = path.join(base, rel);
  fs.mkdirSync(path.dirname(r), { recursive: true });
  fs.writeFileSync(r, texto);
};
const leer = (base, rel) => fs.readFileSync(path.join(base, rel), "utf8");
const existe = (base, rel) => fs.existsSync(path.join(base, rel));

function correr(args, env = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
  return { codigo: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** Plantilla chica de prueba. */
function plantillaChica() {
  const p = temporal("plantilla-");
  escribir(p, "CLAUDE.md", "# Agente de «NOMBRE»\nTrato: «TRATO»\nReglas:\n«REGLAS»\nHoy: «FECHA»\nCita «normal» sin tocar.\n@memoria/voz.md\n");
  escribir(p, "memoria/voz.md", "Voz de «NOMBRE»\n");
  escribir(p, "memoria/bitacora.md", "# Bitácora\n");
  escribir(p, "trabajo/.gitkeep", "");
  escribir(p, ".claude/agents/«AYUDANTE».md", "---\nname: «AYUDANTE»\n---\n");
  escribir(p, ".gitignore", "# llaves\n.env\n.env.*\n.DS_Store\n");
  escribir(p, "env.example", "# Llaves\n");
  escribir(p, "ESTADO.md", "# Estado\nEstado: listo «FECHA».\n\n## Qué se hizo\n\n## Qué sigue\n");
  return p;
}
// Los seis números de memoria/limites.json: el instalador se niega si no son números.
const NUMEROS = { CAPITAL: 10000, RIESGO_PCT: 0.5, PERDIDA_DIA_PCT: 1.5, POSICION_MAX_PCT: 25, R_MINIMO: 1.3, MAX_OPERACIONES_DIA: 2 };
/** Un valor para cada campo de la plantilla real (texto de relleno, y números donde van números). */
function camposReales() {
  const campos = new Set();
  const recorrer = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = path.join(dir, e.name);
      for (const m of e.name.matchAll(/«([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9_]*)»/g)) campos.add(m[1]);
      if (e.isDirectory()) recorrer(r);
      else for (const m of fs.readFileSync(r, "utf8").matchAll(/«([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9_]*)»/g)) campos.add(m[1]);
    }
  };
  recorrer(PLANTILLA_REAL);
  return { ...Object.fromEntries([...campos].map((c) => [c, `valor-de-${c.toLowerCase()}`])), ...NUMEROS };
}
const DATOS = { NOMBRE: "Ana", TRATO: "tú", REGLAS: ["Cerrar con pregunta", "Sin promesas"], AYUDANTE: "estratega" };
function datosEn(dir, datos = DATOS) {
  const f = path.join(dir, "respuestas.json");
  fs.writeFileSync(f, JSON.stringify(datos));
  return f;
}

test("--help sale con 0 y explica; argumentos raros o faltantes salen con 2", () => {
  const h = correr(["--help"]);
  assert.equal(h.codigo, 0);
  assert.match(h.stdout, /--plantilla/);
  assert.match(h.stdout, /memoria\//);
  assert.equal(correr(["--inventado"]).codigo, 2);
  assert.equal(correr(["--plantilla", "x"]).codigo, 2);
  const d = temporal();
  assert.equal(correr(["--plantilla", "/no/existe", "--destino", d, "--datos", datosEn(d)]).codigo, 2);
  const roto = path.join(d, "roto.json");
  fs.writeFileSync(roto, "{ no es json");
  assert.equal(correr(["--plantilla", plantillaChica(), "--destino", d, "--datos", roto]).codigo, 2);
});

test("sin --si no escribe nada y muestra el plan", () => {
  const p = plantillaChica();
  const d = temporal();
  const datos = datosEn(temporal());
  const r = correr(["--plantilla", p, "--destino", d, "--datos", datos]);
  assert.equal(r.codigo, 0, r.stderr);
  assert.match(r.stdout, /no escribí nada/);
  assert.match(r.stdout, /CLAUDE\.md/);
  assert.match(r.stdout, /\.claude\/agents\/estratega\.md/);
  assert.deepEqual(fs.readdirSync(d), []);
});

test("con --si rellena los campos (texto, lista, FECHA, nombre de archivo) y anota ESTADO.md", () => {
  const p = plantillaChica();
  const d = temporal();
  const r = correr(["--plantilla", p, "--destino", d, "--datos", datosEn(temporal()), "--si", "--json"]);
  assert.equal(r.codigo, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, true);
  assert.equal(j.escrito, true);
  const claude = leer(d, "CLAUDE.md");
  assert.match(claude, /# Agente de Ana/);
  assert.match(claude, /Trato: tú/);
  assert.match(claude, /- Cerrar con pregunta\n- Sin promesas/);
  assert.match(claude, /Hoy: \d{4}-\d{2}-\d{2}/);
  assert.match(claude, /Cita «normal» sin tocar/, "las comillas en minúsculas no son campos");
  assert.ok(existe(d, ".claude/agents/estratega.md"));
  assert.match(leer(d, ".claude/agents/estratega.md"), /name: estratega/);
  assert.ok(existe(d, "trabajo/.gitkeep"));
  const estado = leer(d, "ESTADO.md");
  assert.match(estado, /## Qué se hizo\n- \d{4}-\d{2}-\d{2} · Instalé el agente/);
  assert.match(estado, /## Qué sigue/);
});

test("nunca pisa memoria/ ni trabajo/; lo demás lo pisa con copia en .respaldo/; combina .gitignore", () => {
  const p = plantillaChica();
  escribir(p, "trabajo/plantilla.md", "de la plantilla\n");
  const d = temporal();
  escribir(d, "memoria/voz.md", "MI VOZ, NO LA TOQUES\n");
  escribir(d, "trabajo/plantilla.md", "mi pieza\n");
  escribir(d, "CLAUDE.md", "mi CLAUDE viejo\n");
  escribir(d, ".gitignore", "node_modules/\n.env\n");
  const datos = datosEn(temporal());
  const plan = correr(["--plantilla", p, "--destino", d, "--datos", datos, "--json"]);
  const j = JSON.parse(plan.stdout);
  const accion = (rel) => j.archivos.find((a) => a.rel === rel).accion;
  assert.equal(accion("memoria/voz.md"), "conservar");
  assert.equal(accion("trabajo/plantilla.md"), "conservar");
  assert.equal(accion("memoria/bitacora.md"), "crear", "lo que falta en memoria/ sí se crea");
  assert.equal(accion("CLAUDE.md"), "pisar");
  assert.equal(accion(".gitignore"), "combinar");

  const r = correr(["--plantilla", p, "--destino", d, "--datos", datos, "--si"]);
  assert.equal(r.codigo, 0, r.stderr);
  assert.equal(leer(d, "memoria/voz.md"), "MI VOZ, NO LA TOQUES\n");
  assert.equal(leer(d, "trabajo/plantilla.md"), "mi pieza\n");
  assert.match(leer(d, "CLAUDE.md"), /Agente de Ana/);
  const respaldos = fs.readdirSync(path.join(d, ".respaldo"));
  assert.equal(respaldos.length, 1);
  assert.equal(leer(d, `.respaldo/${respaldos[0]}/CLAUDE.md`), "mi CLAUDE viejo\n");
  const gi = leer(d, ".gitignore");
  assert.match(gi, /^node_modules\/\n\.env\n/);
  assert.equal(gi.match(/^\.env$/gm).length, 1, "no duplica .env");
  assert.match(gi, /^\.env\.\*$/m);
  assert.match(gi, /^\.DS_Store$/m);

  // Segunda corrida: todo igual, nada que pisar, ESTADO.md recibe otra línea (no se pisa).
  const otra = JSON.parse(correr(["--plantilla", p, "--destino", d, "--datos", datos, "--si", "--json"]).stdout);
  assert.equal(otra.pisar, 0);
  assert.equal(otra.crear, 0);
  assert.equal(leer(d, "ESTADO.md").match(/Instalé el agente/g).length, 2);
});

test("ESTADO.md existente: conserva lo que tiene y agrega la línea al final de «Qué se hizo»", () => {
  const p = plantillaChica();
  const d = temporal();
  escribir(d, "ESTADO.md", "# Estado\nEstado: a medias\n\n## Qué se hizo\n- 2026-01-01 · algo mío\n\n## Decisiones\n- usar tú\n");
  assert.equal(correr(["--plantilla", p, "--destino", d, "--datos", datosEn(temporal()), "--si"]).codigo, 0);
  const e = leer(d, "ESTADO.md");
  assert.match(e, /Estado: a medias/);
  assert.match(e, /- 2026-01-01 · algo mío\n- \d{4}-\d{2}-\d{2} · Instalé el agente/);
  assert.match(e, /## Decisiones\n- usar tú/);
});

test("faltan campos: el plan sale con 1 y los nombra; con --si no escribe nada", () => {
  const p = plantillaChica();
  const d = temporal();
  const datos = datosEn(temporal(), { NOMBRE: "Ana" });
  const plan = correr(["--plantilla", p, "--destino", d, "--datos", datos]);
  assert.equal(plan.codigo, 1);
  assert.match(plan.stdout, /Faltan campos: «AYUDANTE», «REGLAS», «TRATO»/);
  const si = correr(["--plantilla", p, "--destino", d, "--datos", datos, "--si"]);
  assert.equal(si.codigo, 1);
  assert.match(si.stderr, /No escribí nada/);
  assert.deepEqual(fs.readdirSync(d), []);
});

test("se niega en la carpeta del plugin, dentro de ella, en $HOME y en ~/.claude", () => {
  const p = plantillaChica();
  const datos = datosEn(temporal());
  for (const destino of [RAIZ, path.join(RAIZ, "algo")]) {
    const r = correr(["--plantilla", p, "--destino", destino, "--datos", datos, "--si"]);
    assert.equal(r.codigo, 1, destino);
    assert.match(r.stderr, /plugin/);
  }
  assert.ok(!fs.existsSync(path.join(RAIZ, "algo")));
  const casa = temporal("casa-");
  const enCasa = correr(["--plantilla", p, "--destino", casa, "--datos", datos, "--si"], { HOME: casa });
  assert.equal(enCasa.codigo, 1);
  assert.match(enCasa.stderr, /carpeta personal/);
  assert.deepEqual(fs.readdirSync(casa), []);
  const enClaude = correr(["--plantilla", p, "--destino", path.join(casa, ".claude", "x"), "--datos", datos, "--si"], { HOME: casa });
  assert.equal(enClaude.codigo, 1);
  assert.match(enClaude.stderr, /~\/\.claude/);
  // Una subcarpeta de $HOME sí se puede.
  assert.equal(correr(["--plantilla", p, "--destino", path.join(casa, "proyecto"), "--datos", datos, "--si"], { HOME: casa }).codigo, 0);
});

test("se niega en carpetas del sistema y en las que contienen $HOME (también llamando a instalar() directo)", async () => {
  const p = plantillaChica();
  const datos = datosEn(temporal());
  const casa = temporal("casa-");
  const padre = path.dirname(casa);
  const r = correr(["--plantilla", p, "--destino", padre, "--datos", datos, "--si"], { HOME: casa });
  assert.equal(r.codigo, 1);
  assert.match(r.stderr, /contiene tu carpeta personal/);
  assert.ok(!fs.existsSync(path.join(padre, "CLAUDE.md")));
  const sis = correr(["--plantilla", p, "--destino", "/usr/local/agente-prueba", "--datos", datos, "--si"]);
  assert.equal(sis.codigo, 1);
  assert.match(sis.stderr, /sistema/);
  const { instalar } = await import("../skills/empezar/scripts/instalar.mjs");
  assert.throws(() => instalar({ plantilla: p, destino: RAIZ, datos: JSON.parse(fs.readFileSync(datos, "utf8")) }), /plugin/);
});

test("se niega si las respuestas traen algo que parece una llave", () => {
  const d = temporal();
  const datos = datosEn(temporal(), { ...DATOS, NOMBRE: "Ana sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ012345" });
  const r = correr(["--plantilla", plantillaChica(), "--destino", d, "--datos", datos]);
  assert.equal(r.codigo, 1);
  assert.match(r.stderr, /parece una llave \(NOMBRE\)/);
  assert.deepEqual(buscarSecretos({ a: ["ghp_" + "a".repeat(36)] }), ["a[0]"]);
  assert.deepEqual(buscarSecretos({ a: "sk-1 corto", b: "${MI_LLAVE}" }), []);
});

test("se niega si limites.json saldría roto o con números que no son números", () => {
  assert.throws(() => revisarLimitesRellenos('{"cuenta": {"capital": 10,000}}'), /JSON válido/);
  const bien = { cuenta: { capital: 10000 }, riesgo: { por_operacion_pct: 0.5, por_dia_pct: 1, posicion_max_pct: 25, r_minimo: 1.3, operaciones_por_dia: 2 } };
  assert.doesNotThrow(() => revisarLimitesRellenos(JSON.stringify(bien)));
  assert.throws(() => revisarLimitesRellenos(JSON.stringify({ ...bien, riesgo: { ...bien.riesgo, r_minimo: "1.3" } })), /riesgo\.r_minimo/);
  assert.throws(() => revisarLimitesRellenos(JSON.stringify({ ...bien, cuenta: {} })), /cuenta\.capital/);
  // De punta a punta con la plantilla real: «10,000» de capital no se instala.
  const datos = { ...camposReales(), CAPITAL: "10,000" };
  const d = temporal();
  const r = correr(["--plantilla", PLANTILLA_REAL, "--destino", d, "--datos", datosEn(temporal(), datos), "--si"]);
  assert.equal(r.codigo, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /limites\.json no saldría como JSON válido/);
  assert.equal(existe(d, "memoria/limites.json"), false);
});

test("se niega si limites.json pasaría los techos o las operaciones por día no son enteras", () => {
  const bien = { cuenta: { capital: 10000 }, riesgo: { por_operacion_pct: 0.5, por_dia_pct: 1, posicion_max_pct: 25, r_minimo: 1.3, operaciones_por_dia: 2 } };
  assert.throws(() => revisarLimitesRellenos(JSON.stringify({ ...bien, riesgo: { ...bien.riesgo, por_operacion_pct: 5 } })), /por_operacion_pct = 5 pasa el techo de 2/);
  assert.throws(() => revisarLimitesRellenos(JSON.stringify({ ...bien, riesgo: { ...bien.riesgo, operaciones_por_dia: 2.5 } })), /entero/);
  assert.doesNotThrow(() => revisarLimitesRellenos(JSON.stringify({ ...bien, acepto_techos: true, riesgo: { ...bien.riesgo, por_operacion_pct: 5 } })));
  for (const cambio of [{ RIESGO_PCT: 5 }, { MAX_OPERACIONES_DIA: 2.5 }]) {
    const d = temporal();
    const r = correr(["--plantilla", PLANTILLA_REAL, "--destino", d, "--datos", datosEn(temporal(), { ...camposReales(), ...cambio }), "--si"]);
    assert.equal(r.codigo, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /No escribí nada/);
    assert.equal(existe(d, "memoria/limites.json"), false);
  }
});

test("reconoce las llaves de Alpaca (ID y secreto) y no confunde un hash ni un texto normal", () => {
  const secreto = "aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI3kM5oQ7s";
  assert.equal(secreto.length, 40);
  assert.deepEqual(buscarSecretos({ id: "mi llave es PKTESTABCDEFGHIJ12345", s: secreto, live: "AKZZ9XQ1W2E3R4T5Y6U7" }), ["id", "s", "live"]);
  assert.deepEqual(buscarSecretos({ hash: "a94a8fe5ccb19ba61c4c0873d391e987982fbbd3", t: "PKG de 2 cosas", u: "PRIMERO_SEGUNDO" }), []);
  const d = temporal();
  const datos = datosEn(temporal(), { ...DATOS, DATOS: `PKTESTABCDEFGHIJ12345 y ${secreto}` });
  const r = correr(["--plantilla", plantillaChica(), "--destino", d, "--datos", datos]);
  assert.equal(r.codigo, 1);
  assert.match(r.stderr, /parece una llave \(DATOS\)/);
  assert.equal(fs.existsSync(path.join(d, "CLAUDE.md")), false);
});

test("mcpServers: escribe .mcp.json con ${VAR} y agrega las variables a env.example; rechaza llaves escritas y type ausente", () => {
  const p = plantillaChica();
  const d = temporal();
  const mcp = {
    metricas: { type: "http", url: "https://mcp.ejemplo.com/mcp", headers: { Authorization: "Bearer ${EJEMPLO_API_KEY}" } },
    local: { type: "stdio", command: "npx", args: ["-y", "paquete"], env: { OTRO_TOKEN: "${OTRO_TOKEN}" } },
  };
  const r = correr(["--plantilla", p, "--destino", d, "--datos", datosEn(temporal(), { ...DATOS, mcpServers: mcp }), "--si"]);
  assert.equal(r.codigo, 0, r.stderr);
  const escrito = JSON.parse(leer(d, ".mcp.json"));
  assert.equal(escrito.mcpServers.metricas.type, "http");
  assert.equal(escrito.mcpServers.local.env.OTRO_TOKEN, "${OTRO_TOKEN}");
  const env = leer(d, "env.example");
  assert.match(env, /^EJEMPLO_API_KEY=$/m);
  assert.match(env, /^OTRO_TOKEN=$/m);

  const literal = { x: { type: "http", url: "https://a.com/mcp", headers: { Authorization: "Bearer abc123" } } };
  const r2 = correr(["--plantilla", p, "--destino", temporal(), "--datos", datosEn(temporal(), { ...DATOS, mcpServers: literal })]);
  assert.equal(r2.codigo, 1);
  assert.match(r2.stderr, /x\.headers\.Authorization: escribe la llave como \$\{VARIABLE\}/);
  assert.deepEqual(revisarMcp({ y: { command: "npx" } }).problemas, ['y: falta "type" explícito (stdio, http o sse)']);
  assert.match(revisarMcp({ z: { type: "http", url: "http://inseguro" } }).problemas[0], /https/);
});

test(".mcp.json existente: junta servidores sin perder los que ya estaban", () => {
  const p = plantillaChica();
  const d = temporal();
  escribir(d, ".mcp.json", JSON.stringify({ mcpServers: { viejo: { type: "stdio", command: "x" } } }));
  const mcp = { nuevo: { type: "http", url: "https://a.com/mcp" } };
  assert.equal(correr(["--plantilla", p, "--destino", d, "--datos", datosEn(temporal(), { ...DATOS, mcpServers: mcp }), "--si"]).codigo, 0);
  const j = JSON.parse(leer(d, ".mcp.json"));
  assert.deepEqual(Object.keys(j.mcpServers).sort(), ["nuevo", "viejo"]);
});

test("no escribe a través de enlaces simbólicos ni acepta valores peligrosos en nombres de archivo", () => {
  const p = plantillaChica();
  const d = temporal();
  const afuera = temporal("afuera-");
  fs.symlinkSync(afuera, path.join(d, "memoria"));
  const r = correr(["--plantilla", p, "--destino", d, "--datos", datosEn(temporal()), "--si"]);
  assert.equal(r.codigo, 1);
  assert.match(r.stderr, /enlaces simbólicos/);
  assert.deepEqual(fs.readdirSync(afuera), []);

  const malo = correr(["--plantilla", p, "--destino", temporal(), "--datos", datosEn(temporal(), { ...DATOS, AYUDANTE: "../../fuera" })]);
  assert.equal(malo.codigo, 1);
  assert.match(malo.stderr, /nombre de archivo/);
});

test("funciones: rellenar, anotarEstado y lineasQueFaltan", () => {
  assert.deepEqual(rellenar("«A» y «B» y «sí»", { A: 1 }), { texto: "1 y «B» y «sí»", faltan: ["B"] });
  assert.equal(rellenar("«L»", { L: ["x", "y"] }).texto, "- x\n- y");
  assert.equal(rellenar("«V»", { V: "" }).texto, "", "el texto vacío es un valor");
  assert.equal(anotarEstado("# E\n", "- hoy"), "# E\n\n## Qué se hizo\n- hoy\n");
  assert.equal(anotarEstado("## Qué se hizo\n\n## Qué sigue\n", "- hoy"), "## Qué se hizo\n- hoy\n\n## Qué sigue\n");
  assert.deepEqual(lineasQueFaltan("A=\n", "# para b\nB=\nA=1\n", "env.example"), ["# para b", "B="]);
});

test("la plantilla real del núcleo instala completa: CLAUDE.md < 200 líneas, imports que existen, settings sin bypass", () => {
  const plantilla = PLANTILLA_REAL;
  const campos = new Set();
  const recorrer = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = path.join(dir, e.name);
      for (const m of e.name.matchAll(/«([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9_]*)»/g)) campos.add(m[1]);
      if (e.isDirectory()) recorrer(r);
      else for (const m of fs.readFileSync(r, "utf8").matchAll(/«([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9_]*)»/g)) campos.add(m[1]);
    }
  };
  recorrer(plantilla);
  // Cada campo de la plantilla está documentado en la tabla de la entrevista. Los del repo (los que se rellenan al
  // especializar) solo se toleran mientras el núcleo esté sin especializar: después ya no deben aparecer.
  const tabla = fs.readFileSync(path.join(RAIZ, "skills", "empezar", "references", "entrevista.md"), "utf8");
  const DEL_REPO = new Set(["DOMINIO", "SLUG", "ESPECIALISTA", "NOMBRE_BONITO"]);
  for (const c of campos) if (!DEL_REPO.has(c)) assert.match(tabla, new RegExp("\\| `" + c + "` \\|"), `campo ${c} falta en la tabla de entrevista.md`);

  // Un campo que aparece en un nombre de archivo necesita un valor que sirva como nombre.
  const datos = { ...Object.fromEntries([...campos].map((c) => [c, `valor-de-${c.toLowerCase()}`])), ...NUMEROS };
  const d = temporal();
  const r = correr(["--plantilla", plantilla, "--destino", d, "--datos", datosEn(temporal(), datos), "--si", "--json"]);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  const claude = leer(d, "CLAUDE.md");
  assert.ok(claude.split("\n").length < 200, "CLAUDE.md < 200 líneas");
  assert.doesNotMatch(claude, /«[A-Z_]+»/);
  for (const m of claude.matchAll(/^@(\S+)$/gm)) assert.ok(existe(d, m[1]), `el import @${m[1]} existe`);
  assert.doesNotMatch(claude, /^@memoria\/bitacora\.md$/m, "la bitácora no se importa");
  for (const f of ["voz", "marca", "metas", "bitacora", "aprendizajes"]) assert.ok(existe(d, `memoria/${f}.md`), f);
  const settings = JSON.parse(leer(d, ".claude/settings.json"));
  const s = JSON.stringify(settings);
  assert.doesNotMatch(s, /bypassPermissions|dontAsk/);
  assert.equal(settings.permissions.disableBypassPermissionsMode, "disable");
  assert.equal(settings.permissions.disableAutoMode, "disable");
  assert.ok(!(settings.permissions.allow || []).some((x) => /^(Bash|Write|Edit|Read)(\(\*\))?$/.test(x)), "sin allow amplios");
  assert.ok(settings.permissions.deny.includes("Read(./.env)"));
  // El hook de puertas viaja con el agente: anota sellos (UserPromptSubmit) y revisa órdenes (PreToolUse).
  assert.ok(existe(d, ".claude/hooks/puertas.mjs"));
  assert.match(JSON.stringify(settings.hooks.UserPromptSubmit), /puertas\.mjs/);
  assert.match(JSON.stringify(settings.hooks.PreToolUse), /puertas\.mjs/);
  assert.match(leer(d, ".claude/rules/trabajo.md"), /^---\npaths:\n\s+- "trabajo\/\*\*"/);
  const agentes = fs.readdirSync(path.join(d, ".claude", "agents")).filter((n) => n.endsWith(".md"));
  assert.ok(agentes.length >= 1, "hay al menos un subagente");
  for (const a of agentes) assert.match(leer(d, `.claude/agents/${a}`), /memory: project/, a);
  assert.match(leer(d, ".gitignore"), /^\.env$/m);
  assert.ok(existe(d, "trabajo/.gitkeep"));
  assert.match(leer(d, "ESTADO.md"), /## Qué se hizo\n- \d{4}-\d{2}-\d{2} · Instalé/);
});

test("planear() es puro: no crea la carpeta destino", () => {
  const d = path.join(temporal(), "nueva");
  const plan = planear({ plantilla: plantillaChica(), destino: d, datos: DATOS, hoy: "2026-12-12" });
  assert.equal(plan.faltan.length, 0);
  assert.ok(!fs.existsSync(d));
});
