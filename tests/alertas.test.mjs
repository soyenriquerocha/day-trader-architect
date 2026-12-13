// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// alertas.mjs: cada tipo, suena una sola vez y se rearma, «antes del cierre» en día normal y corto, desde-plan,
// vigilar con reloj y precios inyectados, agregar/listar/quitar y errores de uso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluar, pasada, estadoVacio, nuevaRegla, horaObjetivo, leerPrecios, REARME_PCT } from '../skills/alertas/scripts/alertas.mjs';
import { ahoraNY, cargarCalendario, estadoMercado } from '../skills/alertas/scripts/apoyo.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(RAIZ, 'skills', 'alertas', 'scripts');
const SCRIPT = path.join(DIR, 'alertas.mjs');
const cal = cargarCalendario(DIR);
const momento = (s) => { const a = ahoraNY({ ahora: s }); const m = estadoMercado(a, cal); return { a, m: { ...m, cierra: m.cierra || cal.cierre } }; };
const correr = (p, args, env = {}) => {
  const e = { ...process.env, ...env };
  delete e.ALPACA_API_KEY; delete e.ALPACA_SECRET_KEY;
  const r = spawnSync(process.execPath, [SCRIPT, ...args, '--proyecto', p], { encoding: 'utf8', env: e });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* líneas */ }
  return { codigo: r.status, json, stdout: r.stdout, stderr: r.stderr };
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ale-'));

test('cruza-arriba y cruza-abajo suenan al tocar el nivel', () => {
  const { a, m } = momento('2026-12-14 10:30');
  assert.equal(evaluar({ tipo: 'cruza-arriba', simbolo: 'ZZAA', nivel: 42.5, armada: true }, { precio: 42.5 }, a, m).suena, true);
  assert.equal(evaluar({ tipo: 'cruza-arriba', simbolo: 'ZZAA', nivel: 42.5, armada: true }, { precio: 42.49 }, a, m).suena, false);
  assert.equal(evaluar({ tipo: 'cruza-abajo', simbolo: 'ZZAA', nivel: 40.8, armada: true }, { precio: 40.79 }, a, m).suena, true);
  assert.equal(evaluar({ tipo: 'cruza-abajo', simbolo: 'ZZAA', nivel: 40.8, armada: true }, undefined, a, m).sin_precio, true);
});

test('se-mueve por porcentaje y por ATR, desde la referencia o el cierre previo', () => {
  const { a, m } = momento('2026-12-14 10:30');
  assert.equal(evaluar({ tipo: 'se-mueve', pct: 2, armada: true }, { precio: 20.4, cierre_previo: 20 }, a, m).suena, true);
  assert.equal(evaluar({ tipo: 'se-mueve', pct: 2, armada: true }, { precio: 20.39, cierre_previo: 20 }, a, m).suena, false);
  assert.equal(evaluar({ tipo: 'se-mueve', pct: 2, armada: true }, { precio: 19.6, cierre_previo: 20 }, a, m).suena, true);
  assert.equal(evaluar({ tipo: 'se-mueve', atr: 1.5, atr_valor: 0.4, referencia: 41, armada: true }, { precio: 41.6 }, a, m).suena, true);
  assert.equal(evaluar({ tipo: 'se-mueve', atr: 1.5, atr_valor: 0.4, referencia: 41, armada: true }, { precio: 41.59 }, a, m).suena, false);
  // Sin referencia ni cierre previo: toma el primer precio como referencia y no suena.
  const e = evaluar({ tipo: 'se-mueve', pct: 1, armada: true }, { precio: 30 }, a, m);
  assert.equal(e.suena, false);
  assert.equal(e.referencia, 30);
});

