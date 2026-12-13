#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// hechos.mjs: ficha de números de una empresa con lo que reportó a la SEC (XBRL, API pública companyfacts).
// Trimestres por «frame», respaldo por duración y trimestres calculados restando acumulados. Describe; no opina.
// Node >= 20, solo librería estándar.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ErrorUso, ErrorDatos, leerArgs, principal, imprimir, proyectoDe, cargarEnv, leerJson, escribirJson, ahoraNY,
  pedir, redondear, simboloDe, marcaDeTiempo, diasEntre, sumarDias, AVISO_EJEMPLO, NO_ASESORIA,
} from './apoyo.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

// Cada métrica con su lista corta de conceptos (4 o menos), en orden de preferencia. Misma lista que
// references/conceptos.md. «tipo»: flujo (se suma en el año y se puede restar de un acumulado), promedio (no se resta
// ni se suma) o saldo (foto al cierre del periodo). Si un concepto lleva «dei:», es de la taxonomía de la portada.
export const METRICAS = [
  { metrica: 'ingresos', tipo: 'flujo', unidad: 'USD', conceptos: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet', 'RevenuesNetOfInterestExpense'] },
  { metrica: 'utilidad_bruta', tipo: 'flujo', unidad: 'USD', conceptos: ['GrossProfit'] },
  { metrica: 'utilidad_operativa', tipo: 'flujo', unidad: 'USD', conceptos: ['OperatingIncomeLoss'] },
  { metrica: 'utilidad_neta', tipo: 'flujo', unidad: 'USD', conceptos: ['NetIncomeLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic', 'ProfitLoss'] },
  { metrica: 'upa_diluida', tipo: 'flujo', unidad: 'USD/shares', conceptos: ['EarningsPerShareDiluted', 'IncomeLossFromContinuingOperationsPerDilutedShare'] },
  { metrica: 'flujo_operativo', tipo: 'flujo', unidad: 'USD', conceptos: ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'] },
  { metrica: 'inversion_activos', tipo: 'flujo', unidad: 'USD', conceptos: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'] },
  { metrica: 'caja', tipo: 'saldo', unidad: 'USD', conceptos: ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'] },
  { metrica: 'deuda', tipo: 'saldo', unidad: 'USD', conceptos: ['LongTermDebt', 'LongTermDebtNoncurrent', 'DebtLongtermAndShorttermCombinedAmount'] },
  { metrica: 'acciones', tipo: 'promedio', unidad: 'shares', conceptos: ['WeightedAverageNumberOfDilutedSharesOutstanding', 'dei:EntityCommonStockSharesOutstanding'] },
];

// Un trimestre fiscal de 13 semanas dura 91 días; de 85 a 97 cubre años de 52 y 53 semanas y cierres que caen en
// otro día de la semana.
export const TRIMESTRE_MIN_DIAS = 85;
export const TRIMESTRE_MAX_DIAS = 97;
// Utilidad neta mayor que la operativa por más de 15 %: deja pasar diferencias normales de intereses e impuestos y
// marca las que suelen venir de algo que no se repite.
export const PARTIDAS_RARAS_PCT = 15;
// 8 trimestres por defecto: dos años alcanzan para ver la tendencia y comparar cada trimestre con el del año anterior.
export const TRIMESTRES_POR_DEFECTO = 8;
// La SEC pide no pasar de 10 peticiones por segundo; nosotros vamos a 4 (250 ms entre una y otra).
const ESPERA_SEC_MS = 250;
const FORMAS = /^(10-Q|10-K|20-F|40-F)(\/A)?$/;
// Hosts y rutas de la API pública de EDGAR (por separado: el host se elige y la ruta lleva el CIK).
const HOST_WWW = 'https://www.sec.gov';
const HOST_DATOS = 'https://data.sec.gov';
const RUTA_LISTA = '/files/company_tickers.json';
const rutaHechos = (cik) => `/api/xbrl/companyfacts/CIK${cik}.json`;
const rutaAvisos = (cik) => `/submissions/CIK${cik}.json`;

const AYUDA = `hechos.mjs: ficha de números de una empresa con lo que reportó a la SEC.

Uso:
  node hechos.mjs --simbolo SIM [--trimestres ${TRIMESTRES_POR_DEFECTO}]

Necesita SEC_USER_AGENT en tu .env ("Nombre Apellido correo@dominio.com"): la SEC pide que te identifiques.
https://www.sec.gov/os/accessing-edgar-data

Escribe trabajo/<fecha>-analisis-<SIM>/hechos.json.

Opciones:
  --simbolo SIM        Símbolo (obligatorio).
  --trimestres N       Cuántos trimestres mostrar (4 a 20).
  --proyecto <carpeta> Carpeta del agente (por defecto la actual).
  --sesion AAAA-MM-DD  Fecha de la carpeta (por defecto hoy en Nueva York).
  --offline [carpeta]  Empresa ficticia de ejemplo (ZZAC, ZZAD); sin red.
  --no-escribir        Solo imprime.
  --json               Salida en JSON.
  --help               Esta ayuda.

Salida: 0 = ok · 1 = sin datos para ese símbolo · 2 = error de uso o falta SEC_USER_AGENT.
${NO_ASESORIA}`;

// ---------------------------------------------------------------------------------------------------------------
// Periodos
// ---------------------------------------------------------------------------------------------------------------

// Etiqueta de trimestre calendario por la fecha de cierre: se recorre 15 días hacia atrás para que un cierre fiscal
// del 2 de enero cuente como cuarto trimestre del año anterior y uno del 28 de marzo como primer trimestre.
export function etiquetaPorFin(fin) {
  const d = sumarDias(fin, -15);
  const [y, m] = d.split('-').map(Number);
  return `${y}-T${Math.floor((m - 1) / 3) + 1}`;
}

export function etiquetaPorFrame(frame) {
  const m = String(frame || '').match(/^CY(\d{4})Q([1-4])I?$/);
  return m ? `${m[1]}-T${m[2]}` : null;
}

const esTrimestre = (f) => {
  const d = diasEntre(f.start, f.end);
  return d >= TRIMESTRE_MIN_DIAS && d <= TRIMESTRE_MAX_DIAS;
};

function hechosDe(cf, concepto, unidad) {
  const [ns, nombre] = concepto.includes(':') ? concepto.split(':') : ['us-gaap', concepto];
  const lista = cf?.facts?.[ns]?.[nombre]?.units?.[unidad];
  return Array.isArray(lista) ? lista.filter((f) => f && Number.isFinite(Number(f.val)) && f.end && (!f.form || FORMAS.test(f.form))) : [];
}

// Se queda con la última versión presentada de cada periodo: así entran las correcciones.
function ultimaVersion(hechos, llave) {
  const m = new Map();
  for (const f of hechos) {
    const k = llave(f);
    const previo = m.get(k);
    if (!previo || String(f.filed || '') > String(previo.filed || '') || (f.filed === previo.filed && f.frame && !previo.frame)) m.set(k, f);
  }
  return [...m.values()];
}

// Trimestres de un concepto: {etiqueta: {valor, fin, filed, calculado}}.
export function trimestresDeConcepto(cf, concepto, unidad, tipo) {
  const hechos = hechosDe(cf, concepto, unidad);
  const out = {};
  const poner = (et, f, calculado, valor = Number(f.val)) => {
    if (!et) return;
    const previo = out[et];
    // Un dato directo gana a uno calculado; entre dos del mismo tipo, el presentado más tarde.
    if (previo && !previo.calculado && calculado) return;
    if (previo && previo.calculado === calculado && String(previo.filed) >= String(f.filed || '')) return;
    out[et] = { valor, fin: f.end, filed: f.filed || null, calculado };
  };
  const conInicio = hechos.filter((f) => f.start);
  if (tipo === 'saldo' || !conInicio.length) {
    for (const f of ultimaVersion(hechos.filter((x) => !x.start), (x) => x.end)) poner(etiquetaPorFrame(f.frame) || etiquetaPorFin(f.end), f, false);
    return out;
  }
  const periodos = ultimaVersion(conInicio, (x) => `${x.start}|${x.end}`);
  for (const f of periodos) {
    const porFrame = /^CY\d{4}Q[1-4]$/.test(f.frame || '') ? etiquetaPorFrame(f.frame) : null;
    if (porFrame) poner(porFrame, f, false);
    else if (esTrimestre(f)) poner(etiquetaPorFin(f.end), f, false);
  }
  if (tipo === 'flujo') {
    // Acumulados del año (6, 9 o 12 meses): trimestre = acumulado − acumulado anterior con el mismo inicio.
    for (const f of periodos) {
      if (diasEntre(f.start, f.end) <= TRIMESTRE_MAX_DIAS) continue;
      const previo = periodos.find((g) => g.start === f.start && g !== f && (() => {
        const d = diasEntre(g.end, f.end);
        return d >= TRIMESTRE_MIN_DIAS && d <= TRIMESTRE_MAX_DIAS;
      })());
      if (previo) poner(etiquetaPorFin(f.end), f, true, Number(f.val) - Number(previo.val));
    }
    // Año completo sin acumulado de 9 meses: cuarto trimestre = año − los otros tres (si están los tres).
    for (const f of periodos) {
      const d = diasEntre(f.start, f.end);
      if (d < 4 * TRIMESTRE_MIN_DIAS || d > 4 * TRIMESTRE_MAX_DIAS) continue;
      const et = etiquetaPorFin(f.end);
      if (out[et]) continue;
      const otros = [1, 2, 3].map((k) => out[anterior(et, k)]);
      if (otros.every(Boolean)) poner(et, f, true, Number(f.val) - otros.reduce((a, x) => a + x.valor, 0));
    }
  }
  return out;
}

const orden = (a, b) => a.localeCompare(b);
function anterior(et, n) {
  const [y, q] = et.split('-T').map(Number);
  const idx = y * 4 + (q - 1) - n;
  return `${Math.floor(idx / 4)}-T${(idx % 4) + 1}`;
}

const div = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b !== 0 ? a / b : null);
const pctDe = (x) => (x === null ? null : redondear(x * 100, 1));

// Arma la ficha a partir de companyfacts (y submissions para «atrasado»).
export function armarFicha(cf, subs, n = TRIMESTRES_POR_DEFECTO) {
  const porMetrica = {};
  const conceptoUsado = {};
  let ultimoFiled = '';
  for (const m of METRICAS) {
    const combinado = {};
    for (const concepto of m.conceptos) {
      const t = trimestresDeConcepto(cf, concepto, m.unidad, m.tipo);
      for (const [et, x] of Object.entries(t)) {
        if (!combinado[et]) { combinado[et] = { ...x, concepto }; (conceptoUsado[m.metrica] ||= new Set()).add(concepto); }
      }
    }
    porMetrica[m.metrica] = combinado;
    for (const x of Object.values(combinado)) if (String(x.filed || '') > ultimoFiled) ultimoFiled = String(x.filed);
  }
  const etiquetas = [...new Set(Object.values(porMetrica).flatMap((x) => Object.keys(x)))].sort(orden);
  const conDatos = etiquetas.filter((et) => porMetrica.ingresos[et] || porMetrica.utilidad_neta[et]);
  const elegidas = conDatos.slice(-n);
  const valor = (met, et) => (porMetrica[met][et] ? porMetrica[met][et].valor : null);

  const trimestres = elegidas.map((et) => {
    const fila = { periodo: et, fin: null, calculado: [] };
    for (const m of METRICAS) {
      const x = porMetrica[m.metrica][et];
      fila[m.metrica] = x ? x.valor : null;
      if (x) { fila.fin ||= x.fin; if (x.calculado) fila.calculado.push(m.metrica); }
    }
    fila.margen_bruto = pctDe(div(fila.utilidad_bruta, fila.ingresos));
    fila.margen_operativo = pctDe(div(fila.utilidad_operativa, fila.ingresos));
    fila.margen_neto = pctDe(div(fila.utilidad_neta, fila.ingresos));
    fila.flujo_libre = Number.isFinite(fila.flujo_operativo) && Number.isFinite(fila.inversion_activos) ? fila.flujo_operativo - fila.inversion_activos : null;
    fila.crecimiento_anual = pctDe(div(fila.ingresos, valor('ingresos', anterior(et, 4))) === null ? null : div(fila.ingresos, valor('ingresos', anterior(et, 4))) - 1);
    const accHace = valor('acciones', anterior(et, 4));
    fila.dilucion_anual = pctDe(div(fila.acciones, accHace) === null ? null : div(fila.acciones, accHace) - 1);
    fila.avisos = [];
    if (fila.utilidad_operativa > 0 && fila.utilidad_neta > fila.utilidad_operativa * (1 + PARTIDAS_RARAS_PCT / 100)) fila.avisos.push('partidas-raras');
    if (fila.calculado.length) fila.avisos.push('calculado');
    return fila;
  });

  // Últimos doce meses: suma de los últimos 4 trimestres consecutivos (solo flujos).
  const ultimos = {};
  const ult = elegidas.at(-1);
  if (ult) {
    const cuatro = [0, 1, 2, 3].map((k) => anterior(ult, k));
    for (const m of METRICAS.filter((x) => x.tipo === 'flujo')) {
      const vals = cuatro.map((et) => valor(m.metrica, et));
      ultimos[m.metrica] = vals.every(Number.isFinite) ? redondear(vals.reduce((a, b) => a + b, 0), m.unidad === 'USD/shares' ? 2 : 0) : null;
    }
    ultimos.flujo_libre = Number.isFinite(ultimos.flujo_operativo) && Number.isFinite(ultimos.inversion_activos) ? ultimos.flujo_operativo - ultimos.inversion_activos : null;
    ultimos.margen_neto = pctDe(div(ultimos.utilidad_neta, ultimos.ingresos));
    ultimos.margen_operativo = pctDe(div(ultimos.utilidad_operativa, ultimos.ingresos));
    ultimos.margen_bruto = pctDe(div(ultimos.utilidad_bruta, ultimos.ingresos));
    ultimos.periodos = cuatro.reverse();
  }

  const avisos = [];
  if (!Object.keys(porMetrica.utilidad_bruta).length) avisos.push({ id: 'sin-margen-bruto', texto: 'No reporta utilidad bruta (es normal en bancos y aseguradoras): el margen bruto queda vacío, no en cero.' });
  if (trimestres.some((t) => t.avisos.includes('partidas-raras'))) avisos.push({ id: 'partidas-raras', texto: `En algún trimestre la utilidad neta supera a la operativa por más de ${PARTIDAS_RARAS_PCT} %: suele haber algo que no se repite (una venta, impuestos, un ajuste).` });
  if (trimestres.some((t) => t.calculado.length)) avisos.push({ id: 'calculado', texto: 'Algunos trimestres salieron de restar acumulados del año (el cuarto casi siempre).' });
  const r = subs?.filings?.recent;
  if (r && Array.isArray(r.form)) {
    let masNuevo = '';
    r.form.forEach((f, i) => { if (/^(10-Q|10-K)(\/A)?$/.test(f) && String(r.filingDate?.[i] || '') > masNuevo) masNuevo = String(r.filingDate[i]); });
    if (masNuevo && ultimoFiled && masNuevo > ultimoFiled) avisos.push({ id: 'atrasado', texto: `La empresa presentó un informe el ${masNuevo} y los datos llegan hasta lo presentado el ${ultimoFiled}: puede faltar el trimestre más nuevo.` });
  }
  return {
    trimestres, ultimos_doce_meses: ultimos, avisos, datos_hasta: ultimoFiled || null,
    conceptos: Object.fromEntries(Object.entries(conceptoUsado).map(([k, v]) => [k, [...v]])),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Programa
// ---------------------------------------------------------------------------------------------------------------

const cik10 = (n) => String(n).padStart(10, '0');

async function main() {
  const { ops } = leerArgs(process.argv.slice(2), { str: ['simbolo'], num: ['trimestres'] });
  if (ops.help) { process.stdout.write(AYUDA + '\n'); return 0; }
  const sim = simboloDe(ops);
  const n = ops.trimestres === undefined ? TRIMESTRES_POR_DEFECTO : ops.trimestres;
  if (!Number.isInteger(n) || n < 4 || n > 20) throw new ErrorUso('--trimestres va de 4 a 20');
  const proyecto = proyectoDe(ops);
  cargarEnv(proyecto);
  const fecha = ops.sesion || ahoraNY(ops).fecha;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new ErrorUso('--sesion va así: AAAA-MM-DD');

  let tickers, cf, subs, fuente;
  if (ops.offline) {
    const dir = typeof ops.offline === 'string' ? path.resolve(ops.offline) : path.join(AQUI, 'fixtures');
    tickers = leerJson(path.join(dir, 'company_tickers.json'));
    if (!tickers) throw new ErrorDatos(`no hay company_tickers.json de ejemplo en ${dir}`);
    const fila = Object.values(tickers).find((t) => String(t.ticker).toUpperCase() === sim);
    if (!fila) throw new ErrorDatos(`${sim} no está en los datos de ejemplo (prueba ZZAC o ZZAD)`);
    cf = leerJson(path.join(dir, `companyfacts-CIK${cik10(fila.cik_str)}.json`));
    subs = leerJson(path.join(dir, `submissions-CIK${cik10(fila.cik_str)}.json`));
    fuente = 'ejemplo';
  } else {
    const ua = String(process.env.SEC_USER_AGENT || '').trim();
    if (!/\S+\s+\S+.*@/.test(ua)) {
      throw new ErrorUso('falta SEC_USER_AGENT en tu .env. La SEC pide que te identifiques: SEC_USER_AGENT="Nombre Apellido correo@dominio.com" (https://www.sec.gov/os/accessing-edgar-data). Para probar sin red: --offline.');
    }
    const headers = { 'User-Agent': ua };
    tickers = await pedir(HOST_WWW + RUTA_LISTA, { headers, espera_ms: ESPERA_SEC_MS });
    const fila = Object.values(tickers || {}).find((t) => String(t.ticker).toUpperCase() === sim);
    if (!fila) throw new ErrorDatos(`${sim} no aparece en la lista de la SEC (¿es un ETF o una empresa extranjera sin XBRL?)`);
    cf = await pedir(HOST_DATOS + rutaHechos(cik10(fila.cik_str)), { headers, espera_ms: ESPERA_SEC_MS });
    subs = await pedir(HOST_DATOS + rutaAvisos(cik10(fila.cik_str)), { headers, espera_ms: ESPERA_SEC_MS }).catch(() => null);
    fuente = 'sec-edgar';
  }
  if (!cf?.facts) throw new ErrorDatos(`la SEC no tiene datos XBRL de ${sim}`);
  const ficha = armarFicha(cf, subs, n);
  if (!ficha.trimestres.length) throw new ErrorDatos(`no encontré trimestres con ingresos o utilidad para ${sim}`);

  const salida = {
    v: 1, hecho_el: marcaDeTiempo(), simbolo: sim, empresa: cf.entityName || null, cik: cf.cik ? cik10(cf.cik) : null,
    fuente, datos_hasta: ficha.datos_hasta, proximo_reporte: '[FALTA: fecha del próximo reporte]', ...ficha,
  };
  let ruta = null;
  if (!ops['no-escribir']) {
    ruta = path.join(proyecto, 'trabajo', `${fecha}-analisis-${sim}`, 'hechos.json');
    escribirJson(ruta, salida);
  }
  const mill = (x) => (Number.isFinite(x) ? `${(x / 1e6).toFixed(1)}` : '—');
  const pc = (x) => (x === null || x === undefined ? '—' : `${x.toFixed(1)} %`);
  const texto = [
    ...(fuente === 'ejemplo' ? [`${AVISO_EJEMPLO} Empresa ficticia.`] : []),
    `${sim} · ${salida.empresa || ''} · millones de USD`,
    'periodo   ingresos  m.bruto  m.oper  m.neto   UPA   flujo libre',
    ...ficha.trimestres.map((t) => `${t.periodo}  ${mill(t.ingresos).padStart(8)}  ${pc(t.margen_bruto).padStart(7)}  ${pc(t.margen_operativo).padStart(6)}  ${pc(t.margen_neto).padStart(6)}  ${Number.isFinite(t.upa_diluida) ? t.upa_diluida.toFixed(2) : '—'}  ${mill(t.flujo_libre)}${t.calculado.length ? ' (calculado)' : ''}`),
    `Últimos doce meses: ingresos ${mill(ficha.ultimos_doce_meses.ingresos)}, margen neto ${pc(ficha.ultimos_doce_meses.margen_neto)}, flujo libre ${mill(ficha.ultimos_doce_meses.flujo_libre)}.`,
    ...ficha.avisos.map((a) => `Aviso ${a.id}: ${a.texto}`),
    ruta ? `Guardado en ${path.relative(proyecto, ruta)}.` : '',
    `Fuente: SEC EDGAR (companyfacts${subs ? ' y submissions' : ''}). ${NO_ASESORIA}`,
  ].filter(Boolean).join('\n');
  imprimir(ops, { ok: true, ...salida, ruta, aviso: NO_ASESORIA }, texto);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal(main);
