// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// exportar.mjs: plan sin --si, copia las skills de dominio (menos empezar y exportar), respalda lo que pisa, avisa de
// ${CLAUDE_PLUGIN_ROOT} y se niega en el plugin y en $HOME.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { skillsDisponibles } from "../skills/exportar/scripts/exportar.mjs";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(RAIZ, "skills", "exportar", "scripts", "exportar.mjs");
const temporal = (p = "exp-") => fs.mkdtempSync(path.join(os.tmpdir(), p));
const escribir = (base, rel, texto) => {
  const r = path.join(base, rel);
  fs.mkdirSync(path.dirname(r), { recursive: true });
  fs.writeFileSync(r, texto);
};
const correr = (args, env = {}) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
  return { codigo: r.status, stdout: r.stdout, stderr: r.stderr };
};

function pluginFalso() {
  const p = temporal("plugin-");
  escribir(p, "skills/empezar/SKILL.md", "---\nname: empezar\n---\n");
  escribir(p, "skills/exportar/SKILL.md", "---\nname: exportar\n---\n");
  escribir(p, "skills/redactar/SKILL.md", "---\nname: redactar\n---\nUsa node \"${CLAUDE_SKILL_DIR}/scripts/x.mjs\"\n");
  escribir(p, "skills/redactar/scripts/x.mjs", "console.log(1)\n");
  escribir(p, "skills/medir/SKILL.md", "---\nname: medir\n---\nLee ${CLAUDE_PLUGIN_ROOT}/datos.json\n");
  escribir(p, "skills/suelta/notas.md", "sin SKILL.md, no es skill\n");
  return p;
}

test("--help sale con 0; argumentos raros con 2; skill que no existe con 2", () => {
  assert.equal(correr(["--help"]).codigo, 0);
  assert.equal(correr(["--nada"]).codigo, 2);
  assert.equal(correr([]).codigo, 2);
  const r = correr(["--plugin", pluginFalso(), "--destino", temporal(), "--skills", "inventada"]);
  assert.equal(r.codigo, 2);
  assert.match(r.stderr, /Disponibles: medir, redactar/);
});

test("lista solo skills de dominio con SKILL.md (sin empezar ni exportar)", () => {
  assert.deepEqual(skillsDisponibles(pluginFalso()), ["medir", "redactar"]);
  assert.ok(!skillsDisponibles(RAIZ).includes("empezar"));
});

test("sin --si no escribe; con --si copia, avisa de CLAUDE_PLUGIN_ROOT y de la guardia", () => {
  const plugin = pluginFalso();
  const d = temporal();
  const plan = correr(["--plugin", plugin, "--destino", d]);
  assert.equal(plan.codigo, 0, plan.stderr);
  assert.match(plan.stdout, /no escribí nada/);
  assert.match(plan.stdout, /medir: usa archivos del plugin/);
  assert.match(plan.stdout, /guardia del plugin no viaja/);
  assert.deepEqual(fs.readdirSync(d), []);
  const r = correr(["--plugin", plugin, "--destino", d, "--si", "--json"]);
  assert.equal(r.codigo, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.deepEqual(j.skills, ["medir", "redactar"]);
  assert.equal(j.crear, 3);
  assert.ok(fs.existsSync(path.join(d, ".claude/skills/redactar/scripts/x.mjs")));
  assert.ok(!fs.existsSync(path.join(d, ".claude/skills/empezar")));
});

test("--skills elige; lo distinto se pisa con copia en .respaldo/ y no borra lo extra", () => {
  const plugin = pluginFalso();
  const d = temporal();
  escribir(d, ".claude/skills/redactar/SKILL.md", "mi versión\n");
  escribir(d, ".claude/skills/redactar/mio.md", "extra mío\n");
  const r = correr(["--plugin", plugin, "--destino", d, "--skills", "redactar", "--si", "--json"]);
  assert.equal(r.codigo, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.deepEqual(j.skills, ["redactar"]);
  assert.equal(j.pisar, 1);
  assert.ok(!fs.existsSync(path.join(d, ".claude/skills/medir")));
  assert.equal(fs.readFileSync(path.join(d, ".claude/skills/redactar/mio.md"), "utf8"), "extra mío\n");
  const [sello] = fs.readdirSync(path.join(d, ".respaldo"));
  assert.equal(fs.readFileSync(path.join(d, ".respaldo", sello, ".claude/skills/redactar/SKILL.md"), "utf8"), "mi versión\n");
  const otra = JSON.parse(correr(["--plugin", plugin, "--destino", d, "--skills", "redactar", "--si", "--json"]).stdout);
  assert.equal(otra.pisar, 0);
  assert.equal(otra.igual, 2);
});

test("se niega en el plugin y en $HOME", () => {
  const plugin = pluginFalso();
  const r = correr(["--plugin", plugin, "--destino", path.join(plugin, "skills"), "--si"]);
  assert.equal(r.codigo, 1);
  assert.match(r.stderr, /plugin/);
  const casa = temporal("casa-");
  const h = correr(["--plugin", plugin, "--destino", casa, "--si"], { HOME: casa });
  assert.equal(h.codigo, 1);
  assert.match(h.stderr, /carpeta personal/);
  assert.deepEqual(fs.readdirSync(casa), []);
});
