// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// Pruebas de escaner: indicadores contra valores a mano, cada regla con un caso que cumple y uno que no, filtros,
// rango inicial, horarios, feriado, --offline completo y --csv. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { correr, proyectoTemporal, escribir, leer, sesion, script, RAIZ } from './apoyo/correr-a.mjs';

const A = await import(path.join(RAIZ, 'skills', 'escaner', 'scripts', 'apoyo.mjs'));
const { evaluarDiario, evaluarApertura } = await import(script('escaner'));

// Velas diarias de prueba: n sesiones con cierre c(i), rango fijo y volumen fijo.
function serie(n, c, { rango = 0.5, v = 1e6 } = {}) {
  return Array.from({ length: n }, (_, i) => {
    const cierre = c(i);
    const abre = i ? c(i - 1) : cierre;
    return { fecha: `2026-10-${String(i + 1).padStart(2, '0')}`, hora: '00:00', o: abre, h: Math.max(abre, cierre) + rango / 2, l: Math.min(abre, cierre) - rango / 2, c: cierre, v };
  });
}

test('indicadores contra valores calculados a mano', () => {
  assert.equal(A.mediana([3, 1, 2]), 2);
  assert.equal(A.mediana([4, 1, 3, 2]), 2.5);
  assert.equal(A.sma([1, 2, 3, 4, 5], 3), 4);
  assert.ok(Number.isNaN(A.sma([1, 2], 3)));
  const b = [{ h: 10, l: 9, c: 9.5 }, { h: 11, l: 9.8, c: 10.5 }, { h: 10.6, l: 10, c: 10.2 }];
  // TR: 1, max(1.2, |11-9.5|=1.5, |9.8-9.5|=0.3)=1.5, max(0.6, 0.1, 0.5)=0.6 → media 1.0333…
  assert.ok(Math.abs(A.atr(b, 14) - (1 + 1.5 + 0.6) / 3) < 1e-12);
  assert.ok(Math.abs(A.atr(b, 2) - (1.5 + 0.6) / 2) < 1e-12);
  assert.equal(A.percentil([1, 2, 3, 4, 5], 50), 3);
  assert.equal(A.centavoAbajo(41.349), 41.34);
  assert.equal(A.centavoAbajo(41.35), 41.35);
});

test('maximo-de-mes: cumple y no cumple', () => {
  const v = serie(30, () => 20);
  v.push({ fecha: '2026-11-01', hora: '00:00', o: 20.1, h: 21.0, l: 20.0, c: 20.9, v: 1.2e6 });
  const r = evaluarDiario(v);
  assert.equal(r.ok, true);
  assert.equal(r.setup, 'maximo-de-mes');
  assert.equal(r.nivel, 21.0);
  // Mismo día pero cerrando abajo de su rango: rompió y lo devolvió.
  const v2 = [...v.slice(0, -1), { fecha: '2026-11-01', hora: '00:00', o: 20.1, h: 21.4, l: 20.0, c: 20.4, v: 1.2e6 }];
  assert.ok(!evaluarDiario(v2).reglas?.includes('maximo-de-mes'));
});

test('pausa-tras-impulso: cumple y no cumple', () => {
  const cierres = [...Array(22).fill(20), 20.5, 21.5, 22.5, 23.5, 24.5, 24.6, 24.6, 24.6, 24.65, 24.6];
  const v = cierres.map((c, i) => ({ fecha: `d${String(i).padStart(2, '0')}`, hora: '00:00', o: i ? cierres[i - 1] : c, h: Math.max(c, i ? cierres[i - 1] : c) + 0.15, l: Math.min(c, i ? cierres[i - 1] : c) - 0.15, c, v: 1e6 }));
  const r = evaluarDiario(v);
  assert.ok(r.reglas.includes('pausa-tras-impulso'), JSON.stringify(r));
  // Sin impulso: todo plano.
  assert.equal(evaluarDiario(serie(32, () => 20)).ok, false);
});

test('rebote-en-media: cumple y no cumple', () => {
  const v = serie(31, (i) => 20 + i * 0.1, { rango: 0.4 });
  const m21 = A.media(v.slice(-21).map((b) => b.c));
  // Hoy: baja a tocar la media y cierra arriba de su apertura.
  v.push({ fecha: 'hoy', hora: '00:00', o: m21 + 0.15, h: m21 + 0.6, l: m21 + 0.05, c: m21 + 0.5, v: 1e6 });
  const r = evaluarDiario(v);
  assert.ok(r.reglas?.includes('rebote-en-media'), JSON.stringify(r));
  // Mismo toque pero cerrando abajo de su apertura.
  v[v.length - 1] = { ...v.at(-1), c: m21 + 0.1, o: m21 + 0.4 };
  assert.ok(!evaluarDiario(v).reglas?.includes('rebote-en-media'));
});

