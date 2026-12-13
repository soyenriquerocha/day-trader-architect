// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// ticket.mjs: cada negativa de enviar (sin ARQ_SI, sin riesgo, vencido, huella distinta, sin sello, sello viejo,
// usado, cantidad distinta, duplicada), envío a cuaderno, a Alpaca simulado con --offline, real sin cada interruptor,
// resultado (llenado, vencido, stop, objetivo, empate, tiempo), cerrar pata por pata, idempotencia, y que la huella
// sea la misma que calcula riesgo.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { huellaOrden, buscarSello, faltanParaReal, simularCuaderno, rNeto, ordenAlpaca, deAlpaca, salidaDeCierre, riesgoPctCuenta, ARCHIVO_PERMISO, PERMISO_SEG } from '../skills/ticket/scripts/ticket.mjs';
import { emitirPermiso, ARCHIVO_PERMISO as PERMISO_HOOK, PERMISO_SEG as SEG_HOOK } from '../scripts/puertas.mjs';
import { hashLimites, cargarLimites } from '../skills/ticket/scripts/apoyo.mjs';
import { huellaOrden as huellaDeRiesgo } from '../skills/riesgo/scripts/riesgo.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(RAIZ, 'skills', 'ticket', 'scripts', 'ticket.mjs');
const LIMITES = path.join(RAIZ, 'skills', 'tamano', 'scripts', 'fixtures', 'memoria', 'limites.json');
const SES = '2026-12-14';
const AHORA = `${SES} 10:30`; // 15:30 UTC en diciembre
const T = (hhmm) => new Date(`${SES}T${String(Number(hhmm.slice(0, 2)) + 5).padStart(2, '0')}:${hhmm.slice(3)}:00.000Z`).toISOString();

const escribir = (base, rel, obj) => {
  const r = path.join(base, rel);
  fs.mkdirSync(path.dirname(r), { recursive: true });
  fs.writeFileSync(r, typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2));
};
const jsonl = (xs) => xs.map((x) => JSON.stringify(x)).join('\n') + '\n';
const leer = (p, rel) => JSON.parse(fs.readFileSync(path.join(p, rel), 'utf8'));
const leerL = (p, rel) => { try { return fs.readFileSync(path.join(p, rel), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

// El hook puertas.mjs deja un permiso de un solo uso cuando ve la forma canónica de una orden; aquí hacemos de hook.
const ORDENES = new Set(['enviar', 'cerrar', 'cancelar']);
function correr(sub, p, extra = [], { si = true, ahora = AHORA, env = {}, permiso = true } = {}) {
  if (permiso && si && ORDENES.has(sub)) emitirPermiso(p, { sub, simbolo: 'ZZAA', llamada: `prueba-${sub}-${Math.random()}` });
  const e = { ...process.env, ...env };
  delete e.ARQ_SI; delete e.ALPACA_PAPER_TRADE; delete e.ALPACA_API_KEY; delete e.ALPACA_SECRET_KEY;
  if (si) e.ARQ_SI = '1';
  // El arnés de pruebas puede usar --ahora y --offline; sin esta variable ticket.mjs los rechaza.
  e.ARQ_PRUEBAS = '1';
  Object.assign(e, env);
  const r = spawnSync(process.execPath, [SCRIPT, sub, '--simbolo', 'ZZAA', '--proyecto', p, '--ahora', ahora, '--json', ...extra], { encoding: 'utf8', env: e });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* texto */ }
  return { codigo: r.status, json, stdout: r.stdout, stderr: r.stderr };
}

const ordenBase = (extra = {}) => ({ v: 1, sesion: SES, simbolo: 'ZZAA', lado: 'compra', cantidad: 48, tipo: 'limite', precio_limite: 41.4, precio_referencia: 41.4, vigencia: 'dia', stop: 40.94, objetivo: 42, destino: 'cuaderno', modo: 'papel', ...extra });

// Proyecto con límites, plan, orden y riesgo PASA vigente (vence 10:50) con la huella correcta.
function proyecto({ limites = null, orden = ordenBase(), riesgo = {}, sellos = [] } = {}) {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'tic-'));
  const l = limites || JSON.parse(fs.readFileSync(LIMITES, 'utf8'));
  escribir(p, 'memoria/limites.json', l);
  const hl = hashLimites(cargarLimites(p));
  escribir(p, `trabajo/${SES}-sesion/plan-ZZAA.json`, { v: 1, setup: 'rango-inicial', entrada: 41.35, stop: 40.94, objetivo: 42, plano_a: '15:45', tiempo_max_min: 120 });
  escribir(p, `trabajo/${SES}-sesion/orden-ZZAA.json`, orden);
  if (riesgo !== null) {
    escribir(p, `trabajo/${SES}-sesion/riesgo-ZZAA.json`, { v: 1, simbolo: 'ZZAA', fecha: SES, huella: huellaOrden(orden, SES, hl), veredicto: 'PASA', revisiones: [], vence_el: T('10:50'), limites_hash: hl, ...riesgo });
  }
  if (sellos.length) escribir(p, 'trabajo/estado/aprobaciones.jsonl', jsonl(sellos));
  return p;
}
const sello = (extra = {}) => ({ id: 's1', ts: T('10:28'), texto: 'sí ZZAA 48', tipo: 'compra', simbolo: 'ZZAA', cantidad: 48, real: false, sesion: SES, ...extra });
const ponerSellos = (p, xs) => escribir(p, 'trabajo/estado/aprobaciones.jsonl', jsonl(xs));

