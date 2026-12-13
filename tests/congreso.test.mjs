// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// divulgaciones.mjs (skill congreso): lector ZIP con un zip armado aquí (deflateRawSync y sin comprimir), XML solo de
// avisos de operaciones, deduplicación y primera vez de 21 días, enero mira el año anterior, validar (días, tardía,
// toca tu lista, errores), nombres de archivo sin nombres de persona y tope de 15 documentos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { leerZip, leerIndice, filtrarNuevos, validarDoc, fechaIndice, NOMBRE_ARCHIVO, MAX_DOCS, AVISO_RETRASO } from '../skills/congreso/scripts/divulgaciones.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(RAIZ, 'skills', 'congreso', 'scripts', 'divulgaciones.mjs');

// ZIP mínimo armado aquí: método 8 (deflate) o 0 (sin comprimir). El CRC no lo revisa el lector; va en cero.
function zip(entradas) {
  const locales = [], centrales = [];
  let off = 0;
  for (const [nombre, datos, metodo = 8] of entradas) {
    const n = Buffer.from(nombre);
    const cuerpo = metodo === 8 ? zlib.deflateRawSync(datos) : datos;
    const L = Buffer.alloc(30); L.writeUInt32LE(0x04034b50, 0); L.writeUInt16LE(metodo, 8); L.writeUInt32LE(cuerpo.length, 18); L.writeUInt32LE(datos.length, 22); L.writeUInt16LE(n.length, 26);
    const C = Buffer.alloc(46); C.writeUInt32LE(0x02014b50, 0); C.writeUInt16LE(metodo, 10); C.writeUInt32LE(cuerpo.length, 20); C.writeUInt32LE(datos.length, 24); C.writeUInt16LE(n.length, 28); C.writeUInt32LE(off, 42);
    locales.push(L, n, cuerpo); centrales.push(C, n);
    off += 30 + n.length + cuerpo.length;
  }
  const cd = Buffer.concat(centrales);
  const E = Buffer.alloc(22); E.writeUInt32LE(0x06054b50, 0); E.writeUInt16LE(entradas.length, 8); E.writeUInt16LE(entradas.length, 10); E.writeUInt32LE(cd.length, 12); E.writeUInt32LE(off, 16);
  return Buffer.concat([...locales, cd, E]);
}
const miembro = (tipo, fecha, doc, letra = 'A') => `<Member><Prefix></Prefix><Last>Prueba</Last><First>Registro ${letra}</First><Suffix></Suffix><FilingType>${tipo}</FilingType><StateDst>ZZ01</StateDst><Year>${fecha.slice(-4)}</Year><FilingDate>${fecha}</FilingDate><DocID>${doc}</DocID></Member>`;
const xml = (ms) => `<?xml version="1.0"?><FinancialDisclosure>${ms.join('')}</FinancialDisclosure>`;

test('lector ZIP: abre entradas comprimidas y sin comprimir; rechaza lo que no es ZIP', () => {
  const z = leerZip(zip([['a.txt', Buffer.from('hola hola hola hola')], ['b.xml', Buffer.from('<x>1</x>'), 0]]));
  assert.equal(z['a.txt'].toString(), 'hola hola hola hola');
  assert.equal(z['b.xml'].toString(), '<x>1</x>');
  assert.throws(() => leerZip(Buffer.from('no soy un zip, soy texto plano de prueba')));
});

test('XML: solo avisos periódicos de operaciones (tipo P), fechas a AAAA-MM-DD, más nuevos primero', () => {
  const a = leerIndice(xml([miembro('P', '11/3/2026', '20269001'), miembro('O', '11/4/2026', '10069001'), miembro('P', '12/1/2026', '20269002', 'B')]));
  assert.deepEqual(a.map((x) => x.doc), ['20269002', '20269001']);
  assert.equal(a[1].fecha_aviso, '2026-11-03');
  assert.equal(a[0].nombre, 'Registro B Prueba');
  assert.equal(fechaIndice('1/9/2027'), '2027-01-09');
});

test('nuevos: quita vistos; la primera vez solo últimos 21 días; filtro por nombre sin acentos', () => {
  const avisos = [{ doc: '1', fecha_aviso: '2026-12-10', nombre: 'Registro Ána' }, { doc: '2', fecha_aviso: '2026-11-15', nombre: 'Registro Beto' }, { doc: '3', fecha_aviso: '2026-12-01', nombre: 'Registro Beto' }];
  assert.deepEqual(filtrarNuevos(avisos, { primeraVez: true, hoy: '2026-12-12' }).map((x) => x.doc), ['1', '3']);
  assert.deepEqual(filtrarNuevos(avisos, { vistos: ['1'], primeraVez: false, hoy: '2026-12-12' }).map((x) => x.doc), ['2', '3']);
  assert.deepEqual(filtrarNuevos(avisos, { primeraVez: false, hoy: '2026-12-12', nombre: 'ana' }).map((x) => x.doc), ['1']);
});

