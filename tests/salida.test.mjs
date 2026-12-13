// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// Pruebas de salida: cada tipo de stop, redondeos, banda de cordura, aviso objetivo-lejos, plano_a en día normal y
// corto, cada rechazo y el stop que solo se mueve a favor. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { correr, proyectoTemporal, escribir, leer, sesion, script } from './apoyo/correr-a.mjs';

const { leerStop, leerObjetivo, precioStop, armarPlan } = await import(script('salida'));

const CTX = { entrada: 50, velaDisparo: { l: 49.7, h: 50.1 }, rango: { alto: 49.9, bajo: 49.5 }, atrIntra: 0.2 };
const BASE = { entrada: 50, ctx: CTX, rMinimo: 1.3, cierre: '16:00', antesDelCierre: 15, tiempoMax: 120, ventana: { desde: '09:40', hasta: '11:30' }, horaEntrada: '10:10' };

test('lee los tipos de stop y objetivo', () => {
  assert.deepEqual(leerStop('vela'), { tipo: 'vela' });
  assert.deepEqual(leerStop('atr'), { tipo: 'atr', k: 1.5 });
  assert.deepEqual(leerStop('atr:2'), { tipo: 'atr', k: 2 });
  assert.deepEqual(leerStop('precio:49.10'), { tipo: 'precio', x: 49.1 });
  assert.deepEqual(leerObjetivo(undefined), { tipo: 'R', k: 1.6 });
  assert.deepEqual(leerObjetivo('precio:51'), { tipo: 'precio', x: 51 });
  assert.throws(() => leerStop('pct:1'));
});

test('cada tipo de stop', () => {
  assert.ok(Math.abs(precioStop({ tipo: 'vela' }, CTX).precio - (49.7 - 0.02)) < 1e-9);
  assert.equal(precioStop({ tipo: 'rango' }, CTX).precio, 49.5);
  assert.ok(Math.abs(precioStop({ tipo: 'atr', k: 1.5 }, CTX).precio - 49.7) < 1e-9);
  assert.equal(precioStop({ tipo: 'precio', x: 49.33 }, CTX).precio, 49.33);
  assert.match(precioStop({ tipo: 'vela' }, { ...CTX, velaDisparo: null }).error, /vela de disparo/);
});

test('redondeos: stop al centavo hacia abajo; objetivo medido desde el peor llenado, hacia arriba', () => {
  const r = armarPlan({ ...BASE, stop: { tipo: 'precio', x: 49.687 }, objetivo: { tipo: 'R', k: 1.6 } });
  assert.equal(r.ok, true);
  assert.equal(r.plan.stop, 49.68);
  // Peor llenado: 50 × 1.001 = 50.05. Riesgo desde ahí: 0.37. Objetivo: 50.05 + 1.6 × 0.37 = 50.642 → 50.65.
  assert.equal(r.plan.peor_llenado, 50.05);
  assert.equal(r.plan.objetivo, 50.65);
  assert.equal(r.plan.riesgo_por_accion, 0.32);
  assert.equal(r.plan.riesgo_peor_llenado, 0.37);
  assert.ok(r.plan.r_objetivo >= 1.6);
  assert.ok(r.plan.r_ideal > r.plan.r_objetivo);
});

test('salida, tamano y riesgo miden el mismo R: un stop corto no muere después en «relacion»', async () => {
  const { calcularBase } = await import(script('tamano'));
  for (const pctStop of [0.15, 0.3, 0.5, 0.77, 1.2]) {
    const x = 50 * (1 - pctStop / 100);
    const r = armarPlan({ ...BASE, stop: { tipo: 'precio', x }, objetivo: { tipo: 'R', k: 1.6 } });
    assert.equal(r.ok, true, `stop a ${pctStop} %: ${r.rechazos}`);
    const b = calcularBase({ entrada: r.plan.entrada, stop: r.plan.stop, riesgo_usd: 50, posicion_max_usd: 1e6, efectivo_libre: 1e6 });
    assert.equal(b.precio_limite, r.plan.peor_llenado);
    // La misma cuenta que hace riesgo: (objetivo − límite) ÷ (límite − stop).
    const rel = (r.plan.objetivo - b.precio_limite) / (b.precio_limite - r.plan.stop);
    assert.ok(rel + 1e-9 >= 1.3, `stop a ${pctStop} %: ${rel}R`);
  }
});

test('banda de cordura: muy cerca y muy lejos se rechazan', () => {
  assert.match(armarPlan({ ...BASE, stop: { tipo: 'precio', x: 49.95 }, objetivo: { tipo: 'R', k: 1.6 } }).rechazos.join(), /entre 0.15 y 3/);
  assert.match(armarPlan({ ...BASE, stop: { tipo: 'precio', x: 48.0 }, objetivo: { tipo: 'R', k: 1.6 } }).rechazos.join(), /entre 0.15 y 3/);
});

