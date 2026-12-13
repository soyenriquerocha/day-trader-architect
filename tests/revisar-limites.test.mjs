// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// revisar-limites.mjs: cada invariante roto de memoria/limites.json sale con 1; el caso sano sale con 0.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(RAIZ, "skills", "empezar", "scripts", "revisar-limites.mjs");
const { revisar, TECHOS } = await import(SCRIPT);

const sano = () => ({
  v: 1,
  paper: true,
  require_stop: true,
  cuenta: { moneda: "USD", capital: 10000, colchon_efectivo_pct: 5, destino: "cuaderno" },
  permisos: { cortos: false, margen: false, opciones: false, cripto: false, fraccionarias: false },
  riesgo: { por_operacion_pct: 0.5, por_dia_pct: 1, posicion_max_pct: 25, r_minimo: 1.3, operaciones_por_dia: 2, pausa_tras_racha: { perdidas_seguidas: 2, minutos: 30 } },
  horario: { zona_persona: "America/Bogota", entradas_desde: "09:40", entradas_hasta: "11:30", minutos_antes_del_cierre: 15, tiempo_max_min: 120 },
  real: { operaciones_papel_minimas: 40, confirmado_por_la_persona_el: null },
  pdt: { cuenta_de_margen_eeuu: false, verificado_el: null },
  bloqueados: [],
});
const CLAUDE_OK = "- Riesgo por operación: 0.5 % = 50.00 USD.\n- Pérdida máxima del día: 1 % = 100.00 USD.\n";

const correr = (args) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
  return { codigo: r.status, stdout: r.stdout, stderr: r.stderr };
};
const proyecto = (lim, claude = CLAUDE_OK) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "limites-"));
  fs.mkdirSync(path.join(d, "memoria"));
  fs.writeFileSync(path.join(d, "memoria", "limites.json"), typeof lim === "string" ? lim : JSON.stringify(lim));
  if (claude !== null) fs.writeFileSync(path.join(d, "CLAUDE.md"), claude);
  return d;
};

test("límites sanos pasan y calculan el dinero", () => {
  const r = revisar(sano(), CLAUDE_OK);
  assert.equal(r.pasa, true, JSON.stringify(r.revisiones.filter((x) => !x.pasa)));
  assert.deepEqual(r.derivados, { riesgo_usd: 50, perdida_dia_usd: 100, posicion_max_usd: 2500 });
  const c = correr(["--proyecto", proyecto(sano())]);
  assert.equal(c.codigo, 0, c.stdout + c.stderr);
  assert.match(c.stdout, /Arriesgas 50\.00 USD/);
});

const rotos = {
  "sin papel": (o) => (o.paper = false),
  "sin stop": (o) => (o.require_stop = false),
  "cortos encendidos": (o) => (o.permisos.cortos = true),
  "margen encendido": (o) => (o.permisos.margen = true),
  "opciones encendidas": (o) => (o.permisos.opciones = true),
  "cripto encendida": (o) => (o.permisos.cripto = true),
  "capital como texto": (o) => (o.cuenta.capital = "10,000"),
  "destino raro": (o) => (o.cuenta.destino = "otro"),
  "riesgo sobre el techo": (o) => (o.riesgo.por_operacion_pct = TECHOS.por_operacion_pct + 0.5),
  "pérdida del día sobre el techo": (o) => (o.riesgo.por_dia_pct = TECHOS.por_dia_pct + 1),
  "posición sobre el techo": (o) => (o.riesgo.posicion_max_pct = TECHOS.posicion_max_pct + 10),
  "operaciones sobre el techo": (o) => (o.riesgo.operaciones_por_dia = TECHOS.operaciones_por_dia + 1),
  "día menor que operación": (o) => ((o.riesgo.por_operacion_pct = 1), (o.riesgo.por_dia_pct = 0.5)),
  "R mínimo bajo": (o) => (o.riesgo.r_minimo = 0.8),
  "ventana fuera de horario": (o) => (o.horario.entradas_desde = "08:00"),
  "ventana al revés": (o) => ((o.horario.entradas_desde = "11:30"), (o.horario.entradas_hasta = "09:40")),
  "zona inválida": (o) => (o.horario.zona_persona = "Marte/Olympus"),
  "real confirmado en papel": (o) => (o.real.confirmado_por_la_persona_el = "2026-12-12"),
};
for (const [nombre, romper] of Object.entries(rotos)) {
  test(`no pasa: ${nombre}`, () => {
    const o = sano();
    romper(o);
    assert.equal(revisar(o, CLAUDE_OK).pasa, false);
    assert.equal(correr(["--proyecto", proyecto(o)]).codigo, 1);
  });
}

test("acepto_techos escrito por la persona deja pasar un techo", () => {
  const o = sano();
  o.riesgo.operaciones_por_dia = 8;
  o.acepto_techos = true;
  assert.equal(revisar(o, CLAUDE_OK).pasa, true);
});

test("dinero de CLAUDE.md que no cuadra, o que falta, no pasa", () => {
  assert.equal(revisar(sano(), "- Riesgo por operación: 0.5 % = 55.00 USD.\n- Pérdida máxima del día: 1 % = 100.00 USD.\n").pasa, false);
  assert.equal(revisar(sano(), "# sin límites\n").pasa, false);
});

test("JSON roto sale con 1; sin limites.json o con opción rara, con 2", () => {
  assert.equal(correr(["--proyecto", proyecto('{ "paper": true, "capital": «CAPITAL» }')]).codigo, 1);
  assert.equal(correr(["--proyecto", fs.mkdtempSync(path.join(os.tmpdir(), "vacio-"))]).codigo, 2);
  assert.equal(correr(["--rara"]).codigo, 2);
  assert.equal(correr(["--help"]).codigo, 0);
});