const correr = (p, args) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args, '--proyecto', p], { encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* texto */ }
  return { codigo: r.status, json, stdout: r.stdout, stderr: r.stderr };
};
const tmp = (p = 'con-') => fs.mkdtempSync(path.join(os.tmpdir(), p));

test('nuevas de punta a punta: deduplica en la segunda corrida y en enero mira también el año anterior', () => {
  const dir = tmp('con-fix-');
  fs.writeFileSync(path.join(dir, '2026FD.zip'), zip([['2026FD.xml', Buffer.from(xml([miembro('P', '12/28/2026', '20269101'), miembro('P', '12/30/2026', '20269102')]))]]));
  fs.writeFileSync(path.join(dir, '2027FD.zip'), zip([['2027FD.xml', Buffer.from(xml([miembro('P', '1/4/2027', '20279001')]))]]));
  const p = tmp();
  const r = correr(p, ['nuevas', '--offline', dir, '--ahora', '2027-01-05 09:00', '--json']);
  assert.equal(r.codigo, 0, r.stderr);
  assert.deepEqual(r.json.anios, [2026, 2027]);
  assert.deepEqual(r.json.nuevas.map((x) => x.doc), ['20279001', '20269102', '20269101']);
  assert.equal(r.json.aviso, AVISO_RETRASO);
  const url = new URL(r.json.nuevas[0].url_pdf);
  assert.equal(url.host, 'disclosures-clerk.house.gov');
  assert.match(url.pathname, /\/ptr-pdfs\/2027\/20279001\.pdf$/);
  const otra = correr(p, ['nuevas', '--offline', dir, '--ahora', '2027-01-05 10:00', '--json']);
  assert.equal(otra.codigo, 1);
  assert.equal(otra.json.nuevas.length, 0);
  const febrero = correr(tmp(), ['nuevas', '--offline', dir, '--ahora', '2027-02-05 09:00', '--json']);
  assert.deepEqual(febrero.json.anios, [2027]);
});

test('nuevas: la primera vez da por visto todo el índice; la segunda no saca avisos viejos (tampoco tras --nombre)', () => {
  const dir = tmp('con-fix-');
  // Uno dentro de la ventana de la primera vez y dos de meses atrás.
  fs.writeFileSync(path.join(dir, '2026FD.zip'), zip([['2026FD.xml', Buffer.from(xml([miembro('P', '3/2/2026', '20260301'), miembro('P', '10/14/2026', '20261014'), miembro('P', '12/1/2026', '20261201')]))]]));
  for (const extra of [[], ['--nombre', 'nadie-con-este-nombre']]) {
    const p = tmp();
    const r1 = correr(p, ['nuevas', '--offline', dir, '--ahora', '2026-12-05 09:00', '--json', ...extra]);
    assert.equal(r1.json.primera_vez, true);
    const r2 = correr(p, ['nuevas', '--offline', dir, '--ahora', '2026-12-06 09:00', '--json']);
    assert.equal(r2.json.primera_vez, false, extra.join(' '));
    assert.deepEqual(r2.json.nuevas, [], extra.join(' '));
  }
  // Un aviso que llega después sí sale como nuevo.
  const p = tmp();
  correr(p, ['nuevas', '--offline', dir, '--ahora', '2026-12-05 09:00', '--json']);
  fs.writeFileSync(path.join(dir, '2026FD.zip'), zip([['2026FD.xml', Buffer.from(xml([miembro('P', '3/2/2026', '20260301'), miembro('P', '10/14/2026', '20261014'), miembro('P', '12/1/2026', '20261201'), miembro('P', '12/7/2026', '20261207')]))]]));
  assert.deepEqual(correr(p, ['nuevas', '--offline', dir, '--ahora', '2026-12-08 09:00', '--json']).json.nuevas.map((x) => x.doc), ['20261207']);
});

