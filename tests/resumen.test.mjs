// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// resumen.mjs (skill evolucionar): estadísticas, umbrales de confianza, patrones, desviaciones, CSV y salidas.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(RAIZ, "skills", "evolucionar", "scripts", "resumen.mjs");
const m = await import(SCRIPT);

// Operaciones sintéticas: símbolos ficticios ZZA*, horas en UTC de diciembre (NY = UTC−5).
function op(i, { setup = "rango-inicial", r = 1, hora = "15:00", dia = 1, stop = 40, stopFinal = stop, cant = 10, cantFinal = cant } = {}) {
  const fecha = `2026-12-${String(dia).padStart(2, "0")}`;
  const huella = `h${i}`;
  return [
    { ts: `${fecha}T${hora}:00Z`, que: "enviada", simbolo: "ZZAA", cantidad: cant, stop, setup, veredicto_sim: r > 0 ? "a-favor" : "en-contra", huella, modo: "papel" },
    { ts: `${fecha}T${hora.slice(0, 2)}:50:00Z`, que: "cerrada", simbolo: "ZZAA", cantidad: cantFinal, stop: stopFinal, setup, r, huella, modo: "papel" },
  ];
}

test("estadísticas, peor racha y confianza por bandas", () => {
  const e = m.estadisticas([{ r: 1 }, { r: -1 }, { r: -1 }, { r: 2 }]);
  assert.deepEqual(e, { operaciones: 4, aciertos_pct: 50, r_promedio: 0.25, r_total: 1, peor_racha: 2 });
  assert.equal(m.confianza(9), "sin patrón");
  assert.equal(m.confianza(10), "baja");
  assert.equal(m.confianza(25), "media");
  assert.equal(m.confianza(60), "alta");
  assert.equal(m.tramo("10:05"), "antes de 10:30");
  assert.equal(m.tramo("11:00"), "10:30-11:30");
  assert.equal(m.enNY("2026-12-01T15:00:00Z").hora, "10:00");
});

test("con menos de 10 operaciones no hay patrones", () => {
  const lineas = [];
  for (let i = 0; i < 9; i++) lineas.push(...op(i, { setup: i < 5 ? "rango-inicial" : "vwap", r: i < 5 ? 2 : -1, dia: 1 + i }));
  const res = m.resumir(m.desdeJsonl(lineas));
  assert.equal(res.hay_patrones, false);
  assert.equal(res.patrones.length, 0);
});

test("un setup que se separa 0.25R o más con 5+ por lado es patrón; uno parejo no", () => {
  const lineas = [];
  for (let i = 0; i < 12; i++) lineas.push(...op(i, { setup: i < 6 ? "rango-inicial" : "vwap", r: i < 6 ? 1.5 : -0.5, dia: 1 + i }));
  const res = m.resumir(m.desdeJsonl(lineas));
  assert.equal(res.confianza, "baja");
  const p = res.patrones.find((x) => x.eje === "setup" && x.valor === "rango-inicial");
  assert.ok(p, JSON.stringify(res.patrones));
  assert.equal(p.sentido, "funciona");
  assert.equal(p.diferencia_r, 2);
  const parejas = [];
  for (let i = 0; i < 12; i++) parejas.push(...op(i, { setup: i < 6 ? "rango-inicial" : "vwap", r: i % 2 ? 1 : -0.8, dia: 1 + i }));
  assert.equal(m.resumir(m.desdeJsonl(parejas)).patrones.filter((x) => x.eje === "setup").length, 0);
});

