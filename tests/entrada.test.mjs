// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// Pruebas de entrada: cada estado, mecha sin cierre, colchón, volumen y --sin-volumen, perseguida, ventana y día
// corto, un disparo por día, vwap y vigilar con reloj simulado. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { correr, proyectoTemporal, leer, escribir, sesion, script, RAIZ } from './apoyo/correr-a.mjs';

const A = await import(path.join(RAIZ, 'skills', 'entrada', 'scripts', 'apoyo.mjs'));
const { evaluar, ventanaDe } = await import(script('entrada'));

const VENTANA = { desde: '09:40', hasta: '11:30' };
// Velas de 10 minutos desde las 9:30; cada elemento: [o, h, l, c, v].
function velas(lista) {
  return lista.map(([o, h, l, c, v], k) => ({ fecha: '2026-12-11', hora: A.aHora(570 + k * 10), o, h, l, c, v }));
}
const RANGO = [[50.0, 50.4, 49.9, 50.2, 1000], [50.2, 50.5, 50.1, 50.3, 900], [50.3, 50.45, 50.15, 50.25, 800]];
const ev = (vs, extra = {}) => evaluar(velas(vs), { setup: 'rango-inicial', vela: 10, ahoraMin: A.aMin('10:45'), ventana: VENTANA, ...extra });

test('disparada: cierre sobre nivel + colchón, con volumen y tamaño normal', () => {
  const r = ev([...RANGO, [50.3, 50.6, 50.25, 50.55, 1500]]);
  assert.equal(r.estado, 'disparada');
  assert.equal(r.nivel, 50.5);
  assert.equal(r.hora_cierre, '10:10');
  assert.equal(r.precio_referencia, 50.55);
});

test('una mecha que pasa el nivel sin cerrar arriba no dispara', () => {
  const r = ev([...RANGO, [50.3, 50.9, 50.25, 50.45, 3000]]);
  assert.equal(r.estado, 'esperando');
  assert.ok(r.distancia_usd > 0);
});

test('colchón: un centavo arriba no cuenta, el colchón mínimo es 0.02', () => {
  assert.equal(A.colchonDe(50.5), 0.0253);
  assert.equal(A.colchonDe(20), 0.02);
  assert.equal(ev([...RANGO, [50.3, 50.52, 50.25, 50.51, 1500]]).estado, 'esperando');
  assert.equal(ev([...RANGO, [50.3, 50.55, 50.25, 50.53, 1500]]).estado, 'disparada');
});

test('filtro de volumen y --sin-volumen', () => {
  const flojo = [...RANGO, [50.3, 50.6, 50.25, 50.55, 900]];
  assert.equal(ev(flojo).estado, 'esperando');
  assert.equal(ev(flojo, { sinVolumen: true }).estado, 'disparada');
});

test('perseguida: la vela mide más de 2.5 veces el rango medio', () => {
  const r = ev([...RANGO, [50.3, 51.6, 50.25, 51.5, 5000]]);
  assert.equal(r.estado, 'perseguida');
  assert.match(r.motivo, /ya corrió/);
});

test('ventana: vencida después de la hora y día corto', () => {
  const quieto = [...RANGO, ...Array.from({ length: 10 }, () => [50.3, 50.4, 50.2, 50.3, 900])];
  assert.equal(ev(quieto, { ahoraMin: A.aMin('11:45') }).estado, 'vencida');
  // Una ruptura después de que cerró la ventana no cuenta.
  const tarde = [...quieto, [50.3, 50.6, 50.25, 50.55, 3000]];
  assert.equal(evaluar(velas(tarde), { setup: 'rango-inicial', vela: 10, ahoraMin: A.aMin('11:50'), ventana: { desde: '09:40', hasta: '11:00' } }).estado, 'vencida');
  // En día corto (cierra 13:00) la ventana termina 90 minutos antes: 11:30.
  assert.deepEqual(ventanaDe({ cierra: '13:00' }, { desde: '09:40', hasta: '12:00' }), { desde: '09:40', hasta: '11:30' });
  assert.deepEqual(ventanaDe({ cierra: '16:00' }, { desde: '09:40', hasta: '11:30' }), { desde: '09:40', hasta: '11:30' });
});

test('sin-datos: el rango todavía no termina', () => {
  assert.equal(ev(RANGO.slice(0, 2), { ahoraMin: A.aMin('09:52') }).estado, 'sin-datos');
});

test('vwap: tres velas abajo y luego un cierre arriba', () => {
  const vs = [[33.0, 33.3, 32.9, 33.2, 9000], [33.2, 33.2, 32.95, 33.0, 4000], [33.0, 33.05, 32.8, 32.85, 4000],
    [32.85, 32.9, 32.75, 32.8, 4000], [32.8, 32.9, 32.75, 32.82, 4000], [32.82, 33.2, 32.8, 33.15, 8000]];
  const r = evaluar(velas(vs), { setup: 'vwap', vela: 10, ahoraMin: A.aMin('10:45'), ventana: VENTANA });
  assert.equal(r.estado, 'disparada');
  assert.equal(r.hora_cierre, '10:30');
  // Con solo dos velas abajo no dispara.
  const corto = [vs[0], vs[1], vs[2], [32.85, 33.3, 32.8, 33.2, 8000]];
  assert.notEqual(evaluar(velas(corto), { setup: 'vwap', vela: 10, ahoraMin: A.aMin('10:45'), ventana: VENTANA }).estado, 'disparada');
});