test('aviso objetivo-lejos', () => {
  const r = armarPlan({ ...BASE, stop: { tipo: 'vela' }, objetivo: { tipo: 'R', k: 1.6 }, atrDiario: 1.0, recorridoHoy: 0.8 });
  assert.equal(r.ok, true);
  assert.ok(r.avisos.some((a) => a.startsWith('objetivo-lejos')));
  const sin = armarPlan({ ...BASE, stop: { tipo: 'vela' }, objetivo: { tipo: 'R', k: 1.6 }, atrDiario: 2.0, recorridoHoy: 0.5 });
  assert.ok(!sin.avisos.some((a) => a.startsWith('objetivo-lejos')));
});

test('plano_a en día normal y en día corto', () => {
  assert.equal(armarPlan({ ...BASE, stop: { tipo: 'vela' }, objetivo: { tipo: 'R', k: 1.6 } }).plan.plano_a, '15:45');
  assert.equal(armarPlan({ ...BASE, cierre: '13:00', stop: { tipo: 'vela' }, objetivo: { tipo: 'R', k: 1.6 } }).plan.plano_a, '12:45');
});

test('rechazos: stop arriba, objetivo abajo, R bajo y entrada fuera de ventana', () => {
  assert.match(armarPlan({ ...BASE, stop: { tipo: 'precio', x: 50.2 }, objetivo: { tipo: 'R', k: 1.6 } }).rechazos.join(), /debajo de la entrada/);
  assert.match(armarPlan({ ...BASE, stop: { tipo: 'vela' }, objetivo: { tipo: 'precio', x: 49.9 } }).rechazos.join(), /arriba de la entrada/);
  assert.match(armarPlan({ ...BASE, stop: { tipo: 'vela' }, objetivo: { tipo: 'R', k: 1.1 } }).rechazos.join(), /tu mínimo es 1.3R/);
  assert.match(armarPlan({ ...BASE, horaEntrada: '12:10', stop: { tipo: 'vela' }, objetivo: { tipo: 'R', k: 1.6 } }).rechazos.join(), /fuera de tu ventana/);
});

test('--offline de punta a punta: entrada disparada → plan-ZZAA.json', () => {
  const p = proyectoTemporal();
  correr('entrada', ['revisar', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]);
  const r = correr('salida', ['--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]);
  assert.equal(r.code, 0, r.stderr);
  const plan = leer(p, sesion('plan-ZZAA.json'));
  assert.equal(plan.entrada, 41.3);
  assert.equal(plan.stop_tipo, 'vela');
  assert.ok(plan.stop < 41.0);
  assert.ok(plan.r_objetivo >= 1.6 && plan.r_objetivo < 1.7);
  assert.ok(plan.peor_llenado > plan.entrada);
  assert.equal(plan.plano_a, '15:45');
  assert.equal(plan.tiempo_max_min, 120);
  assert.equal(plan.opciones.length, 3);
  assert.match(r.stdout, /Siguiente: simulador/);
});

test('rechaza sin disparo, cortos y sin entrada', () => {
  const p = proyectoTemporal();
  correr('entrada', ['revisar', '--simbolo', 'ZZAB', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]);
  const esperando = correr('salida', ['--simbolo', 'ZZAB', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]);
  assert.equal(esperando.code, 1);
  assert.match(esperando.stdout, /no disparada/);
  assert.equal(correr('salida', ['--simbolo', 'ZZAA', '--lado', 'venta', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]).code, 1);
  assert.equal(correr('salida', ['--simbolo', 'ZZAD', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]).code, 2);
  assert.equal(correr('salida', ['--simbolo', 'ZZAA', '--stop', 'raro', '--offline']).code, 2);
});

test('entrada a mano con --entrada y stop por ATR por defecto', () => {
  const p = proyectoTemporal();
  const r = correr('salida', ['--simbolo', 'ZZAA', '--entrada', '41.35', '--hora', '10:40', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p, '--json']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.json.stop_tipo, 'atr:1.5');
  assert.equal(r.json.setup, 'manual');
});

test('con posición abierta el stop solo se mueve a favor', () => {
  const p = proyectoTemporal();
  escribir(p, 'trabajo/estado/cartera.json', { v: 1, modo: 'papel', moneda: 'USD', efectivo: 9000, posiciones: [{ simbolo: 'ZZAA', cantidad: 10, entrada: 41.3, stop: 41.1, objetivo: 41.9 }] });
  const r = correr('salida', ['--simbolo', 'ZZAA', '--entrada', '41.35', '--hora', '10:40', '--stop', 'precio:40.90', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /solo se mueve a favor/);
});
