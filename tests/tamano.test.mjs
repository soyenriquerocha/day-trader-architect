// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// tamano.mjs: cada límite decide en su caso, cada factor, 0 acciones → 1, redondeos, plan de otro día → 1, techos,
// sin límites → 2. Además: las copias de apoyo.mjs y del calendario del grupo B son idénticas a las de escaner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { calcularBase, aplicarFactores, malaRacha } from '../skills/tamano/scripts/tamano.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(RAIZ, 'skills', 'tamano', 'scripts', 'tamano.mjs');
const FIX = path.join(RAIZ, 'skills', 'tamano', 'scripts', 'fixtures');
const SES = '2026-12-14';
const AHORA = `${SES} 10:30`;

const correr = (args) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* texto */ }
  return { codigo: r.status, stdout: r.stdout, stderr: r.stderr, json };
};
const escribir = (base, rel, obj) => {
  const r = path.join(base, rel);
  fs.mkdirSync(path.dirname(r), { recursive: true });
  fs.writeFileSync(r, typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2));
};
const limitesBase = () => JSON.parse(fs.readFileSync(path.join(FIX, 'memoria', 'limites.json'), 'utf8'));
const planBase = () => ({ ...JSON.parse(fs.readFileSync(path.join(FIX, 'plan-ZZAA.json'), 'utf8')), hecho_el: '2026-12-14T15:20:00.000Z' });

function proyecto({ limites = limitesBase(), plan = planBase(), sim = null, cartera = null, operaciones = null } = {}) {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'tam-'));
  if (limites) escribir(p, 'memoria/limites.json', limites);
  if (plan) escribir(p, `trabajo/${SES}-sesion/plan-ZZAA.json`, plan);
  if (sim) escribir(p, `trabajo/${SES}-sesion/simulacion-ZZAA.json`, { v: 1, veredicto: sim });
  if (cartera) escribir(p, 'trabajo/estado/cartera.json', cartera);
  if (operaciones) escribir(p, 'trabajo/estado/operaciones.jsonl', operaciones.map((o) => JSON.stringify(o)).join('\n') + '\n');
  return p;
}
const args = (p, extra = []) => ['--simbolo', 'ZZAA', '--proyecto', p, '--ahora', AHORA, '--json', ...extra];

test('--help 0; opción rara 2; sin símbolo 2; sin limites.json 2 y ofrece empezar', () => {
  assert.equal(correr(['--help']).codigo, 0);
  assert.equal(correr(['--nada']).codigo, 2);
  assert.equal(correr(['--json']).codigo, 2);
  const r = correr(args(proyecto({ limites: null })));
  assert.equal(r.codigo, 2);
  assert.match(r.stderr, /empezar/);
});

test('manda la posición máxima (ejemplo de la referencia): 48 acciones, límite 41.40', () => {
  const p = proyecto();
  const r = correr(args(p));
  assert.equal(r.codigo, 0, r.stderr);
  const o = r.json.orden;
  assert.equal(o.cantidad, 48);
  assert.equal(o.precio_limite, 41.4);
  assert.equal(o.porque.limite_que_manda, 'posicion-maxima');
  assert.equal(o.lado, 'compra');
  assert.equal(o.vigencia, 'dia');
  assert.equal(o.modo, 'papel');
  assert.equal(o.destino, 'cuaderno');
  assert.equal(o.porque.plan.entrada, 41.35);
  const escrita = JSON.parse(fs.readFileSync(path.join(p, 'trabajo', `${SES}-sesion`, 'orden-ZZAA.json'), 'utf8'));
  assert.equal(escrita.cantidad, 48);
  assert.match(r.json.aviso, /no es asesoría financiera/);
});

test('manda el riesgo por operación cuando el stop está lejos', () => {
  const r = correr(args(proyecto({ plan: { ...planBase(), stop: 40.0 } })));
  assert.equal(r.codigo, 0);
  assert.equal(r.json.orden.porque.limite_que_manda, 'riesgo-por-operacion');
  assert.equal(r.json.orden.cantidad, Math.floor(40 / (41.4 - 40.0)));
});

test('manda el efectivo libre cuando la cartera tiene poco efectivo', () => {
  const r = correr(args(proyecto({ cartera: { v: 1, modo: 'papel', moneda: 'USD', efectivo: 1200, posiciones: [] } })));
  assert.equal(r.codigo, 0);
  assert.equal(r.json.orden.porque.limite_que_manda, 'efectivo-libre');
  assert.equal(r.json.orden.cantidad, Math.floor((1200 - 400) / 41.4));
});

test('factores: sin ventaja clara → mitad; en contra → nada y salida 1; sin simulación lo dice', () => {
  const m = correr(args(proyecto({ sim: 'sin-ventaja' })));
  assert.equal(m.json.orden.cantidad, 24);
  assert.equal(m.json.orden.porque.factores[0].efecto, 'mitad');
  const c = correr(args(proyecto({ sim: 'en-contra' })));
  assert.equal(c.codigo, 1);
  assert.equal(c.json.motivo, 'cero-acciones');
  const s = correr(args(proyecto()));
  assert.ok(s.json.avisos.some((a) => /Sin simulación/.test(a)));
});

