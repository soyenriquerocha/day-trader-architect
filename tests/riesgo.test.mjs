// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// Pruebas de riesgo: cada una de las 15 revisiones en pasa y no pasa, huella atada a la orden y a los límites,
// vencimiento, ventas de cierre, calendario caducado y techos de cordura. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { correr, proyectoTemporal, escribir, leer, sesion, script, RAIZ } from './apoyo/correr-a.mjs';

const A = await import(path.join(RAIZ, 'skills', 'riesgo', 'scripts', 'apoyo.mjs'));
const { revisarOrden, huellaOrden } = await import(script('riesgo'));
const CAL = A.cargarCalendario(path.join(RAIZ, 'skills', 'riesgo', 'scripts'));

const ORDEN = { v: 1, simbolo: 'ZZAA', lado: 'compra', cantidad: 14, tipo: 'limite', precio_limite: 41.34, vigencia: 'dia', stop: 40.96, objetivo: 41.84, destino: 'cuaderno', modo: 'papel' };
const PLAN = { entrada: 41.3, stop: 40.96, riesgo_por_accion: 0.34 };

function limitesDe(cambios = {}) {
  const p = proyectoTemporal({ cambios });
  return A.cargarLimites(p);
}

function ctx({ orden = {}, limites = {}, cartera, operaciones = [], precio = { precio: 41.33, antiguedad_min: 0 }, ahora = '2026-12-11 10:15', huella = 'h' } = {}) {
  const l = limitesDe(limites);
  const a = A.ahoraNY({ ahora });
  return { orden: { ...ORDEN, ...orden }, plan: PLAN, limites: l, cartera: cartera || { efectivo: 10000, posiciones: [] }, operaciones, precio,
    ahora: a, est: A.estadoMercado(a, CAL), horario: A.horarioDe(l), huella };
}
const una = (c, id) => revisarOrden(c).find((x) => x.id === id);
const ts = (hhmm) => A.nyAInstante('2026-12-11', hhmm).toISOString();

test('la orden base pasa las 15 revisiones en cuatro familias', () => {
  const r = revisarOrden(ctx());
  assert.equal(r.length, 15);
  assert.deepEqual(r.filter((x) => !x.pasa), []);
  assert.deepEqual([...new Set(r.map((x) => x.familia))], ['forma', 'permisos', 'tamano', 'dia']);
});

test('forma y activo', () => {
  assert.equal(una(ctx({ orden: { cantidad: 2.5 } }), 'forma').pasa, false);
  assert.equal(una(ctx({ orden: { vigencia: 'gtc' } }), 'forma').pasa, false);
  assert.equal(una(ctx({ orden: { objetivo: undefined } }), 'forma').pasa, false);
  assert.equal(una(ctx({ orden: { simbolo: 'BTC/USD' } }), 'activo').pasa, false);
  // Un solo patrón de símbolo con apoyo.mjs y el sello: una clase de acción con punto es acción.
  assert.equal(una(ctx({ orden: { simbolo: 'BRK.B' } }), 'activo').pasa, true);
  assert.equal(una(ctx({ orden: { clase: 'opcion' } }), 'activo').pasa, false);
});

test('permisos: solo largos, sin margen, lista negra', () => {
  assert.equal(una(ctx({ orden: { lado: 'corto' } }), 'solo-largos').pasa, false);
  assert.equal(una(ctx({ cartera: { efectivo: 600, posiciones: [] } }), 'sin-margen').pasa, false);
  assert.equal(una(ctx({ limites: { bloqueados: ['ZZAA'] } }), 'lista-negra').pasa, false);
});

test('tamaño: stop, riesgo por operación, posición máxima, relación', () => {
  assert.equal(una(ctx({ orden: { stop: 41.5 } }), 'stop').pasa, false);
  assert.equal(una(ctx({ orden: { cantidad: 140 } }), 'riesgo-por-operacion').pasa, false);
  const pos = una(ctx({ orden: { cantidad: 70, stop: 41.0, objetivo: 41.9 } }), 'posicion-max');
  assert.equal(pos.pasa, false);
  assert.equal(una(ctx({ orden: { objetivo: 41.6 } }), 'relacion').pasa, false);
  // El riesgo se mide con el peor llenado: precio límite, no la entrada ideal.
  assert.equal(una(ctx(), 'riesgo-por-operacion').valor, 5.32);
});