test('la huella es la misma fórmula que riesgo.mjs', () => {
  const o = ordenBase();
  assert.equal(huellaOrden(o, SES, 'abc'), huellaDeRiesgo(o, SES, 'abc'));
  assert.notEqual(huellaOrden(o, SES, 'abc'), huellaOrden({ ...o, cantidad: 49 }, SES, 'abc'));
  assert.equal(huellaOrden(o, SES, 'abc').length, 20);
});

test('--help 0; sin subcomando 2; subcomando raro 2; sin límites 2', () => {
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--help']).status, 0);
  assert.equal(spawnSync(process.execPath, [SCRIPT]).status, 2);
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'manda-todo']).status, 2);
  const vacio = fs.mkdtempSync(path.join(os.tmpdir(), 'tic-'));
  assert.equal(correr('mostrar', vacio).codigo, 2);
});

test('fuera de las pruebas: --ahora y --offline se rechazan, un riesgo de práctica no da ticket y el subcomando va primero', () => {
  const p = proyecto({ sellos: [sello()] });
  correr('mostrar', p, [], { si: false });
  for (const sub of ['enviar', 'cerrar', 'cancelar', 'resultado']) {
    const r = correr(sub, p, [], { env: { ARQ_PRUEBAS: '' } });
    assert.equal(r.codigo, 1, sub);
    assert.equal(r.json.motivo, 'opcion-de-prueba', sub);
  }
  assert.equal(leerL(p, 'trabajo/estado/operaciones.jsonl').length, 0);
  const sinFecha = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, ARQ_PRUEBAS: '', ARQ_SI: '' } });
  // Un riesgo marcado como simulado (o sin la marca) no sirve para un ticket con el reloj real.
  const q = proyecto({ riesgo: { simulado: true, vence_el: new Date(Date.now() + 10 * 60000).toISOString() } });
  const m = sinFecha(['mostrar', '--simbolo', 'ZZAA', '--proyecto', q, '--sesion', SES, '--json']);
  assert.equal(JSON.parse(m.stdout).motivo, 'riesgo-de-practica');
  assert.equal(sinFecha(['--simbolo', 'ZZAA', 'enviar', '--proyecto', q]).status, 2);
});