test('hueco-con-volumen: cumple y no cumple', () => {
  const v = serie(30, (i) => 40 - i * 0.05);
  const previo = v.at(-1).c;
  v.push({ fecha: 'hoy', hora: '00:00', o: previo + 1.2, h: previo + 1.5, l: previo + 1.1, c: previo + 1.4, v: 2.5e6 });
  const r = evaluarDiario(v);
  assert.ok(r.reglas.includes('hueco-con-volumen'), JSON.stringify(r));
  // Mismo hueco, volumen normal.
  v[v.length - 1] = { ...v.at(-1), v: 1.1e6 };
  assert.ok(!evaluarDiario(v).reglas?.includes('hueco-con-volumen'));
});

test('filtros de precio y de volumen', () => {
  const barata = serie(30, () => 5);
  barata.push({ fecha: 'hoy', hora: '00:00', o: 5, h: 6, l: 5, c: 5.9, v: 1e6 });
  assert.match(evaluarDiario(barata).motivo, /precio/);
  const muerta = serie(30, () => 20);
  muerta.push({ fecha: 'hoy', hora: '00:00', o: 20, h: 21, l: 20, c: 20.9, v: 3e5 });
  assert.match(evaluarDiario(muerta).motivo, /volumen/);
  assert.match(evaluarDiario(serie(10, () => 20)).motivo, /velas diarias/);
});

function intradia(cierres, { alto, bajo, volRuptura = 2e5, i = 3 }) {
  return cierres.map((c, k) => {
    const hora = A.aHora(570 + k * 10);
    const o = k ? cierres[k - 1] : c;
    const b = { fecha: '2026-12-11', hora, o, h: Math.max(o, c) + 0.02, l: Math.min(o, c) - 0.02, c, v: 1e5 };
    if (k === 0) { b.h = alto; b.l = bajo; }
    if (k === i) b.v = volRuptura;
    return b;
  });
}

test('rango inicial: ruptura, sin volumen, rango inválido y hora de la primera señal', () => {
  const velas = intradia([50.2, 50.1, 50.3, 50.8, 50.9], { alto: 50.5, bajo: 50.0 });
  const r = evaluarApertura(velas, { vela: 10, ahoraMin: A.aMin('10:45') });
  assert.equal(r.ok, true);
  assert.equal(r.hora_senal, '10:10');
  assert.equal(r.nivel, 50.5);
  // La misma vela sin volumen no cuenta.
  assert.equal(evaluarApertura(intradia([50.2, 50.1, 50.3, 50.8], { alto: 50.5, bajo: 50.0, volRuptura: 1e5 }), { vela: 10, ahoraMin: A.aMin('10:45') }).ok, false);
  // Rango de 0.1 %: ruido.
  const chico = evaluarApertura(intradia([50.02, 50.01, 50.03, 50.8], { alto: 50.04, bajo: 50.0 }), { vela: 10, ahoraMin: A.aMin('10:45') });
  assert.match(chico.motivo, /rango de/);
  // A las 10:05 la vela de 10:00 todavía no cierra.
  assert.equal(evaluarApertura(velas, { vela: 10, ahoraMin: A.aMin('10:05') }).ok, false);
});

test('--offline diario completo escribe lista.json con las cuatro reglas', () => {
  const p = proyectoTemporal();
  const r = correr('escaner', ['diario', '--offline', '--ahora', '2026-12-11 16:30', '--proyecto', p, '--json']);
  assert.equal(r.code, 0, r.stderr);
  const lista = leer(p, sesion('lista.json'));
  assert.equal(lista.fuente, 'ejemplo');
  assert.equal(lista.revisados, 5);
  const setups = new Set(lista.candidatos.map((c) => c.setup));
  for (const s of ['maximo-de-mes', 'pausa-tras-impulso', 'rebote-en-media', 'hueco-con-volumen']) assert.ok(setups.has(s), s);
  assert.ok(!lista.candidatos.some((c) => c.simbolo === 'ZZAE'), 'ZZAE cuesta menos de 8 USD');
  assert.ok(lista.candidatos.every((c, i, xs) => i === 0 || xs[i - 1].vol_rel >= c.vol_rel), 'ordenado por volumen relativo');
});

