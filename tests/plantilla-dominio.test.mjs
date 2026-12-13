// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// La plantilla de trading instalada con el ejemplo de respuestas de references/plantilla-agente.md: limites.json sale
// JSON válido en papel, revisar-limites.mjs pasa, CLAUDE.md queda corto y completo, y el conector no duplica variables.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const INSTALAR = path.join(RAIZ, "skills", "empezar", "scripts", "instalar.mjs");
const REVISAR = path.join(RAIZ, "skills", "empezar", "scripts", "revisar-limites.mjs");
const PLANTILLA = path.join(RAIZ, "plantilla-agente");

function ejemplo() {
  const doc = fs.readFileSync(path.join(RAIZ, "skills", "empezar", "references", "plantilla-agente.md"), "utf8");
  const m = doc.match(/```json\n(\{\n  "NOMBRE"[\s\S]*?\n\})\n```/);
  assert.ok(m, "plantilla-agente.md trae el ejemplo de respuestas");
  return JSON.parse(m[1]);
}
function instalar(datos) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dta-"));
  const destino = path.join(tmp, "proyecto");
  const archivo = path.join(tmp, "respuestas.json");
  fs.writeFileSync(archivo, JSON.stringify(datos));
  const r = spawnSync(process.execPath, [INSTALAR, "--plantilla", PLANTILLA, "--destino", destino, "--datos", archivo, "--si"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return destino;
}
const leer = (d, rel) => fs.readFileSync(path.join(d, rel), "utf8");

test("cada campo del ejemplo está en la tabla y el ejemplo cubre todos los campos de la plantilla", () => {
  const tabla = leer(RAIZ, "skills/empezar/references/entrevista.md");
  const datos = ejemplo();
  for (const k of Object.keys(datos)) assert.match(tabla, new RegExp("\\| `" + k + "` \\|"), k);
});

test("instala el ejemplo de trading: límites válidos en papel, revisar-limites en 0, CLAUDE.md completo", () => {
  const d = instalar(ejemplo());
  const lim = JSON.parse(leer(d, "memoria/limites.json"));
  assert.equal(lim.paper, true);
  assert.equal(lim.require_stop, true);
  assert.equal(lim.cuenta.capital, 10000);
  assert.equal(lim.cuenta.destino, "cuaderno");
  assert.deepEqual(Object.values(lim.permisos), [false, false, false, false, false]);
  JSON.parse(leer(d, "memoria/fuentes.json"));
  const r = spawnSync(process.execPath, [REVISAR, "--proyecto", d], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const claude = leer(d, "CLAUDE.md");
  assert.ok(claude.split("\n").length < 200);
  assert.match(claude, /no es asesoría financiera/i);
  assert.match(claude, /tres puertas/);
  assert.match(claude, /`escaner`/);
  assert.match(claude, /`congreso`/);
  for (const m of claude.matchAll(/^@(\S+)$/gm)) assert.ok(fs.existsSync(path.join(d, m[1])), m[1]);
  // Ningún campo sin rellenar en todo lo instalado.
  const recorrer = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) recorrer(p);
      else assert.doesNotMatch(fs.readFileSync(p, "utf8"), /«[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9_]*»/, p);
    }
  };
  recorrer(d);
  assert.equal(leer(d, "memoria/lista-base.txt").trim().split("\n")[0], "ZZAA");
  for (const f of ["perfil.md", "setups.md"]) assert.ok(fs.existsSync(path.join(d, "memoria", f)), f);
  for (const f of ["trabajo.md", "ordenes.md", "limites.md"]) assert.match(leer(d, `.claude/rules/${f}`), /^---\npaths:\n/, f);
});

test("con el conector de Alpaca: .mcp.json seguro y env.example sin variables repetidas", () => {
  const datos = ejemplo();
  datos.mcpServers = {
    alpaca: {
      type: "stdio",
      env: {
        ALPACA_PAPER_TRADE: "${ALPACA_PAPER_TRADE:-true}",
        ALPACA_TOOLSETS: "${ALPACA_TOOLSETS:-account,assets,stock-data,news}",
        ALPACA_API_KEY: "${ALPACA_API_KEY}",
        ALPACA_SECRET_KEY: "${ALPACA_SECRET_KEY}",
      },
      command: "uvx",
      args: ["alpaca-mcp-server==2.4.1"],
    },
  };
  const d = instalar(datos);
  const mcp = JSON.parse(leer(d, ".mcp.json"));
  assert.equal(mcp.mcpServers.alpaca.type, "stdio");
  const env = leer(d, "env.example");
  for (const v of ["ALPACA_API_KEY", "ALPACA_SECRET_KEY", "ALPACA_PAPER_TRADE", "ALPACA_TOOLSETS"]) {
    assert.equal(env.split("\n").filter((l) => l.startsWith(`${v}=`)).length, 1, v);
  }
  assert.match(env, /^ALPACA_PAPER_TRADE=true$/m);
});

test("cada host https que tocan los scripts o los feeds por defecto de la plantilla está declarado en plugin.json", () => {
  const declarados = new Set(JSON.parse(fs.readFileSync(path.join(RAIZ, ".claude-plugin", "plugin.json"), "utf8")).network.hosts);
  const usados = new Set();
  const leerHosts = (texto) => { for (const m of texto.matchAll(/https:\/\/([a-z0-9.-]+)/g)) usados.add(m[1]); };
  for (const skill of fs.readdirSync(path.join(RAIZ, "skills"))) {
    const dir = path.join(RAIZ, "skills", skill, "scripts");
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) if (f.endsWith(".mjs") && f !== "apoyo.mjs") leerHosts(fs.readFileSync(path.join(dir, f), "utf8"));
  }
  leerHosts(fs.readFileSync(path.join(RAIZ, "skills", "riesgo", "scripts", "apoyo.mjs"), "utf8"));
  leerHosts(fs.readFileSync(path.join(PLANTILLA, "memoria", "fuentes.json"), "utf8"));
  for (const h of usados) assert.ok(declarados.has(h), `${h} falta en network.hosts`);
});