test('mostrar: ticket con MODO PAPEL y la frase exacta; sin PASA no hay ticket', () => {
  const p = proyecto();
  const r = correr('mostrar', p, [], { si: false });
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.ticket.frase_de_sello, 'sí ZZAA 48');
  assert.equal(r.json.ticket.estado, 'listo');
  const texto = spawnSync(process.execPath, [SCRIPT, 'mostrar', '--simbolo', 'ZZAA', '--proyecto', p, '--ahora', AHORA], { encoding: 'utf8', env: { ...process.env, ARQ_PRUEBAS: '1' } }).stdout;
  assert.match(texto, /MODO PAPEL/);
  assert.match(texto, /^sí ZZAA 48$/m);
  const np = proyecto({ riesgo: { veredicto: 'NO PASA' } });
  assert.equal(correr('mostrar', np).json.motivo, 'riesgo-no-pasa');
});

test('enviar: cada negativa falla cerrado y no escribe operaciones', () => {
  const casos = [
    ['sin-arq-si', () => proyecto({ sellos: [sello()] }), { si: false }],
    ['sin-riesgo', () => proyecto({ riesgo: null, sellos: [sello()] })],
    ['riesgo-vencido', () => proyecto({ riesgo: { vence_el: T('10:29') }, sellos: [sello()] })],
    ['huella-distinta', () => proyecto({ riesgo: { huella: '0'.repeat(20) }, sellos: [sello()] })],
    ['limites-cambiaron', () => proyecto({ riesgo: { limites_hash: 'otro' }, sellos: [sello()] })],
    ['sin-sello', () => proyecto()],
    ['sello-viejo', () => proyecto({ sellos: [sello({ ts: T('10:24') })] })],
    ['cantidad-distinta', () => proyecto({ sellos: [sello({ cantidad: 50 })] })],
    ['sello-real-en-papel', () => proyecto({ sellos: [sello({ real: true })] })],
  ];
  for (const [motivo, armar, opciones = {}] of casos) {
    const p = armar();
    if (!['sin-riesgo', 'riesgo-vencido', 'huella-distinta', 'limites-cambiaron'].includes(motivo)) assert.equal(correr('mostrar', p, [], { si: false }).codigo, 0, motivo);
    const r = correr('enviar', p, [], opciones);
    assert.equal(r.codigo, 1, motivo);
    assert.equal(r.json.motivo, motivo);
    assert.equal(leerL(p, 'trabajo/estado/operaciones.jsonl').length, 0, motivo);
  }
});

test('enviar: sello usado, orden cambiada después del ticket y duplicada', () => {
  const p = proyecto({ sellos: [sello()] });
  correr('mostrar', p, [], { si: false });
  escribir(p, 'trabajo/estado/operaciones.jsonl', jsonl([{ ts: T('10:00'), que: 'enviada', simbolo: 'ZZAB', huella: 'x', sello_id: 's1' }]));
  assert.equal(correr('enviar', p).json.motivo, 'sello-usado');

  const q = proyecto({ sellos: [sello()] });
  correr('mostrar', q, [], { si: false });
  const t = leer(q, `trabajo/${SES}-sesion/ticket-ZZAA.json`);
  escribir(q, `trabajo/${SES}-sesion/ticket-ZZAA.json`, { ...t, orden: { ...t.orden, destino: 'alpaca' } });
  assert.equal(correr('enviar', q).json.motivo, 'orden-cambio');

  const d = proyecto({ sellos: [sello(), sello({ id: 's2', ts: T('10:29') })] });
  correr('mostrar', d, [], { si: false });
  assert.equal(correr('enviar', d).codigo, 0);
  const otra = correr('enviar', d);
  assert.equal(otra.codigo, 1);
  assert.equal(otra.json.motivo, 'duplicada');
  assert.equal(correr('mostrar', d, [], { si: false }).json.motivo, 'duplicada');
});

