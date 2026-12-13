// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// hechos.mjs (skill analista): selección por frame, cuarto trimestre calculado, la corrección posterior gana, banco
// sin margen bruto (vacío, no cero), últimos doce meses, flujo de caja libre, atrasado, sin SEC_USER_AGENT → 2 y
// --offline con la empresa ficticia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { armarFicha, trimestresDeConcepto, etiquetaPorFin, METRICAS } from '../skills/analista/scripts/hechos.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(RAIZ, 'skills', 'analista', 'scripts', 'hechos.mjs');

// Hechos mínimos: f(inicio, fin, valor, presentado, frame)
const f = (start, end, val, filed, frame) => ({ start, end, val, filed, form: '10-Q', ...(frame ? { frame } : {}) });
const s = (end, val, filed, frame) => ({ end, val, filed, form: '10-Q', ...(frame ? { frame } : {}) });
const cf = (gaap) => ({ facts: { 'us-gaap': Object.fromEntries(Object.entries(gaap).map(([k, [u, xs]]) => [k, { units: { [u]: xs } }])) } });

test('cada métrica tiene 4 conceptos o menos', () => {
  for (const m of METRICAS) assert.ok(m.conceptos.length >= 1 && m.conceptos.length <= 4, m.metrica);
});

test('etiquetas: cierres fiscales cerca del fin de trimestre caen en el trimestre correcto', () => {
  assert.equal(etiquetaPorFin('2026-03-31'), '2026-T1');
  assert.equal(etiquetaPorFin('2026-03-28'), '2026-T1');
  assert.equal(etiquetaPorFin('2027-01-02'), '2026-T4');
  assert.equal(etiquetaPorFin('2026-12-27'), '2026-T4');
});

test('por frame: un dato por periodo; sin frame, respaldo por duración de 85 a 97 días', () => {
  const t = trimestresDeConcepto(cf({ Revenues: ['USD', [
    f('2026-01-01', '2026-03-31', 100, '2026-05-01', 'CY2026Q1'),
    f('2025-01-01', '2025-03-31', 90, '2026-05-01'), // comparativo viejo dentro del informe nuevo, sin frame
    f('2026-04-01', '2026-06-30', 110, '2026-08-01'), // sin frame: 90 días → trimestre
    f('2026-01-01', '2026-02-15', 999, '2026-05-01'), // 45 días: no es trimestre
  ]] }), 'Revenues', 'USD', 'flujo');
  assert.equal(t['2026-T1'].valor, 100);
  assert.equal(t['2026-T2'].valor, 110);
  assert.equal(t['2025-T1'].valor, 90);
  assert.equal(Object.keys(t).length, 3);
});

test('la corrección presentada después gana', () => {
  const t = trimestresDeConcepto(cf({ Revenues: ['USD', [
    f('2025-04-01', '2025-06-30', 200, '2025-08-01'),
    f('2025-04-01', '2025-06-30', 205, '2026-08-01', 'CY2025Q2'),
  ]] }), 'Revenues', 'USD', 'flujo');
  assert.equal(t['2025-T2'].valor, 205);
});

test('cuarto trimestre calculado: año − nueve meses, o año − los otros tres', () => {
  const conAcumulado = trimestresDeConcepto(cf({ NetCashProvidedByUsedInOperatingActivities: ['USD', [
    f('2025-01-01', '2025-03-31', 10, '2025-05-01', 'CY2025Q1'),
    f('2025-01-01', '2025-06-30', 25, '2025-08-01'),
    f('2025-01-01', '2025-09-30', 45, '2025-11-01'),
    f('2025-01-01', '2025-12-31', 70, '2026-02-20', 'CY2025'),
  ]] }), 'NetCashProvidedByUsedInOperatingActivities', 'USD', 'flujo');
  assert.deepEqual(['2025-T1', '2025-T2', '2025-T3', '2025-T4'].map((k) => conAcumulado[k].valor), [10, 15, 20, 25]);
  assert.equal(conAcumulado['2025-T4'].calculado, true);
  assert.equal(conAcumulado['2025-T1'].calculado, false);
  const sinAcumulado = trimestresDeConcepto(cf({ Revenues: ['USD', [
    f('2025-01-01', '2025-03-31', 100, '2025-05-01', 'CY2025Q1'),
    f('2025-04-01', '2025-06-30', 110, '2025-08-01', 'CY2025Q2'),
    f('2025-07-01', '2025-09-30', 120, '2025-11-01', 'CY2025Q3'),
    f('2025-01-01', '2025-12-31', 460, '2026-02-20', 'CY2025'),
  ]] }), 'Revenues', 'USD', 'flujo');
  assert.equal(sinAcumulado['2025-T4'].valor, 130);
  assert.equal(sinAcumulado['2025-T4'].calculado, true);
});