test("desviaciones: fuera de ventana, stop en contra, tamaño distinto y entrada durante la pausa", () => {
  const lim = { horario: { entradas_desde: "09:40", entradas_hasta: "11:30" }, riesgo: { pausa_tras_racha: { perdidas_seguidas: 2, minutos: 30 } } };
  const lineas = [
    ...op(1, { hora: "17:00", dia: 2 }), // 12:00 NY: fuera de ventana
    ...op(2, { stopFinal: 39, dia: 3 }), // stop movido en contra
    ...op(3, { cant: 10, cantFinal: 20, dia: 4 }), // tamaño distinto
    // Día 5: dos pérdidas (entradas 09:45 y 10:00 NY) cerradas a las 14:50 y 15:50 UTC; la siguiente entra a las 16:00 UTC, dentro de la pausa.
    ...op(4, { r: -1, hora: "14:45", dia: 5 }),
    ...op(5, { r: -1, hora: "15:00", dia: 5 }),
    { ts: "2026-12-05T16:00:00Z", que: "enviada", simbolo: "ZZAB", cantidad: 5, stop: 10, setup: "vwap", huella: "h6" },
    { ts: "2026-12-05T16:30:00Z", que: "cerrada", simbolo: "ZZAB", cantidad: 5, stop: 10, setup: "vwap", r: 0.5, huella: "h6" },
  ];
  const d = m.resumir(m.desdeJsonl(lineas), lim).desviaciones;
  assert.equal(d.fuera_de_ventana, 1);
  assert.equal(d.stop_movido_en_contra, 1);
  assert.equal(d.tamano_distinto, 1);
  assert.equal(d.durante_la_pausa, 1);
});

test("CSV exportado: calcula R y exige columnas", () => {
  const ops = m.desdeCsv("fecha,simbolo,cantidad,entrada,salida,stop,setup\n2026-12-01,ZZAC,10,20,21,19.5,nivel\n");
  assert.equal(ops[0].r, 2);
  assert.throws(() => m.desdeCsv("fecha,simbolo\n2026-12-01,ZZAC\n"), /columna/);
});

test("CSV con filas inválidas: las cuenta y dice por qué, en texto y en JSON", () => {
  const csv = [
    "fecha,simbolo,cantidad,entrada,salida,stop,setup",
    "2026-12-01,ZZAC,10,20,21,19.5,nivel",
    "2026-12-02,ZZAC,10,20,x,19.5,nivel",
    "2026-12-03,ZZAC,10,20,20.5,19.5,nivel",
    "2026-12-04,ZZAC,10,20,19.8,20.2,nivel",
    "2026-12-05,ZZAC,10,20,20.4,,nivel",
    "2026-12-08,ZZAC,10,20,20.6,19.5,nivel",
  ].join("\n");
  const ops = m.desdeCsv(csv);
  assert.equal(ops.length, 3);
  assert.deepEqual(ops.ignoradas.map((x) => x.fila), [3, 5, 6]);
  assert.match(ops.ignoradas[0].motivo, /salida «x» no es un número/);
  assert.match(ops.ignoradas[1].motivo, /no está debajo de la entrada/);
  assert.match(ops.ignoradas[2].motivo, /stop «» no es un número/);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "resumen-"));
  fs.writeFileSync(path.join(d, "ops.csv"), csv);
  const txt = spawnSync(process.execPath, [SCRIPT, "--proyecto", d, "--csv", path.join(d, "ops.csv")], { encoding: "utf8" });
  assert.match(txt.stdout, /Ignoré 3 fila\(s\) del CSV/);
  assert.match(txt.stdout, /fila 3: salida «x»/);
  const js = JSON.parse(spawnSync(process.execPath, [SCRIPT, "--proyecto", d, "--csv", path.join(d, "ops.csv"), "--json"], { encoding: "utf8" }).stdout);
  assert.equal(js.general.operaciones, 3);
  assert.equal(js.filas_ignoradas.length, 3);
});

test("línea de comandos: sin operaciones sale 1; con operaciones 0; opción rara 2", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "resumen-"));
  const correr = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
  assert.equal(correr(["--proyecto", d]).status, 1);
  fs.mkdirSync(path.join(d, "trabajo", "estado"), { recursive: true });
  const lineas = [];
  for (let i = 0; i < 3; i++) lineas.push(...op(i, { dia: 1 + i }));
  fs.writeFileSync(path.join(d, "trabajo", "estado", "operaciones.jsonl"), lineas.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const r = correr(["--proyecto", d, "--json"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).general.operaciones, 3);
  assert.match(correr(["--proyecto", d]).stdout, /no es asesoría financiera/);
  assert.equal(correr(["--rara"]).status, 2);
  assert.equal(correr(["--help"]).status, 0);
});