test('--offline: disparada, esperando, perseguida y nivel dado', () => {
  const p = proyectoTemporal();
  const aa = correr('entrada', ['revisar', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]);
  assert.equal(aa.code, 0, aa.stderr);
  const e = leer(p, sesion('entrada-ZZAA.json'));
  assert.equal(e.estado, 'disparada');
  assert.equal(e.precio_referencia, 41.3);
  assert.equal(e.hora_ny, '10:10');
  assert.equal(e.hora_local, '10:10');
  assert.equal(correr('entrada', ['revisar', '--simbolo', 'ZZAB', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]).code, 1);
  assert.equal(leer(p, sesion('entrada-ZZAB.json')).estado, 'esperando');
  const ac = correr('entrada', ['revisar', '--simbolo', 'ZZAC', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p, '--json']);
  assert.equal(ac.json.estado, 'perseguida');
  // ZZAB abre arriba de 25.30: ese nivel ya venía superado. Con 25.62 hay cierres por debajo y luego la ruptura.
  const yaArriba = correr('entrada', ['revisar', '--simbolo', 'ZZAB', '--setup', 'nivel', '--nivel', '25.30', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p, '--json', '--sin-volumen']);
  assert.equal(yaArriba.json.estado, 'ya-arriba');
  const q = proyectoTemporal();
  const nivel = correr('entrada', ['revisar', '--simbolo', 'ZZAB', '--setup', 'nivel', '--nivel', '25.62', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', q, '--json', '--sin-volumen']);
  assert.equal(nivel.json.estado, 'disparada');
  const vw = correr('entrada', ['revisar', '--simbolo', 'ZZAD', '--setup', 'vwap', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p, '--json']);
  assert.equal(vw.json.estado, 'disparada');
});

test('un disparo por día: la segunda revisión repite el primero', () => {
  const p = proyectoTemporal();
  correr('entrada', ['revisar', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:15', '--proyecto', p]);
  const otra = correr('entrada', ['revisar', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 11:20', '--proyecto', p, '--json']);
  assert.equal(otra.json.estado, 'disparada');
  assert.equal(otra.json.hora_ny, '10:10');
  assert.match(otra.json.nota, /un disparo por día/);
});

test('vigilar con reloj simulado: una línea por vela y termina al disparar', () => {
  const p = proyectoTemporal();
  const r = correr('entrada', ['vigilar', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 09:52', '--proyecto', p, '--max-vueltas', '6']);
  assert.equal(r.code, 0, r.stderr);
  const lineas = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lineas.map((l) => l.estado), ['sin-datos', 'esperando', 'disparada']);
  const vence = correr('entrada', ['vigilar', '--simbolo', 'ZZAB', '--offline', '--ahora', '2026-12-11 11:10', '--proyecto', p, '--max-vueltas', '6']);
  assert.equal(vence.code, 1);
  assert.equal(JSON.parse(vence.stdout.trim().split('\n').at(-1)).estado, 'vencida');
});

test('feriado, errores de uso y ayuda', () => {
  const p = proyectoTemporal();
  const f = correr('entrada', ['revisar', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-11-26 10:30', '--proyecto', p]);
  assert.equal(f.code, 1);
  assert.match(f.stdout, /no hay mercado/);
  assert.equal(correr('entrada', ['revisar', '--offline']).code, 2);
  assert.equal(correr('entrada', ['revisar', '--simbolo', 'ZZAA', '--setup', 'nivel', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]).code, 2);
  assert.equal(correr('entrada', ['--help']).code, 0);
});

test('casos borde: nivel ≤ 0, nivel que el precio ya traía superado y disparo sin volumen medible', () => {
  const p = proyectoTemporal();
  const r = correr('entrada', ['revisar', '--simbolo', 'ZZAA', '--setup', 'nivel', '--nivel', '-5', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /mayor que 0/);
  // Con un nivel tuyo hace falta un cierre anterior por debajo; si ya venía arriba, lo dice.
  const arriba = evaluar(velas([[50.5, 50.8, 50.4, 50.7, 1000], [50.7, 51.0, 50.6, 50.9, 3000]]), { setup: 'nivel', nivel: 50, vela: 10, ahoraMin: A.aMin('10:45'), ventana: { desde: '09:30', hasta: '11:30' } });
  assert.equal(arriba.estado, 'ya-arriba');
  // Ruptura con un cierre previo por debajo: sin volumen suficiente no dispara; con --sin-volumen, sí.
  const ruptura = (sinVolumen) => evaluar(velas([[49.0, 49.4, 48.9, 49.2, 1000], [49.2, 49.6, 49.15, 49.55, 1000]]), { setup: 'nivel', nivel: 49.3, vela: 10, ahoraMin: A.aMin('09:50'), ventana: { desde: '09:30', hasta: '11:30' }, sinVolumen });
  assert.notEqual(ruptura(false).estado, 'disparada');
  assert.equal(ruptura(true).estado, 'disparada');
});

test('setup nivel sin --nivel: toma el de lista.json y la salida dice de dónde salió', () => {
  const p = proyectoTemporal();
  escribir(p, sesion('lista.json'), { candidatos: [{ simbolo: 'ZZAB', setup: 'nivel', nivel: 25.62 }] });
  const r = correr('entrada', ['revisar', '--simbolo', 'ZZAB', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p, '--sin-volumen', '--no-escribir']);
  assert.match(r.stdout, /Nivel tomado de lista\.json \(no diste --nivel\): 25\.62/);
  const j = correr('entrada', ['revisar', '--simbolo', 'ZZAB', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p, '--sin-volumen', '--no-escribir', '--json']);
  assert.equal(j.json.nivel_de, 'lista.json');
  const dado = correr('entrada', ['revisar', '--simbolo', 'ZZAB', '--setup', 'nivel', '--nivel', '25.62', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p, '--sin-volumen', '--no-escribir', '--json']);
  assert.equal(dado.json.nivel_de, '--nivel');
});