test('mala racha: 3 pérdidas de las últimas 5, o la sesión anterior en pérdida máxima → mitad', () => {
  const op = (r, i) => ({ ts: `2026-12-1${i}T16:00:00Z`, sesion: `2026-12-1${i}`, que: 'cerrada', simbolo: 'ZZAB', cantidad: 10, entrada: 20, salida: r > 0 ? 21 : 19.5 });
  const tres = [op(1, 0), op(-1, 0), op(-1, 1), op(1, 1), op(-1, 1)];
  assert.equal(malaRacha(tres, SES, 120).length, 1);
  assert.equal(malaRacha(tres.slice(0, 4), SES, 120).length, 0);
  const diaMalo = [{ ts: '2026-12-11T17:00:00Z', sesion: '2026-12-11', que: 'cerrada', cantidad: 100, entrada: 20, salida: 18.7 }];
  assert.match(malaRacha(diaMalo, SES, 120)[0], /pérdida máxima/);
  const r = correr(args(proyecto({ operaciones: tres })));
  assert.equal(r.json.orden.cantidad, 24);
  assert.match(r.json.orden.porque.factores[0].por, /mala racha/);
});

test('dos factores no se multiplican: gana el más estricto', () => {
  const f = aplicarFactores(48, { veredicto: 'sin-ventaja', racha: ['x'] }, {});
  assert.equal(f.acciones, 24);
  assert.equal(f.factores.length, 2);
  assert.equal(aplicarFactores(48, { veredicto: 'en-contra', racha: ['x'] }, {}).acciones, 0);
  assert.equal(aplicarFactores(48, { veredicto: 'sin-ventaja', racha: [] }, { si_sin_ventaja: 'igual' }).acciones, 48);
});

test('redondeos: límite hacia arriba al centavo, acciones hacia abajo al entero', () => {
  const b = calcularBase({ entrada: 10.001, stop: 9.5, riesgo_usd: 50, posicion_max_usd: 1e6, efectivo_libre: 1e6, tolerancia_pct: 0 });
  assert.equal(b.precio_limite, 10.01);
  assert.equal(b.acciones, Math.floor(50 / 0.51));
  const exacto = calcularBase({ entrada: 41.35, stop: 40.94, riesgo_usd: 40, posicion_max_usd: 2000, efectivo_libre: 7600 });
  assert.equal(exacto.precio_limite, 41.4);
  assert.equal(exacto.por['riesgo-por-operacion'], 86);
});

test('0 acciones por stop demasiado lejos → salida 1 sin escribir orden', () => {
  const l = limitesBase();
  l.riesgo.por_operacion_pct = 0.005;
  const p = proyecto({ limites: l });
  const r = correr(args(p));
  assert.equal(r.codigo, 1);
  assert.equal(fs.existsSync(path.join(p, 'trabajo', `${SES}-sesion`, 'orden-ZZAA.json')), false);
});

test('plan de otro día → 1; sin stop → 1; stop arriba → 1; objetivo abajo → 1', () => {
  assert.equal(correr(args(proyecto({ plan: { ...planBase(), hecho_el: '2026-12-11T15:00:00Z' } }))).json.motivo, 'plan-de-otro-dia');
  assert.equal(correr(args(proyecto({ plan: { ...planBase(), stop: null } }))).json.motivo, 'sin-stop');
  assert.equal(correr(args(proyecto({ plan: { ...planBase(), stop: 41.6, objetivo: 43 } }))).codigo, 1);
  assert.equal(correr(args(proyecto({ plan: { ...planBase(), objetivo: 41 } }))).json.motivo, 'no-es-largo');
});

test('techo roto → 1 salvo acepto_techos; --offline usa límites y plan de ejemplo y lo dice', () => {
  const l = limitesBase();
  l.riesgo.por_operacion_pct = 3;
  assert.equal(correr(args(proyecto({ limites: l }))).json.motivo, 'techo');
  l.acepto_techos = true;
  assert.equal(correr(args(proyecto({ limites: l }))).codigo, 0);
  const vacio = fs.mkdtempSync(path.join(os.tmpdir(), 'tam-'));
  const r = correr(['--simbolo', 'ZZAA', '--proyecto', vacio, '--offline', '--no-escribir', '--json']);
  assert.equal(r.codigo, 0);
  assert.equal(r.json.orden.fuente, 'ejemplo');
  assert.ok(r.json.avisos.some((a) => /ejemplo/.test(a)));
});

test('copias del grupo B: apoyo.mjs y calendario-nyse.json idénticos a los de escaner', () => {
  const fuente = path.join(RAIZ, 'skills', 'escaner', 'scripts');
  for (const s of ['tamano', 'ticket', 'alertas', 'analista', 'congreso']) {
    for (const f of ['apoyo.mjs', 'calendario-nyse.json']) {
      assert.ok(fs.readFileSync(path.join(fuente, f)).equals(fs.readFileSync(path.join(RAIZ, 'skills', s, 'scripts', f))), `${s}/${f} distinto`);
    }
  }
});