test('día: pérdida del día, operaciones, ventana, racha, duplicada, frescura', () => {
  const perdidas = [
    { ts: ts('09:50'), que: 'cerrada', simbolo: 'ZZAB', cantidad: 100, entrada: 25.6, salida: 25.0, r: -1 },
    { ts: ts('09:58'), que: 'cerrada', simbolo: 'ZZAC', cantidad: 100, entrada: 60.0, salida: 59.5, r: -1 },
  ];
  assert.equal(una(ctx({ operaciones: perdidas }), 'perdida-del-dia').pasa, true);
  const grande = [{ ts: ts('09:50'), que: 'cerrada', simbolo: 'ZZAB', cantidad: 100, entrada: 26.0, salida: 24.5, r: -1 }];
  assert.equal(una(ctx({ operaciones: grande }), 'perdida-del-dia').pasa, false);
  const dos = [{ ts: ts('09:45'), que: 'enviada', huella: 'x' }, { ts: ts('09:55'), que: 'enviada', huella: 'y' }];
  assert.equal(una(ctx({ operaciones: dos }), 'operaciones-del-dia').pasa, false);
  assert.equal(una(ctx({ ahora: '2026-12-11 12:15' }), 'ventana').pasa, false);
  assert.equal(una(ctx({ ahora: '2026-12-12 10:15' }), 'ventana').pasa, false);
  assert.equal(una(ctx({ operaciones: perdidas, ahora: '2026-12-11 10:15' }), 'racha').pasa, false);
  assert.equal(una(ctx({ operaciones: perdidas, ahora: '2026-12-11 10:35' }), 'racha').pasa, true);
  assert.equal(una(ctx({ operaciones: [{ ts: ts('09:50'), que: 'enviada', huella: 'abc' }], huella: 'abc' }), 'duplicada').pasa, false);
  assert.equal(una(ctx({ precio: { precio: 41.33, antiguedad_min: 5 } }), 'frescura').pasa, false);
  assert.equal(una(ctx({ precio: { precio: 41.45, antiguedad_min: 0 } }), 'frescura').pasa, false);
  assert.equal(una(ctx({ precio: null }), 'frescura').pasa, false);
});

test('ventas de cierre: solo forma, activo y cantidad', () => {
  const cartera = { efectivo: 0, posiciones: [{ simbolo: 'ZZAA', cantidad: 10, entrada: 41.3, stop: 40.96 }] };
  const ok = revisarOrden(ctx({ orden: { lado: 'venta', cantidad: 10, tipo: 'mercado', precio_limite: undefined, stop: undefined, objetivo: undefined }, cartera, ahora: '2026-12-11 15:50' }));
  assert.deepEqual(ok.map((x) => x.id), ['forma', 'activo', 'solo-largos']);
  assert.ok(ok.every((x) => x.pasa));
  const demas = revisarOrden(ctx({ orden: { lado: 'venta', cantidad: 12, tipo: 'mercado', precio_limite: undefined, stop: undefined, objetivo: undefined }, cartera }));
  assert.equal(demas.find((x) => x.id === 'solo-largos').pasa, false);
});

test('la huella cambia con la orden y con los límites', () => {
  const h1 = huellaOrden(ORDEN, '2026-12-11', A.hashLimites(limitesDe()));
  assert.match(h1, /^[0-9a-f]{20}$/);
  assert.equal(h1, huellaOrden({ ...ORDEN }, '2026-12-11', A.hashLimites(limitesDe())));
  assert.notEqual(h1, huellaOrden({ ...ORDEN, cantidad: 15 }, '2026-12-11', A.hashLimites(limitesDe())));
  assert.notEqual(h1, huellaOrden(ORDEN, '2026-12-11', A.hashLimites(limitesDe({ riesgo: { por_operacion_pct: 0.4 } }))));
});

function proyectoConOrden(cambios = {}, orden = ORDEN) {
  const p = proyectoTemporal({ cambios });
  escribir(p, sesion('orden-ZZAA.json'), orden);
  escribir(p, sesion('plan-ZZAA.json'), PLAN);
  return p;
}