function empresa({ banco = false } = {}) {
  const trimestres = [['2025-01-01', '2025-03-31', 'CY2025Q1'], ['2025-04-01', '2025-06-30', 'CY2025Q2'], ['2025-07-01', '2025-09-30', 'CY2025Q3'],
    ['2025-10-01', '2025-12-31', 'CY2025Q4'], ['2026-01-01', '2026-03-31', 'CY2026Q1']];
  const g = {
    Revenues: ['USD', trimestres.map(([a, b, fr], i) => f(a, b, 1000 + i * 100, '2026-05-01', fr))],
    OperatingIncomeLoss: ['USD', trimestres.map(([a, b, fr], i) => f(a, b, 200 + i * 10, '2026-05-01', fr))],
    NetIncomeLoss: ['USD', trimestres.map(([a, b, fr], i) => f(a, b, i === 4 ? 300 : 150, '2026-05-01', fr))],
    NetCashProvidedByUsedInOperatingActivities: ['USD', trimestres.map(([a, b, fr]) => f(a, b, 180, '2026-05-01', fr))],
    PaymentsToAcquirePropertyPlantAndEquipment: ['USD', trimestres.map(([a, b, fr]) => f(a, b, 30, '2026-05-01', fr))],
    WeightedAverageNumberOfDilutedSharesOutstanding: ['shares', trimestres.map(([a, b, fr], i) => f(a, b, 100 + i, '2026-05-01', fr))],
    CashAndCashEquivalentsAtCarryingValue: ['USD', trimestres.map(([, b, fr]) => s(b, 500, '2026-05-01', `${fr}I`))],
  };
  if (!banco) g.GrossProfit = ['USD', trimestres.map(([a, b, fr], i) => f(a, b, 400 + i * 40, '2026-05-01', fr))];
  return cf(g);
}

test('ficha: márgenes, flujo libre, últimos doce meses, crecimiento, dilución y partidas raras', () => {
  const fi = armarFicha(empresa(), null, 8);
  const ult = fi.trimestres.at(-1);
  assert.equal(ult.periodo, '2026-T1');
  assert.equal(ult.margen_bruto, 40);
  assert.equal(ult.flujo_libre, 150);
  assert.equal(ult.crecimiento_anual, 40);
  assert.equal(ult.dilucion_anual, 4);
  assert.ok(ult.avisos.includes('partidas-raras'));
  assert.equal(fi.ultimos_doce_meses.ingresos, 1100 + 1200 + 1300 + 1400);
  assert.equal(fi.ultimos_doce_meses.flujo_libre, 4 * 150);
  assert.deepEqual(fi.ultimos_doce_meses.periodos, ['2025-T2', '2025-T3', '2025-T4', '2026-T1']);
  assert.ok(fi.avisos.some((a) => a.id === 'partidas-raras'));
});

test('banco: sin utilidad bruta el margen queda vacío (null), no en cero, y lo avisa', () => {
  const fi = armarFicha(empresa({ banco: true }), null, 8);
  assert.ok(fi.trimestres.every((t) => t.margen_bruto === null && t.utilidad_bruta === null));
  assert.ok(fi.avisos.some((a) => a.id === 'sin-margen-bruto'));
});

test('atrasado: hay un 10-Q presentado después del dato más nuevo', () => {
  const subs = (fecha) => ({ filings: { recent: { form: ['8-K', '10-Q'], filingDate: ['2026-09-01', fecha] } } });
  assert.ok(armarFicha(empresa(), subs('2026-08-05'), 8).avisos.some((a) => a.id === 'atrasado'));
  assert.ok(!armarFicha(empresa(), subs('2026-05-01'), 8).avisos.some((a) => a.id === 'atrasado'));
});

const correr = (args, env = {}) => {
  const e = { ...process.env, ...env };
  if (!('SEC_USER_AGENT' in env)) delete e.SEC_USER_AGENT;
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: e });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* texto */ }
  return { codigo: r.status, json, stderr: r.stderr };
};

test('CLI: --help 0; sin SEC_USER_AGENT → 2 y explica; --trimestres fuera de rango → 2', () => {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'ana-'));
  assert.equal(correr(['--help']).codigo, 0);
  const r = correr(['--simbolo', 'ZZAC', '--proyecto', p]);
  assert.equal(r.codigo, 2);
  assert.match(r.stderr, /SEC_USER_AGENT/);
  assert.equal(correr(['--simbolo', 'ZZAC', '--trimestres', '2', '--offline', '--proyecto', p]).codigo, 2);
});

test('CLI --offline con la empresa ficticia: escribe hechos.json; símbolo desconocido → 1', () => {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'ana-'));
  const r = correr(['--simbolo', 'ZZAC', '--offline', '--proyecto', p, '--sesion', '2026-12-14', '--json']);
  assert.equal(r.codigo, 0, r.stderr);
  assert.equal(r.json.fuente, 'ejemplo');
  assert.equal(r.json.trimestres.length, 8);
  assert.match(r.json.proximo_reporte, /\[FALTA/);
  const t2 = r.json.trimestres.find((t) => t.periodo === '2025-T2');
  const fixture = JSON.parse(fs.readFileSync(path.join(RAIZ, 'skills', 'analista', 'scripts', 'fixtures', 'companyfacts-CIK0009900001.json'), 'utf8'));
  const versiones = fixture.facts['us-gaap'].RevenueFromContractWithCustomerExcludingAssessedTax.units.USD.filter((x) => x.end === '2025-06-30' && x.start === '2025-04-01');
  assert.equal(versiones.length, 2);
  assert.equal(t2.ingresos, versiones.sort((a, b) => b.filed.localeCompare(a.filed))[0].val); // la corrección de la fixture gana
  assert.ok(fs.existsSync(path.join(p, 'trabajo', '2026-12-14-analisis-ZZAC', 'hechos.json')));
  const banco = correr(['--simbolo', 'ZZAD', '--offline', '--proyecto', p, '--no-escribir', '--json']);
  assert.ok(banco.json.avisos.some((a) => a.id === 'sin-margen-bruto'));
  assert.equal(correr(['--simbolo', 'ZZZQ', '--offline', '--proyecto', p]).codigo, 1);
});