test('hora fija y antes del cierre: día normal (15:40) y día corto (12:40); campana', () => {
  const normal = momento('2026-12-14 15:40');
  assert.equal(horaObjetivo({ tipo: 'hora', antes_del_cierre: 20 }, normal.m), '15:40');
  assert.equal(evaluar({ tipo: 'hora', antes_del_cierre: 20, armada: true }, undefined, normal.a, normal.m).suena, true);
  assert.equal(evaluar({ tipo: 'hora', antes_del_cierre: 20, armada: true }, undefined, momento('2026-12-14 15:39').a, normal.m).suena, false);
  const corto = momento('2026-11-27 12:40');
  assert.equal(corto.m.corto, true);
  assert.equal(horaObjetivo({ tipo: 'hora', antes_del_cierre: 20 }, corto.m), '12:40');
  assert.equal(evaluar({ tipo: 'hora', antes_del_cierre: 20, armada: true }, undefined, corto.a, corto.m).suena, true);
  assert.equal(evaluar({ tipo: 'hora', a: '11:00', armada: true }, undefined, momento('2026-12-14 11:00').a, normal.m).suena, true);
  // Después del cierre ya no suena una de hora; un feriado no es día hábil.
  assert.equal(evaluar({ tipo: 'hora', a: '11:00', armada: true }, undefined, momento('2026-12-14 16:05').a, momento('2026-12-14 16:05').m).suena, false);
  const feriado = momento('2026-12-25 11:00');
  assert.equal(evaluar({ tipo: 'hora', a: '10:00', armada: true }, undefined, feriado.a, feriado.m).suena, false);
  const ap = momento('2026-12-14 09:30');
  assert.equal(evaluar({ tipo: 'campana', campana: 'apertura', armada: true }, undefined, ap.a, ap.m).suena, true);
  assert.equal(evaluar({ tipo: 'campana', campana: 'cierre', armada: true }, undefined, ap.a, ap.m).suena, false);
  const ci = momento('2026-11-27 13:00');
  assert.equal(evaluar({ tipo: 'campana', campana: 'cierre', armada: true }, undefined, ci.a, ci.m).suena, true);
});

test('suena una sola vez; con rearmar vuelve a armarse al alejarse 0.3 %', () => {
  const { a, m } = momento('2026-12-14 10:30');
  const est = estadoVacio();
  nuevaRegla(est, { tipo: 'cruza-arriba', simbolo: 'ZZAA', nivel: 42 }, 'x');
  nuevaRegla(est, { tipo: 'cruza-arriba', simbolo: 'ZZAA', nivel: 42, rearmar: true }, 'x');
  assert.equal(pasada(est, { ZZAA: { precio: 42.01 } }, a, m).avisos.length, 2);
  assert.equal(pasada(est, { ZZAA: { precio: 42.05 } }, a, m).avisos.length, 0);
  const cerca = 42 * (1 - REARME_PCT / 100) + 0.01;
  pasada(est, { ZZAA: { precio: cerca } }, a, m);
  assert.equal(est.reglas[1].armada, false);
  pasada(est, { ZZAA: { precio: 41.87 } }, a, m);
  assert.equal(est.reglas[1].armada, true);
  assert.equal(est.reglas[0].armada, false);
  const otra = pasada(est, { ZZAA: { precio: 42 } }, a, m);
  assert.deepEqual(otra.avisos.map((x) => x.id), ['a2']);
});

test('agregar, listar, quitar y errores de uso', () => {
  const p = tmp();
  assert.equal(correr(p, ['--help']).codigo, 0);
  assert.equal(correr(p, ['agregar', '--tipo', 'cruza-abajo', '--simbolo', 'ZZAA']).codigo, 2);
  assert.equal(correr(p, ['agregar', '--tipo', 'raro']).codigo, 2);
  assert.equal(correr(p, ['agregar', '--tipo', 'hora', '--a', '25:00']).codigo, 2);
  assert.equal(correr(p, ['agregar', '--tipo', 'se-mueve', '--simbolo', 'ZZAA', '--atr', '1.5']).codigo, 2);
  assert.equal(correr(p, ['agregar', '--tipo', 'cruza-abajo', '--simbolo', 'ZZAA', '--nivel', '40.80', '--json']).json.regla.id, 'a1');
  assert.equal(correr(p, ['agregar', '--tipo', 'hora', '--antes-del-cierre', '20', '--json']).json.regla.antes_del_cierre, 20);
  assert.equal(correr(p, ['agregar', '--tipo', 'campana', '--campana', 'cierre', '--json']).codigo, 0);
  assert.equal(correr(p, ['listar', '--json']).json.reglas.length, 3);
  assert.equal(correr(p, ['quitar', '--id', 'a2', '--json']).codigo, 0);
  assert.equal(correr(p, ['quitar', '--id', 'a9', '--json']).codigo, 1);
  assert.equal(correr(p, ['listar', '--json']).json.reglas.length, 2);
  assert.throws(() => leerPrecios('ZZAA:41'));
  assert.deepEqual(leerPrecios('zzaa=41.2, ZZAB=18'), { ZZAA: { precio: 41.2 }, ZZAB: { precio: 18 } });
});