test('script: PASA escribe la huella con vencimiento de 20 minutos', () => {
  const p = proyectoConOrden();
  const r = correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--precio', '41.33', '--ahora', '2026-12-11 10:15', '--proyecto', p]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const x = leer(p, sesion('riesgo-ZZAA.json'));
  assert.equal(x.veredicto, 'PASA');
  assert.equal(x.revisiones.length, 15);
  assert.equal(x.vence_ny, '10:35');
  assert.equal(new Date(x.vence_el).getTime() - A.nyAInstante('2026-12-11', '10:15').getTime(), 20 * 60000);
  assert.equal(x.limites_hash, A.hashLimites(A.cargarLimites(p)));
  assert.equal(x.huella, huellaOrden(ORDEN, '2026-12-11', x.limites_hash));
});

test('script: NO PASA sale con 1 y no ofrece ticket', () => {
  const p = proyectoConOrden({}, { ...ORDEN, cantidad: 140 });
  const r = correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--precio', '41.33', '--ahora', '2026-12-11 10:15', '--proyecto', p]);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /No hay ticket con NO PASA/);
  assert.equal(leer(p, sesion('riesgo-ZZAA.json')).veredicto, 'NO PASA');
});

test('script: calendario caducado bloquea entradas nuevas en «ventana»', () => {
  const p = proyectoTemporal();
  escribir(p, 'trabajo/2028-01-05-sesion/orden-ZZAA.json', ORDEN);
  const r = correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--precio', '41.33', '--ahora', '2028-01-05 10:15', '--proyecto', p, '--json']);
  assert.equal(r.code, 1);
  assert.match(r.json.revisiones.find((x) => x.id === 'ventana').motivo, /calendario de mercado venció/);
});