test('--offline apertura: horarios, día corto y feriado', () => {
  const p = proyectoTemporal();
  const ok = correr('escaner', ['apertura', '--offline', '--ahora', '2026-12-11 10:45', '--proyecto', p, '--json']);
  assert.equal(ok.code, 0, ok.stderr);
  assert.deepEqual(ok.json.candidatos.map((c) => c.simbolo).sort(), ['ZZAA', 'ZZAC']);
  assert.match(ok.json.descartes.find((d) => d.simbolo === 'ZZAE').motivo, /rango de/);
  const temprano = correr('escaner', ['apertura', '--offline', '--ahora', '2026-12-11 10:05', '--proyecto', p]);
  assert.equal(temprano.code, 1);
  assert.match(temprano.stdout, /10:10/);
  const tarde = correr('escaner', ['apertura', '--offline', '--ahora', '2026-12-11 12:00', '--proyecto', p]);
  assert.equal(tarde.code, 1);
  assert.match(tarde.stdout, /ventana/);
  const feriado = correr('escaner', ['apertura', '--offline', '--ahora', '2026-12-25 10:30', '--proyecto', p]);
  assert.equal(feriado.code, 1);
  assert.match(feriado.stdout, /hoy no hay mercado/i);
  // Día de cierre corto (Nochebuena): hay sesión. Con una carpeta de datos dada, las fechas no se recorren: sin
  // velas de ese día, todo falla y no hay candidatos.
  const carpeta = path.join(RAIZ, 'skills', 'escaner', 'scripts', 'fixtures');
  const corto = correr('escaner', ['apertura', '--offline', carpeta, '--ahora', '2026-12-24 10:30', '--proyecto', p, '--json']);
  assert.equal(corto.code, 1);
  assert.equal(corto.json.fallidos.length, 5);
  // Con las fixtures de la skill, las fechas de ejemplo se recorren a la sesión pedida y la demo corre.
  const movido = correr('escaner', ['apertura', '--offline', '--ahora', '2026-12-24 10:30', '--proyecto', p, '--json']);
  assert.equal(movido.code, 0, movido.stderr);
  assert.deepEqual(movido.json.candidatos.map((c) => c.simbolo).sort(), ['ZZAA', 'ZZAC']);
});

test('--csv con encabezados en inglés', () => {
  const p = proyectoTemporal();
  const filas = ['time,open,high,low,close,volume'];
  const dias = A.sesionesAntes('2026-12-11', 30, A.cargarCalendario(path.join(RAIZ, 'skills', 'escaner', 'scripts')));
  dias.forEach((f) => filas.push(`${f},20,20.25,19.75,20,1000000`));
  filas.push('2026-12-11,20.1,21,20,20.9,1200000');
  const csv = escribir(p, 'mis-velas.csv', filas.join('\n'));
  const r = correr('escaner', ['diario', '--csv', csv, '--simbolos', 'ZZAA', '--ahora', '2026-12-11 16:30', '--proyecto', p, '--json', '--no-escribir']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.json.fuente, 'csv');
  assert.equal(r.json.candidatos[0].setup, 'maximo-de-mes');
  assert.ok(!fs.existsSync(path.join(p, sesion('lista.json'))), '--no-escribir');
});

test('universo de mercado: filtra bolsas, símbolos y operables', () => {
  const p = proyectoTemporal();
  const r = correr('escaner', ['universo', '--universo', 'mercado', '--offline', '--proyecto', p, '--json']);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(r.json.simbolos, ['ZZAA', 'ZZAB', 'ZZAC', 'ZZAD', 'ZZAE']);
  assert.ok(fs.existsSync(path.join(p, 'trabajo/estado/universo.json')));
});

test('ayuda y errores de uso', () => {
  assert.equal(correr('escaner', ['--help']).code, 0);
  assert.equal(correr('escaner', ['inventado']).code, 2);
  assert.equal(correr('escaner', ['apertura', '--vela', '7', '--offline', '--ahora', '2026-12-11 10:45']).code, 2);
  assert.equal(correr('escaner', ['diario', '--ahora', 'ayer']).code, 2);
  // --top menor que 1 es error de uso, no «nada cumple».
  for (const top of ['-3', '0', '1.5']) assert.equal(correr('escaner', ['apertura', '--top', top, '--offline', '--ahora', '2026-12-11 10:45']).code, 2, top);
});