test('revisar: sin precios ni llave sale 2; con --precios suena, guarda precios.json y no repite', () => {
  const p = tmp();
  correr(p, ['agregar', '--tipo', 'cruza-abajo', '--simbolo', 'ZZAA', '--nivel', '40.80']);
  assert.equal(correr(p, ['revisar', '--ahora', '2026-12-14 10:42']).codigo, 2);
  const r = correr(p, ['revisar', '--precios', 'ZZAA=40.79', '--ahora', '2026-12-14 10:42', '--json']);
  assert.equal(r.codigo, 0);
  assert.equal(r.json.avisos.length, 1);
  assert.equal(r.json.avisos[0].hora_ny, '10:42');
  const precios = JSON.parse(fs.readFileSync(path.join(p, 'trabajo', '2026-12-14-sesion', 'precios.json'), 'utf8'));
  assert.equal(precios.precios.ZZAA.precio, 40.79);
  assert.equal(precios.fuente, 'pegado');
  assert.equal(correr(p, ['revisar', '--precios', 'ZZAA=40.70', '--ahora', '2026-12-14 10:43', '--json']).json.avisos.length, 0);
});

test('desde-plan crea 4 reglas (stop, objetivo, +1R, hora de salida) y no las duplica', () => {
  const p = tmp();
  const r = correr(p, ['desde-plan', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-14 10:05', '--json']);
  assert.equal(r.codigo, 0, r.stderr);
  const c = r.json.creadas;
  assert.equal(c.length, 4);
  assert.deepEqual(c.map((x) => x.etiqueta), ['stop', 'objetivo', 'a medio camino (+1R)', 'hora de salida']);
  assert.equal(c[0].nivel, 40.94);
  assert.equal(c[2].nivel, 41.76);
  assert.equal(c[3].a, '15:45');
  assert.equal(correr(p, ['desde-plan', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-14 10:06', '--json']).json.creadas.length, 0);
  assert.equal(correr(tmp(), ['desde-plan', '--simbolo', 'ZZAB', '--ahora', '2026-12-14 10:06', '--json']).codigo, 1);
});

test('vigilar con secuencia inyectada: una línea JSON por aviso y termina cuando suenan todas', () => {
  const p = tmp();
  correr(p, ['desde-plan', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-14 10:05']);
  const sec = path.join(p, 'sec.json');
  fs.writeFileSync(sec, JSON.stringify([
    { ahora: '2026-12-14 10:10', precios: { ZZAA: 41.4 } },
    { ahora: '2026-12-14 10:40', precios: { ZZAA: 41.8 } },
    { ahora: '2026-12-14 11:20', precios: { ZZAA: 42.02 } },
    { ahora: '2026-12-14 13:00', precios: { ZZAA: 40.9 } },
    { ahora: '2026-12-14 15:45', precios: { ZZAA: 41.0 } },
    { ahora: '2026-12-14 15:50', precios: { ZZAA: 41.0 } },
  ]));
  const r = correr(p, ['vigilar', '--secuencia', sec]);
  assert.equal(r.codigo, 0, r.stderr);
  const lineas = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
  const avisos = lineas.filter((l) => !l.fin);
  assert.deepEqual(avisos.map((x) => x.etiqueta), ['a medio camino (+1R)', 'objetivo', 'stop', 'hora de salida']);
  assert.equal(lineas.at(-1).fin, true);
  assert.equal(lineas.at(-1).motivo, 'sonaron-todas');
  assert.equal(correr(p, ['vigilar', '--cada', '5']).codigo, 2);
});