test('enviar a cuaderno: anota, marca el sello usado y deja el ticket enviado', () => {
  const p = proyecto({ sellos: [sello()] });
  correr('mostrar', p, [], { si: false });
  const r = correr('enviar', p);
  assert.equal(r.codigo, 0, r.stdout);
  assert.equal(r.json.estado, 'enviado');
  const ops = leerL(p, 'trabajo/estado/operaciones.jsonl');
  assert.equal(ops.length, 1);
  assert.equal(ops[0].que, 'enviada');
  assert.equal(ops[0].sello_id, 's1');
  assert.equal(ops[0].modo, 'papel');
  assert.equal(leer(p, `trabajo/${SES}-sesion/ticket-ZZAA.json`).estado, 'enviado');
});

test('enviar a Alpaca con --offline: simulado, bracket, client_order_id = huella, host de práctica', () => {
  const p = proyecto({ orden: ordenBase({ destino: 'alpaca' }), sellos: [sello()] });
  correr('mostrar', p, [], { si: false });
  const r = correr('enviar', p, ['--offline']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.equal(r.json.broker.simulado, true);
  assert.equal(r.json.broker.host, 'paper-api.alpaca.markets');
  assert.equal(r.json.cuerpo.client_order_id, r.json.huella);
  assert.equal(r.json.cuerpo.order_class, 'bracket');
  assert.equal(r.json.cuerpo.side, 'buy');
  assert.equal(r.json.cuerpo.take_profit.limit_price, '42.00');
  assert.equal(r.json.cuerpo.stop_loss.stop_price, '40.94');
  assert.equal(ordenAlpaca(ordenBase({ tipo: 'mercado', precio_limite: null }), 'h').type, 'market');
});

test('enviar a mcp: deja el ticket sellado con autorización de 5 minutos', () => {
  const p = proyecto({ orden: ordenBase({ destino: 'mcp' }), sellos: [sello()] });
  correr('mostrar', p, [], { si: false });
  const r = correr('enviar', p);
  assert.equal(r.json.estado, 'sellado');
  assert.equal(r.json.autorizacion.cantidad, 48);
  assert.equal(Date.parse(r.json.autorizacion.vence_el) - Date.parse(T('10:30')), 5 * 60_000);
});

test('dinero real: falta cada interruptor por separado', () => {
  const ok = {
    limites: { paper: false, real: { confirmado_por_la_persona_el: '2026-12-01', operaciones_papel_minimas: 2 } },
    env: { ALPACA_PAPER_TRADE: 'false' },
    operaciones: [{ que: 'cerrada', modo: 'papel' }, { que: 'cerrada', modo: 'papel' }],
    sello: { real: true }, destino: 'alpaca',
  };
  assert.deepEqual(faltanParaReal(ok), []);
  const quitar = [
    (x) => { x.limites = { ...x.limites, paper: true }; },
    (x) => { x.limites = { ...x.limites, real: { ...x.limites.real, confirmado_por_la_persona_el: null } }; },
    (x) => { x.env = {}; },
    (x) => { x.operaciones = x.operaciones.slice(1); },
    (x) => { x.sello = { real: false }; },
    (x) => { x.destino = 'cuaderno'; },
  ];
  for (const q of quitar) {
    const x = structuredClone(ok);
    q(x);
    assert.equal(faltanParaReal(x).length, 1);
  }
  // De punta a punta: orden real con todo menos el .env → no pasa y no manda.
  const l = JSON.parse(fs.readFileSync(LIMITES, 'utf8'));
  l.paper = false;
  l.real.confirmado_por_la_persona_el = '2026-12-01';
  l.real.operaciones_papel_minimas = 0;
  const p = proyecto({ limites: l, orden: ordenBase({ destino: 'alpaca', modo: 'real' }), sellos: [sello({ real: true })] });
  const m = correr('mostrar', p, [], { si: false });
  assert.equal(m.json.ticket.frase_de_sello, 'sí REAL ZZAA 48');
  const r = correr('enviar', p, ['--offline']);
  assert.equal(r.json.motivo, 'real-sin-interruptores');
  assert.ok(r.json.faltan.some((f) => /ALPACA_PAPER_TRADE/.test(f)));
});

test('buscarSello: elige el más reciente libre y respeta tipo', () => {
  const ahora = Date.parse(T('10:30'));
  const s = buscarSello([sello(), sello({ id: 's2', ts: T('10:29') })], { tipo: 'compra', simbolo: 'ZZAA', cantidad: 48, real: false }, ahora, new Set());
  assert.equal(s.sello.id, 's2');
  assert.equal(buscarSello([sello()], { tipo: 'cierra', simbolo: 'ZZAA' }, ahora, new Set()).motivo, 'sin-sello');
});

// Velas de 10 minutos desde las 10:30 (envío a las 10:30).
const v = (hora, o, h, l, c) => ({ t: `${SES} ${hora}`, fecha: SES, hora, o, h, l, c, v: 1000 });
const ord = { tipo: 'limite', precio_limite: 41.4, stop: 40.94, objetivo: 42 };
const sim = (velas, extra = {}) => simularCuaderno({ velas, orden: ord, vela_min: 10, hora_salida: '15:45', tiempo_max_min: 120, ...extra });

test('resultado del cuaderno: llenado + objetivo, vencido, stop, empate, tiempo máximo y plano_a', () => {
  const obj = sim([v('10:30', 41.5, 41.55, 41.38, 41.45), v('10:40', 41.45, 42.05, 41.4, 42.0)]);
  assert.equal(obj.estado, 'cerrado');
  assert.equal(obj.llenado.precio, 41.4);
  assert.equal(obj.salida.motivo, 'objetivo');
  assert.equal(sim([v('10:30', 41.6, 41.7, 41.5, 41.6), v('10:40', 41.6, 41.8, 41.45, 41.7)]).estado, 'vencido');
  assert.equal(sim([v('10:30', 41.6, 41.7, 41.5, 41.6)]).estado, 'enviado');
  const stop = sim([v('10:30', 41.3, 41.4, 41.2, 41.3), v('10:40', 41.3, 41.3, 40.9, 41.0)]);
  assert.equal(stop.llenado.precio, 41.3);
  assert.equal(stop.salida.motivo, 'stop');
  assert.equal(stop.salida.precio, 40.94);
  const empate = sim([v('10:30', 41.4, 41.45, 41.35, 41.4), v('10:40', 41.4, 42.1, 40.9, 41.5)]);
  assert.equal(empate.salida.motivo, 'stop');
  const plano = [v('10:30', 41.4, 41.5, 41.3, 41.45)];
  for (let m = 640; m < 780; m += 10) plano.push(v(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, 41.5, 41.6, 41.4, 41.55));
  const tiempo = sim(plano);
  assert.equal(tiempo.salida.motivo, 'tiempo_max');
  assert.equal(tiempo.salida.hora, '12:30');
  const temprano = sim(plano, { hora_salida: '11:00' });
  assert.equal(temprano.salida.motivo, 'plano_a');
  assert.equal(rNeto(41.4, 42, 40.94).r, Number(((42 * 0.9997 - 41.4 * 1.0003) / 0.46).toFixed(2)));
});

test('resultado de punta a punta: cartera, operaciones, bitácora, idempotencia y cerrar pata por pata', () => {
  const p = proyecto({ sellos: [sello()] });
  escribir(p, `trabajo/${SES}-sesion/simulacion-ZZAA.json`, { v: 1, veredicto: 'sin-ventaja' });
  correr('mostrar', p, [], { si: false });
  assert.equal(correr('enviar', p).codigo, 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tic-velas-'));
  escribir(dir, 'barras-10min.json', { ZZAA: [
    { t: `${SES} 10:20`, o: 40, h: 40, l: 40, c: 40, v: 1 },
    { t: `${SES} 10:30`, o: 41.5, h: 41.55, l: 41.38, c: 41.45, v: 1 },
    { t: `${SES} 10:40`, o: 41.45, h: 41.6, l: 41.4, c: 41.5, v: 1 },
  ] });
  const r1 = correr('resultado', p, ['--offline', dir], { si: false, ahora: `${SES} 10:55` });
  assert.equal(r1.codigo, 0, r1.stdout + r1.stderr);
  assert.equal(r1.json.estado, 'lleno');
  const cartera = leer(p, 'trabajo/estado/cartera.json');
  assert.equal(cartera.posiciones.length, 1);
  assert.ok(cartera.efectivo < 8000);
  // Sin sello de cierre no cierra; con sello, cancela las dos patas una por una y cierra al precio dado.
  assert.equal(correr('cerrar', p, ['--precio', '41.8']).json.motivo, 'sin-sello');
  ponerSellos(p, [sello(), { id: 'c1', ts: T('10:56'), texto: 'sí cierra ZZAA', tipo: 'cierra', simbolo: 'ZZAA', cantidad: null, real: false, sesion: SES }]);
  const c = correr('cerrar', p, ['--precio', '41.8'], { ahora: `${SES} 10:57` });
  assert.equal(c.codigo, 0, c.stdout);
  assert.deepEqual(c.json.canceladas.map((x) => x.pata), ['objetivo', 'stop']);
  assert.equal(c.json.cerrada.motivo_salida, 'cierre-manual');
  // El veredicto del simulador sale de simulacion-<SIM>.json (para que evolucionar compare).
  assert.equal(c.json.cerrada.veredicto_sim, 'sin-ventaja');
  // La pérdida o ganancia cuenta para la sesión de la orden, no para el día en que se registró.
  assert.equal(c.json.cerrada.sesion, SES);
  assert.match(c.json.bitacora, /^- 2026-12-14 · ZZAA · rango-inicial · 48 acc · entrada 41.40 · stop 40.94 · salida 41.80 \(cierre-manual\) · \+0\.\dR · papel/);
  const antes = leerL(p, 'trabajo/estado/operaciones.jsonl').length;
  const otra = correr('resultado', p, ['--offline', dir], { si: false, ahora: `${SES} 11:30` });
  assert.equal(otra.json.ya_registrado, true);
  assert.equal(leerL(p, 'trabajo/estado/operaciones.jsonl').length, antes);
  assert.equal(leer(p, 'trabajo/estado/cartera.json').posiciones.length, 0);
});

test('cerrar en Alpaca con --offline cancela cada pata por su id antes de cerrar la posición', () => {
  const p = proyecto({ orden: ordenBase({ destino: 'alpaca' }), sellos: [sello()] });
  correr('mostrar', p, [], { si: false });
  correr('enviar', p, ['--offline']);
  const t = leer(p, `trabajo/${SES}-sesion/ticket-ZZAA.json`);
  escribir(p, `trabajo/${SES}-sesion/ticket-ZZAA.json`, { ...t, estado: 'lleno' });
  ponerSellos(p, [sello(), { id: 'c1', ts: T('10:31'), tipo: 'cierra', simbolo: 'ZZAA', texto: 'sí cierra ZZAA' }]);
  const r = correr('cerrar', p, ['--offline'], { ahora: `${SES} 10:32` });
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  assert.deepEqual(r.json.canceladas.map((x) => x.id), ['ejemplo-pata-objetivo', 'ejemplo-pata-stop']);
});

test('cancelar: con sello deja el ticket cancelado; deAlpaca traduce estados', () => {
  const p = proyecto({ sellos: [sello()] });
  correr('mostrar', p, [], { si: false });
  correr('enviar', p);
  ponerSellos(p, [sello(), { id: 'k1', ts: T('10:31'), tipo: 'cancela', simbolo: 'ZZAA', texto: 'sí cancela ZZAA' }]);
  const r = correr('cancelar', p, [], { ahora: `${SES} 10:32` });
  assert.equal(r.json.estado, 'cancelado');
  assert.equal(deAlpaca({ status: 'new' }).estado, 'enviado');
  assert.equal(deAlpaca({ status: 'expired', filled_qty: '0' }).estado, 'vencido');
  const lleno = deAlpaca({ status: 'filled', filled_avg_price: '41.38', filled_at: '2026-12-14T15:12:00Z', legs: [{ type: 'stop', status: 'filled', filled_avg_price: '40.90', filled_at: '2026-12-14T16:00:00Z' }] });
  assert.equal(lleno.estado, 'cerrado');
  assert.equal(lleno.salida.motivo, 'stop');
  const b = spawnSync(process.execPath, [SCRIPT, 'bitacora', '--proyecto', p, '--n', '5', '--json'], { encoding: 'utf8' });
  assert.equal(JSON.parse(b.stdout).lineas.length, 2);
});

test('permiso del hook: sin él, de otro subcomando o vencido no sale nada; se usa una sola vez', () => {
  assert.equal(ARCHIVO_PERMISO, PERMISO_HOOK);
  assert.equal(PERMISO_SEG, SEG_HOOK);
  const p = proyecto({ sellos: [sello()] });
  correr('mostrar', p, [], { si: false });
  assert.equal(correr('enviar', p, [], { permiso: false }).json.motivo, 'sin-permiso-del-hook');
  emitirPermiso(p, { sub: 'cancelar', simbolo: 'ZZAA', llamada: 'x1' });
  assert.equal(correr('enviar', p, [], { permiso: false }).json.motivo, 'permiso-no-coincide');
  emitirPermiso(p, { sub: 'enviar', simbolo: 'ZZAA', llamada: 'x2' }, new Date(Date.now() - (PERMISO_SEG + 5) * 1000));
  assert.equal(correr('enviar', p, [], { permiso: false }).json.motivo, 'permiso-no-coincide');
  assert.equal(leerL(p, 'trabajo/estado/operaciones.jsonl').length, 0);
  emitirPermiso(p, { sub: 'enviar', simbolo: 'ZZAA', llamada: 'x3' });
  assert.equal(correr('enviar', p, [], { permiso: false }).json.estado, 'enviado');
  assert.equal(fs.existsSync(path.join(p, 'trabajo', 'estado', ARCHIVO_PERMISO)), false);
});

test('broker por MCP: enviar anota «enviada» al sellar y resultado --llenado/--salida registra llenado y cierre', () => {
  const p = proyecto({ orden: ordenBase({ destino: 'mcp' }), sellos: [sello()] });
  correr('mostrar', p, [], { si: false });
  const e = correr('enviar', p);
  assert.equal(e.json.estado, 'sellado', e.stdout);
  const ops = leerL(p, 'trabajo/estado/operaciones.jsonl');
  assert.equal(ops.length, 1);
  assert.equal(ops[0].que, 'enviada');
  assert.equal(ops[0].destino, 'mcp');
  assert.equal(correr('resultado', p, [], { si: false }).json.motivo, 'falta-llenado');
  const ll = correr('resultado', p, ['--llenado', '41.38'], { si: false, ahora: `${SES} 10:40` });
  assert.equal(ll.json.estado, 'lleno', ll.stdout + ll.stderr);
  assert.equal(leer(p, 'trabajo/estado/cartera.json').posiciones.length, 1);
  assert.equal(correr('resultado', p, ['--llenado', '41.5'], { si: false }).codigo, 2);
  assert.equal(correr('resultado', p, ['--salida', '41.9', '--motivo', 'adivinado'], { si: false }).codigo, 2);
  const ci = correr('resultado', p, ['--salida', '40.94', '--motivo', 'stop'], { si: false, ahora: `${SES} 11:10` });
  assert.equal(ci.json.estado, 'cerrado', ci.stdout + ci.stderr);
  assert.equal(ci.json.cerrada.motivo_salida, 'stop');
  assert.ok(ci.json.cerrada.r < 0);
  assert.deepEqual(leerL(p, 'trabajo/estado/operaciones.jsonl').map((o) => o.que), ['enviada', 'llena', 'cerrada']);
  assert.equal(leer(p, 'trabajo/estado/cartera.json').posiciones.length, 0);
  // En el cuaderno esas opciones no existen: el resultado lo deciden las velas.
  const q = proyecto({ sellos: [sello()] });
  correr('mostrar', q, [], { si: false });
  correr('enviar', q);
  assert.equal(correr('resultado', q, ['--llenado', '41.4'], { si: false }).codigo, 2);
});

test('Alpaca: tras «sí cierra», resultado lee la orden de venta y registra «cerrada» por cierre manual', () => {
  const p = proyecto({ orden: ordenBase({ destino: 'alpaca' }), sellos: [sello()] });
  correr('mostrar', p, [], { si: false });
  correr('enviar', p, ['--offline']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tic-alp-'));
  // La orden original: llena, con sus dos patas canceladas por el cierre manual.
  escribir(dir, 'alpaca-orden.json', { id: 'o1', symbol: 'ZZAA', status: 'filled', filled_qty: '48', filled_avg_price: '41.38', filled_at: `${SES}T15:31:00Z`, legs: [{ id: 'l1', type: 'limit', status: 'canceled' }, { id: 'l2', type: 'stop', status: 'canceled' }] });
  escribir(dir, 'alpaca-abiertas.json', []);
  escribir(dir, 'alpaca-cierre.json', { id: 'v1', symbol: 'ZZAA', side: 'sell', status: 'filled', filled_qty: '48', filled_avg_price: '41.62', filled_at: `${SES}T15:45:00Z` });
  const r1 = correr('resultado', p, ['--offline', dir], { si: false, ahora: `${SES} 10:35` });
  assert.equal(r1.json.estado, 'lleno', r1.stdout + r1.stderr);
  ponerSellos(p, [sello(), { id: 'c1', ts: T('10:40'), tipo: 'cierra', simbolo: 'ZZAA', texto: 'sí cierra ZZAA' }]);
  const c = correr('cerrar', p, ['--offline', dir], { ahora: `${SES} 10:41` });
  assert.equal(c.codigo, 0, c.stdout + c.stderr);
  assert.ok(leer(p, `trabajo/${SES}-sesion/ticket-ZZAA.json`).broker.cierre_id);
  const r2 = correr('resultado', p, ['--offline', dir], { si: false, ahora: `${SES} 10:50` });
  assert.equal(r2.json.estado, 'cerrado', r2.stdout + r2.stderr);
  assert.equal(r2.json.cerrada.motivo_salida, 'cierre-manual');
  assert.equal(r2.json.cerrada.salida, 41.62);
  assert.equal(leer(p, 'trabajo/estado/cartera.json').posiciones.length, 0);
  assert.equal(salidaDeCierre({ status: 'new' }), null);
});

test('el % de la cuenta en riesgo del ticket es el mismo que imprime tamano', () => {
  // 30 acciones × (41.35 − 40.70) = 19.50 USD sobre 10,000: tamano dice 0.20 %, y el ticket también.
  assert.equal(riesgoPctCuenta({}, 19.5, 10000).toFixed(2), '0.20');
  assert.equal(riesgoPctCuenta({ riesgo_pct_cuenta: 0.195 }, 19.5, 10000), 0.195);
  const l = JSON.parse(fs.readFileSync(LIMITES, 'utf8'));
  const p = proyecto({ limites: { ...l, cuenta: { ...l.cuenta, capital: 10000 } }, orden: ordenBase({ cantidad: 30, precio_limite: 41.35, precio_referencia: 41.35, stop: 40.7, objetivo: 42.26 }) });
  const texto = spawnSync(process.execPath, [SCRIPT, 'mostrar', '--simbolo', 'ZZAA', '--proyecto', p, '--ahora', AHORA], { encoding: 'utf8', env: { ...process.env, ARQ_PRUEBAS: '1' } }).stdout;
  assert.match(texto, /riesgo al stop 19\.50 USD \(0\.20 % de la cuenta\)/);
});
