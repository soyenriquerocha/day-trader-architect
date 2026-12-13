// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// Pruebas del simulador: reproducible con la misma semilla, veredicto según la deriva de los datos de ejemplo,
// empate dentro de la vela, costos, historia insuficiente, velocidad y lectura del plan de salida. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { correr, proyectoTemporal, leer, sesion, script } from './apoyo/correr-a.mjs';

const { veredictoDe, rNeto, tramoDe, slotsRestantes, simular, sesionesCompletas, FRASES } = await import(script('simulador'));

const PLAN = ['--entrada', '41.30', '--stop', '40.96', '--objetivo', '41.84', '--hora', '10:10'];
const sim = (simbolo, extra = []) => correr('simulador', ['--simbolo', simbolo, '--offline', '--ahora', '2026-12-11 10:15', '--no-escribir', '--json', ...PLAN, ...extra]);

test('veredicto con frases fijas y umbral de una décima de R', () => {
  assert.equal(veredictoDe([0.11, 0.3]), 'a-favor');
  assert.equal(veredictoDe([0.09, 0.3]), 'sin-ventaja');
  assert.equal(veredictoDe([-0.3, -0.11]), 'en-contra');
  assert.equal(veredictoDe([-0.3, -0.09]), 'sin-ventaja');
  // Sin réplicas resueltas suficientes no hay «A favor», aunque el promedio sea positivo.
  assert.equal(veredictoDe([0.2, 0.4], 59), 'sin-ventaja');
  assert.equal(veredictoDe([0.2, 0.4], 60), 'a-favor');
  assert.deepEqual(Object.values(FRASES), ['A favor', 'En contra', 'Sin ventaja clara']);
});

test('tramos del día y velas que faltan', () => {
  assert.equal(tramoDe(10 * 60), 0);
  assert.equal(tramoDe(11 * 60), 1);
  assert.equal(tramoDe(14 * 60 + 30), 2);
  assert.equal(slotsRestantes('10:10', '15:45', 120).length, 12);
  assert.equal(slotsRestantes('15:00', '15:45', 120).length, 5);
});

test('los costos bajan el R', () => {
  const plan = { entrada: 50, stop: 49.5, objetivo: 51 };
  assert.equal(rNeto(51, plan, 0), 2);
  assert.ok(rNeto(51, plan, 3) < 2);
  assert.ok(Math.abs(rNeto(51, plan, 3) - (1 - (101 * 3) / 10000) / 0.5) < 1e-12);
});

test('empate dentro de la vela cuenta como stop y se reporta aparte', () => {
  // Una sola vela que toca los dos lados en cada réplica.
  const v = { lo: 0, lh: Math.log(1.03), ll: Math.log(0.97), lc: 0, min: 600 };
  const hist = Array.from({ length: 3 }, () => [v, v, v]);
  const r = simular({ plan: { entrada: 50, stop: 49.5, objetivo: 51 }, hist, replicas: 400, semilla: 7, bloque: 1, costoBps: 0, slots: [600] });
  assert.equal(r.p_stop, 100);
  assert.equal(r.ambiguas_pct, 100);
  assert.equal(r.r_esperado, -1);
});

test('misma semilla, mismos números; otra semilla, otros', () => {
  const a = sim('ZZAA', ['--semilla', '42']);
  const b = sim('ZZAA', ['--semilla', '42']);
  const c = sim('ZZAA', ['--semilla', '43']);
  assert.equal(a.code, 0, a.stderr);
  for (const k of ['p_objetivo', 'p_stop', 'p_tiempo', 'r_esperado', 'r_rango_dias', 'histograma']) assert.deepEqual(a.json[k], b.json[k]);
  assert.notDeepEqual(a.json.r_esperado, c.json.r_esperado);
  assert.equal(a.json.semilla, 42);
});

test('deriva positiva → A favor; sin ventaja → Sin ventaja clara; negativa → En contra', () => {
  const aa = sim('ZZAA', ['--stop', '41.05', '--objetivo', '41.70']), ab = sim('ZZAB'), ac = sim('ZZAC');
  assert.equal(aa.json.veredicto, 'a-favor');
  assert.ok(aa.json.resueltas_pct >= 60);
  assert.equal(ab.json.veredicto, 'sin-ventaja');
  assert.equal(ac.json.veredicto, 'en-contra');
  assert.match(ab.json.frase, /^Sin ventaja clara\. 6000 réplicas · semilla \d+ · 45 sesiones · costos incluidos\. Describe el pasado reciente; no predice\.$/);
  const t = aa.json;
  assert.ok(Math.abs(t.p_objetivo + t.p_stop + t.p_tiempo - 100) < 0.2);
  assert.equal(t.histograma.length, 15);
  assert.equal(t.histograma.reduce((s, h) => s + h.n, 0), 6000);
  assert.equal(t.abanico.length, 12);
  assert.equal(t.historia.dias, 45);
});