test('script: límites sobre los techos → salida 1; con acepto_techos se revisa', () => {
  const p = proyectoConOrden({ riesgo: { por_operacion_pct: 3 } });
  const r = correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--precio', '41.33', '--ahora', '2026-12-11 10:15', '--proyecto', p]);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /techos de cordura/);
  const p2 = proyectoConOrden({ riesgo: { por_operacion_pct: 3 }, acepto_techos: true });
  assert.equal(correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--precio', '41.33', '--ahora', '2026-12-11 10:15', '--proyecto', p2]).code, 0);
});

test('script: limites, offline, sin limites.json y errores de uso', () => {
  const p = proyectoConOrden();
  const l = correr('riesgo', ['limites', '--ahora', '2026-12-11 10:15', '--proyecto', p, '--json']);
  assert.equal(l.code, 0);
  assert.equal(l.json.derivados.riesgo_usd, 50);
  assert.equal(l.json.mercado.abierto, true);
  const sab = correr('riesgo', ['limites', '--ahora', '2026-12-12 10:15', '--proyecto', p]);
  assert.match(sab.stdout, /Mercado: SIN SESIÓN HOY \(fin de semana\)/);
  const navidad = correr('riesgo', ['limites', '--ahora', '2026-12-24 12:00', '--proyecto', p]);
  assert.match(navidad.stdout, /cierre corto/);
  const off = correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:15', '--proyecto', p, '--json']);
  assert.equal(off.json.precio_fresco.de, 'ejemplo');
  const vacio = proyectoTemporal({ limites: false });
  assert.equal(correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--proyecto', vacio]).code, 2);
  assert.equal(correr('riesgo', ['revisar', '--proyecto', p]).code, 2);
  assert.equal(correr('riesgo', ['--help']).code, 0);
});

test('precio: --precio sale como «dictado a mano» en la revisión; con llave y sin precio se pide a Alpaca', () => {
  const p = proyectoConOrden();
  const a = correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--precio', '41.33', '--ahora', '2026-12-11 10:15', '--proyecto', p, '--json']);
  assert.equal(a.json.precio_fresco.de, 'a-mano');
  assert.match(a.json.precio_fresco.texto, /^41\.33 de dictado a mano \(--precio\) a las 10:15 NY/);
  assert.ok(a.json.avisos.some((x) => /lo dictaste tú/.test(x)));
  // Alpaca falso: un preload cambia fetch por una respuesta de snapshot fija (sin red).
  const stub = escribir(p, 'stub-fetch.mjs', `globalThis.fetch = async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes('/snapshots')
    ? { ZZAA: { latestTrade: { p: 41.32, t: '2026-12-11T15:14:00Z' }, prevDailyBar: { c: 40.9 } } } : {}) });`);
  const b = correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--ahora', '2026-12-11 10:15', '--proyecto', p, '--json'],
    { env: { ALPACA_API_KEY: 'x', ALPACA_SECRET_KEY: 'y', NODE_OPTIONS: `--import=${pathToFileURL(stub).href}` } });
  assert.equal(b.json.precio_fresco.de, 'alpaca', b.stderr);
  assert.equal(b.json.precio_fresco.precio, 41.32);
  assert.equal(b.json.precio_fresco.hora_ny, '10:14');
  assert.equal(b.json.revisiones.find((x) => x.id === 'frescura').pasa, true);
  assert.match(b.stdout + JSON.stringify(b.json), /Alpaca \(último trade\)/);
});

test('frescura: un precio de otro día, sin fecha o «del futuro» cuenta como viejo; las cerradas cuentan por sesión', async () => {
  const { antiguedadMin, sesionDe } = await import(script('riesgo'));
  const ahora = { fecha: '2026-12-14', minutos: 9 * 60 + 45 };
  assert.equal(antiguedadMin({ hora_ny: '09:44', fecha_ny: '2026-12-14' }, ahora), 1);
  assert.equal(antiguedadMin({ hora_ny: '15:59', fecha_ny: '2026-12-11' }, ahora), Infinity);
  assert.equal(antiguedadMin({ hora_ny: '09:40' }, ahora), Infinity);
  assert.equal(antiguedadMin({ hora_ny: '10:30', fecha_ny: '2026-12-14' }, ahora), Infinity);
  // Registrada a la mañana siguiente, pero de la sesión anterior.
  assert.equal(sesionDe({ sesion: '2026-12-11', ts: '2026-12-14T15:00:00Z' }), '2026-12-11');
  assert.equal(sesionDe({ ts: '2026-12-14T15:00:00Z' }), '2026-12-14');
});

test('una revisión con reloj de prueba o datos de ejemplo queda marcada como de práctica', () => {
  const p = proyectoTemporal();
  for (const [skill, args] of [['entrada', ['revisar']], ['salida', ['--stop', 'rango']], ['tamano', []]]) correr(skill, [...args, '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:40', '--proyecto', p]);
  const r = correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--offline', '--ahora', '2026-12-11 10:40', '--proyecto', p, '--json']);
  assert.equal(r.json.simulado, true);
  assert.ok(r.json.avisos.some((a) => /práctica/.test(a)));
});

test('frescura: un precio en el stop o debajo ya no vale; --precio cero o negativo es error de uso', () => {
  const bajo = una(ctx({ precio: { precio: 40.5, antiguedad_min: 0 } }), 'frescura');
  assert.equal(bajo.pasa, false);
  assert.match(bajo.motivo, /ya tocó tu stop/);
  assert.equal(una(ctx({ precio: { precio: 40.96, antiguedad_min: 0 } }), 'frescura').pasa, false);
  assert.equal(una(ctx({ precio: { precio: 0, antiguedad_min: 0 } }), 'frescura').pasa, false);
  assert.equal(una(ctx({ precio: { precio: 40.97, antiguedad_min: 0 } }), 'frescura').pasa, true);
  const p = proyectoConOrden();
  const r = correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--precio', '40.5', '--ahora', '2026-12-11 10:15', '--proyecto', p]);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /ya tocó tu stop/);
  for (const v of ['0', '-1']) {
    const e = correr('riesgo', ['revisar', '--simbolo', 'ZZAA', '--precio', v, '--ahora', '2026-12-11 10:15', '--proyecto', p]);
    assert.equal(e.code, 2, e.stdout + e.stderr);
    assert.match(e.stderr + e.stdout, /mayor que cero/);
  }
});