test('bajar: guarda doc-<número>.pdf (sin nombres de persona) y frena más de 15', () => {
  const p = tmp();
  const r = correr(p, ['bajar', '--doc', '20260043,20260044', '--offline', '--sesion', '2026-12-12', '--json']);
  assert.equal(r.codigo, 0, r.stderr);
  const carpeta = path.join(p, 'trabajo', '2026-12-12-congreso');
  const archivos = fs.readdirSync(carpeta);
  assert.deepEqual(archivos.sort(), ['doc-20260043.pdf', 'doc-20260044.pdf']);
  assert.ok(archivos.every((n) => NOMBRE_ARCHIVO.test(n)));
  assert.ok(fs.readFileSync(path.join(carpeta, archivos[0])).subarray(0, 4).toString() === '%PDF');
  const muchos = Array.from({ length: MAX_DOCS + 1 }, (_, i) => String(20260100 + i)).join(',');
  assert.equal(correr(p, ['bajar', '--doc', muchos, '--offline']).codigo, 2);
  assert.equal(correr(p, ['bajar', '--doc', 'nombre-de-alguien', '--offline']).codigo, 2);
  assert.equal(correr(p, ['bajar', '--doc', '20269999', '--offline', '--json']).codigo, 1);
  // Nada en el código ni en las fixtures de la skill trae un nombre de archivo con letras de persona.
  const fix = path.join(RAIZ, 'skills', 'congreso', 'scripts', 'fixtures', 'ptr');
  assert.ok(fs.readdirSync(fix).every((n) => /^\d+\.pdf$/.test(n)));
});

const fila = (extra = {}) => ({ quien: 'conyuge', activo: 'Zeta Zafiro Corp - acciones comunes', simbolo: 'ZZAC', tipo: 'compra', fecha_operacion: '2026-10-09', fecha_aviso: '2026-11-27', monto_min: 1001, monto_max: 15000, es_opcion: false, notas: '', ...extra });

test('validarDoc: días hasta divulgar, tardía pasados 45, toca tu lista y errores de esquema', () => {
  const { errores, doc } = validarDoc({ doc: '20260043', fecha_aviso: '2026-11-27', filas: [fila(), fila({ simbolo: 'ZZAB', fecha_operacion: '2026-10-21' })] }, { lista: new Set(['ZZAC']) });
  assert.deepEqual(errores, []);
  assert.equal(doc.filas[0].dias_hasta_divulgar, 49);
  assert.equal(doc.filas[0].tardia, true);
  assert.equal(doc.filas[0].toca_tu_lista, true);
  assert.equal(doc.filas[1].dias_hasta_divulgar, 37);
  assert.equal(doc.filas[1].tardia, false);
  assert.equal(doc.filas[1].toca_tu_lista, false);
  const mal = validarDoc({ doc: 'x', filas: [fila({ quien: 'primo', tipo: 'regalo', monto_min: 50000, monto_max: 15000, fecha_operacion: '9/10/2026', es_opcion: 'no' })] });
  assert.ok(mal.errores.length >= 6);
  assert.ok(validarDoc({ doc: '1', filas: [fila({ fecha_operacion: '2026-12-01' })] }).errores.some((e) => /anterior/.test(e)));
});

test('validar de punta a punta: escribe los campos calculados; con errores sale 1 y no escribe', () => {
  const p = tmp();
  fs.mkdirSync(path.join(p, 'memoria'), { recursive: true });
  fs.writeFileSync(path.join(p, 'memoria', 'lista-base.txt'), 'ZZAC\nZZAE\n');
  const carpeta = path.join(p, 'trabajo', '2026-12-12-congreso');
  fs.mkdirSync(carpeta, { recursive: true });
  fs.writeFileSync(path.join(carpeta, 'doc-20260043.json'), JSON.stringify({ v: 1, doc: '20260043', camara: 'representantes', fecha_aviso: '2026-11-27', filas: [fila()] }));
  const r = correr(p, ['validar', '--sesion', '2026-12-12', '--json']);
  assert.equal(r.codigo, 0, r.stdout + r.stderr);
  const guardado = JSON.parse(fs.readFileSync(path.join(carpeta, 'doc-20260043.json'), 'utf8'));
  assert.equal(guardado.filas[0].tardia, true);
  assert.equal(guardado.filas[0].toca_tu_lista, true);
  assert.ok(guardado.validado_el);
  fs.writeFileSync(path.join(carpeta, 'doc-20260044.json'), JSON.stringify({ doc: '20260044', filas: [fila({ tipo: 'regalo' })] }));
  const antes = fs.readFileSync(path.join(carpeta, 'doc-20260044.json'), 'utf8');
  assert.equal(correr(p, ['validar', '--sesion', '2026-12-12', '--json']).codigo, 1);
  assert.equal(fs.readFileSync(path.join(carpeta, 'doc-20260044.json'), 'utf8'), antes);
  fs.writeFileSync(path.join(carpeta, 'doc-registro-ana.json'), '{}');
  const raro = correr(p, ['validar', '--sesion', '2026-12-12', '--doc', '20260043', '--json']);
  assert.equal(raro.codigo, 0);
  assert.equal(correr(p, ['validar', '--sesion', '2026-12-12', '--json']).json.raros.length, 1);
});

test('--help 0 con el aviso de retraso; subcomando raro 2', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /45 días/);
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'copiar']).status, 2);
});