test('promedio positivo que casi nunca se resuelve → Sin ventaja clara, con aviso', () => {
  // Stop en el mínimo del rango: el plan casi siempre termina por tiempo.
  const r = sim('ZZAA', ['--stop', '40.70', '--objetivo', '42.26']);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.json.r_rango_dias[0] > 0.1);
  assert.ok(r.json.resueltas_pct < 60);
  assert.equal(r.json.veredicto, 'sin-ventaja');
  assert.ok(r.json.avisos.some((a) => /tocó stop u objetivo/.test(a)));
});

test('el rango mide cuánto cambian los días, no solo el ruido de simular', () => {
  // Dos tipos de día muy distintos: sube fuerte o baja fuerte. El rango debe ser ancho aunque haya muchas réplicas.
  const sube = { lo: 0, lh: Math.log(1.004), ll: Math.log(0.9995), lc: Math.log(1.003), min: 600 };
  const baja = { lo: 0, lh: Math.log(1.0005), ll: Math.log(0.996), lc: Math.log(0.997), min: 600 };
  const hist = [...Array.from({ length: 10 }, () => [sube, sube, sube]), ...Array.from({ length: 10 }, () => [baja, baja, baja])];
  const r = simular({ plan: { entrada: 50, stop: 49.5, objetivo: 51 }, hist, replicas: 6000, semilla: 3, bloque: 3, costoBps: 0, slots: [600, 610, 620] });
  assert.ok(r.r_rango_dias[1] - r.r_rango_dias[0] > 0.15, JSON.stringify(r.r_rango_dias));
});

test('sesiones con pocas velas faltantes se rellenan; con muchas, no cuentan', () => {
  const dia = (f, faltan) => {
    const out = [];
    for (let i = 0; i < 39; i++) {
      if (faltan.includes(i)) continue;
      const h = `${String(Math.floor((570 + i * 10) / 60)).padStart(2, '0')}:${String((570 + i * 10) % 60).padStart(2, '0')}`;
      out.push({ fecha: f, hora: h, o: 10, h: 10.1, l: 9.9, c: 10, v: 100 });
    }
    return out;
  };
  const velas = [...dia('2026-11-02', [5, 6, 7]), ...dia('2026-11-03', [1, 2, 3, 4, 5])];
  const s = sesionesCompletas(velas, '2026-12-01', 45);
  assert.equal(s.length, 1);
  assert.equal(s[0].velas.length, 39);
  assert.equal(s[0].huecos, 3);
});

test('con costos más altos el R esperado baja', () => {
  const base = sim('ZZAB', ['--semilla', '9']);
  const caro = sim('ZZAB', ['--semilla', '9', '--costo-bps', '20']);
  assert.ok(caro.json.r_esperado < base.json.r_esperado);
});

test('menos de 25 sesiones completas → salida 1', () => {
  const r = sim('ZZAD');
  assert.equal(r.code, 1);
  assert.match(r.stdout, /mínimo 25/);
});

test('6,000 réplicas en menos de 10 segundos', () => {
  const t0 = Date.now();
  const r = sim('ZZAA');
  assert.equal(r.code, 0);
  assert.ok(Date.now() - t0 < 10000);
});

test('lee plan-<SIM>.json de la cadena entrada → salida → simulador', () => {
  const p = proyectoTemporal();
  correr('entrada', ['revisar', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]);
  correr('salida', ['--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]);
  const r = correr('simulador', ['--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]);
  assert.equal(r.code, 0, r.stderr);
  const s = leer(p, sesion('simulacion-ZZAA.json'));
  assert.equal(s.plan_de, 'plan-ZZAA.json');
  assert.equal(s.replicas, 6000);
  assert.ok(['a-favor', 'en-contra', 'sin-ventaja'].includes(s.veredicto));
  assert.match(r.stdout, /Veredicto: (A favor|En contra|Sin ventaja clara)\./);
  assert.match(r.stdout, /no predice/);
});

test('errores de uso', () => {
  assert.equal(correr('simulador', ['--help']).code, 0);
  assert.equal(correr('simulador', ['--offline']).code, 2);
  assert.equal(correr('simulador', ['--simbolo', 'ZZAA', '--offline', '--entrada', '41']).code, 2);
  const p = proyectoTemporal();
  assert.equal(correr('simulador', ['--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]).code, 2);
});
