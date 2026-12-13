// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// apoyo.mjs: piezas que comparten los scripts de las skills de dominio (escaner, noticias, entrada, salida,
// simulador, riesgo, tamano, ticket, alertas, analista, congreso) y de empezar, evolucionar y exportar. Viaja copiado
// byte a byte dentro de cada skill que tiene scripts (así cada una funciona sola después de «exportar»); una prueba
// comprueba que todas las copias sean idénticas. Node >= 20, solo librería estándar. No imprime llaves ni cabeceras.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const AQUI = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------------------------------------------
// Constantes compartidas (cada una con su porqué)
// ---------------------------------------------------------------------------------------------------------------

// Hecho, no elección: la bolsa de Nueva York opera en esta zona horaria.
export const ZONA_NY = 'America/New_York';
// Vela por defecto de 10 minutos: menos ruido que una de 5 y deja tiempo de leer el plan entre vela y vela.
export const VELA_POR_DEFECTO = 10;
export const VELAS_VALIDAS = [5, 10, 15];
// Primera media hora: concentra el reacomodo de la apertura (3 velas de 10).
export const RANGO_INICIAL_MIN = 30;
// Ventana de entradas: los primeros 10 minutos traen diferenciales anchos; después de las 11:30 el volumen cae y
// la mayoría de las rupturas de la mañana ya se definieron.
export const ENTRADAS_DESDE = '09:40';
export const ENTRADAS_HASTA = '11:30';
// Salir 15 minutos antes del cierre: evita la subasta final, donde un principiante no controla el precio.
export const MIN_ANTES_DEL_CIERRE = 15;
// Dos horas sin tocar stop ni objetivo: la idea ya no es la que era.
export const TIEMPO_MAX_MIN = 120;
// 3 puntos base por lado: estimación prudente de deslizamiento y diferencial en acciones líquidas.
export const COSTO_BPS = 3;
// La revisión de riesgo vale 20 minutos: dos velas de 10, tiempo de leer el ticket sin que el precio sea otro.
export const VIGENCIA_RIESGO_MIN = 20;
// Un precio de más de 3 minutos ya no sirve para revisar una entrada.
export const FRESCURA_PRECIO_MIN = 3;
// Dos meses y medio de aviso alcanzan para que salga una versión nueva del plugin antes de que venza el calendario.
export const AVISO_CADUCIDAD_DIAS = 75;
// Techos de cordura (porcentajes de la cuenta y conteos). Por encima, los scripts se niegan salvo que la persona
// escriba a mano "acepto_techos": true en memoria/limites.json.
export const TECHOS = { por_operacion_pct: 2, por_dia_pct: 6, posicion_max_pct: 50, operaciones_por_dia: 6 };
// Colchón para confirmar que una vela cerró «arriba» de un nivel: 0.05 % del nivel, mínimo 2 centavos (un centavo
// por encima es ruido, no ruptura).
export const COLCHON_PCT = 0.05;
export const COLCHON_MIN_USD = 0.02;

// Día de los datos de ejemplo (fixtures/): viernes 11 de diciembre de 2026, una sesión normal. Con --offline las
// fechas de los ejemplos se recorren, contando sesiones hábiles, hasta la sesión que pides (--sesion, --ahora o hoy):
// así la demo y las pruebas corren cualquier día, no solo ese viernes.
export const DIA_EJEMPLO = '2026-12-11';
// Sesiones hábiles que se recorren hacia atrás al mover fechas de ejemplo: 400 son año y medio de bolsa, más que la
// historia más larga que trae cualquier fixture.
const SESIONES_RECORRIDAS = 400;

export const AVISO_EJEMPLO = 'Datos de ejemplo, no reales.';
export const NO_ASESORIA = 'Esto no es asesoría financiera.';

// ---------------------------------------------------------------------------------------------------------------
// Línea de comandos
// ---------------------------------------------------------------------------------------------------------------

export class ErrorUso extends Error {}
export class ErrorDatos extends Error {}

// spec: { bool: [...], str: [...], num: [...] }. Acepta «--x valor» y «--x=valor». «--offline» admite una carpeta
// opcional detrás (si existe). Lo que no empieza con «--» va a pos.
export function leerArgs(argv, spec = {}) {
  const bool = new Set(['help', 'json', 'no-escribir', ...(spec.bool || [])]);
  const str = new Set(['ahora', 'proyecto', 'sesion', ...(spec.str || [])]);
  const num = new Set(spec.num || []);
  const ops = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    let [k, v] = a.slice(2).split(/=(.*)/s, 2);
    if (k === 'offline') {
      if (v === undefined && argv[i + 1] && !argv[i + 1].startsWith('--') && esCarpeta(argv[i + 1])) v = argv[++i];
      ops.offline = v === undefined ? true : v;
      continue;
    }
    if (k === 'h') k = 'help';
    if (bool.has(k)) { ops[k] = true; continue; }
    if (!str.has(k) && !num.has(k)) throw new ErrorUso(`no conozco la opción --${k}`);
    if (v === undefined) {
      v = argv[++i];
      if (v === undefined || (v.startsWith('--') && !/^--?\d/.test(v))) throw new ErrorUso(`--${k} necesita un valor`);
    }
    if (k === 'sesion' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ErrorUso('--sesion va así: AAAA-MM-DD');
    if (num.has(k)) {
      const n = Number(v);
      if (!Number.isFinite(n)) throw new ErrorUso(`--${k} debe ser un número, no «${v}»`);
      ops[k] = n;
    } else ops[k] = v;
  }
  return { ops, pos };
}

function esCarpeta(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

// Corre la función principal y traduce errores a códigos: 2 = error de uso; 1 = sin datos o no pasa.
export async function principal(fn) {
  try {
    const codigo = await fn();
    process.exitCode = codigo ?? 0;
  } catch (e) {
    if (e instanceof ErrorUso) {
      process.stderr.write(`Error de uso: ${e.message}\nPrueba con --help.\n`);
      process.exitCode = 2;
    } else if (e instanceof ErrorDatos) {
      process.stderr.write(`Sin datos: ${e.message}\n`);
      process.exitCode = 1;
    } else {
      process.stderr.write(`Error: ${e && e.message ? e.message : e}\n`);
      process.exitCode = 1;
    }
  }
}

export function imprimir(ops, objeto, texto) {
  if (ops.json) process.stdout.write(JSON.stringify(objeto, null, 2) + '\n');
  else process.stdout.write(texto.endsWith('\n') ? texto : texto + '\n');
}

// ---------------------------------------------------------------------------------------------------------------
// Entorno y archivos
// ---------------------------------------------------------------------------------------------------------------

export function proyectoDe(ops) { return path.resolve(ops.proyecto || process.cwd()); }

// Lee <proyecto>/.env sin imprimir nada y sin pisar variables que ya existan.
export function cargarEnv(proyecto) {
  const ruta = path.join(proyecto, '.env');
  let texto;
  try { texto = fs.readFileSync(ruta, 'utf8'); } catch { return; }
  for (const linea of texto.split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

export function leerJson(ruta, porDefecto = null) {
  try { return JSON.parse(fs.readFileSync(ruta, 'utf8')); } catch { return porDefecto; }
}

// Escribe en un temporal y renombra: si algo se corta a la mitad, el archivo viejo sigue entero.
export function escribirJson(ruta, objeto) {
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const tmp = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(objeto, null, 2) + '\n');
  fs.renameSync(tmp, ruta);
}

export function anexarJsonl(ruta, objeto) {
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.appendFileSync(ruta, JSON.stringify(objeto) + '\n');
}

export function leerJsonl(ruta) {
  let texto;
  try { texto = fs.readFileSync(ruta, 'utf8'); } catch { return []; }
  const out = [];
  for (const l of texto.split(/\r?\n/)) {
    if (!l.trim()) continue;
    try { out.push(JSON.parse(l)); } catch { /* renglón roto: se salta */ }
  }
  return out;
}

export function carpetaSesion(proyecto, fecha) { return path.join(proyecto, 'trabajo', `${fecha}-sesion`); }
export function carpetaEstado(proyecto) { return path.join(proyecto, 'trabajo', 'estado'); }

export function leerLista(ruta) {
  let texto;
  try { texto = fs.readFileSync(ruta, 'utf8'); } catch { return null; }
  return [...new Set(texto.split(/[\s,;]+/).map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z][A-Z.]{0,5}$/.test(s)))];
}

// ---------------------------------------------------------------------------------------------------------------
// Reloj de Nueva York (siempre con Intl: nada de calcular el horario de verano a mano)
// ---------------------------------------------------------------------------------------------------------------

const fmtCache = new Map();
function fmt(zona) {
  if (!fmtCache.has(zona)) {
    fmtCache.set(zona, new Intl.DateTimeFormat('en-CA', {
      timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }));
  }
  return fmtCache.get(zona);
}

export function partesEn(date, zona = ZONA_NY) {
  const p = Object.fromEntries(fmt(zona).formatToParts(date).map((x) => [x.type, x.value]));
  const fecha = `${p.year}-${p.month}-${p.day}`;
  const hora = `${p.hour}:${p.minute}`;
  return { fecha, hora, minutos: aMin(hora), dia: diaSemana(fecha) };
}

export function aMin(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }
export function aHora(min) { const h = Math.floor(min / 60), m = min % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
export function diaSemana(fecha) { const [y, m, d] = fecha.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
export function sumarDias(fecha, n) {
  const [y, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export function diasEntre(a, b) {
  const t = (f) => { const [y, m, d] = f.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

// «AAAA-MM-DD HH:MM» de Nueva York → instante (Date). Ajusta con la diferencia que reporta Intl, dos pasadas.
export function nyAInstante(fecha, hhmm, zona = ZONA_NY) {
  const [y, mo, d] = fecha.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const objetivo = Date.UTC(y, mo - 1, d, h, mi);
  let t = objetivo;
  for (let k = 0; k < 3; k++) {
    const p = partesEn(new Date(t), zona);
    const [py, pm, pd] = p.fecha.split('-').map(Number);
    const visto = Date.UTC(py, pm - 1, pd, Math.floor(p.minutos / 60), p.minutos % 60);
    if (visto === objetivo) break;
    t += objetivo - visto;
  }
  return new Date(t);
}

// --ahora «AAAA-MM-DD HH:MM» (hora de NY) para pruebas y demos; si no, el reloj real.
export function ahoraNY(ops = {}) {
  if (ops.ahora) {
    const m = String(ops.ahora).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/);
    if (!m) throw new ErrorUso('--ahora va así: "AAAA-MM-DD HH:MM" (hora de Nueva York)');
    return { fecha: m[1], hora: m[2], minutos: aMin(m[2]), dia: diaSemana(m[1]), instante: nyAInstante(m[1], m[2]) };
  }
  const instante = new Date();
  return { ...partesEn(instante), instante };
}

export function enZona(fecha, hhmmNY, zona) {
  if (!zona) return hhmmNY;
  return partesEn(nyAInstante(fecha, hhmmNY), zona).hora;
}

export function dosHoras(fecha, hhmmNY, zona) {
  if (!zona || zona === ZONA_NY) return `${hhmmNY} NY`;
  let local;
  try { local = enZona(fecha, hhmmNY, zona); } catch { return `${hhmmNY} NY`; }
  return `${hhmmNY} NY (${local} en tu zona)`;
}

// ---------------------------------------------------------------------------------------------------------------
// Calendario de mercado
// ---------------------------------------------------------------------------------------------------------------

export function cargarCalendario(dir = AQUI) {
  const cal = leerJson(path.join(dir, 'calendario-nyse.json'));
  if (!cal || !Array.isArray(cal.dias)) throw new Error('falta calendario-nyse.json junto al script');
  return cal;
}

export function estadoCalendario(cal, fecha) {
  const dias = diasEntre(fecha, cal.vigente_hasta);
  if (dias < 0) return { calendario: 'caducado', dias_para_caducar: dias };
  if (dias <= AVISO_CADUCIDAD_DIAS) return { calendario: 'por-caducar', dias_para_caducar: dias };
  return { calendario: 'vigente', dias_para_caducar: dias };
}

// Estado del mercado en un momento de NY. Con calendario caducado solo conoce fines de semana, y lo dice.
export function estadoMercado(ahora, cal) {
  const c = estadoCalendario(cal, ahora.fecha);
  const base = { fecha: ahora.fecha, ...c, abre: cal.apertura, cierra: cal.cierre, corto: false };
  if (ahora.dia === 0 || ahora.dia === 6) return { ...base, habil: false, abierto: false, motivo: 'fin de semana' };
  const dia = c.calendario === 'caducado' ? null : cal.dias.find((d) => d.fecha === ahora.fecha);
  if (dia && dia.tipo === 'cerrado') return { ...base, habil: false, abierto: false, motivo: `feriado: ${dia.que}` };
  const corto = Boolean(dia && dia.tipo === 'corto');
  const cierra = corto ? cal.cierre_corto : cal.cierre;
  const abierto = ahora.minutos >= aMin(cal.apertura) && ahora.minutos < aMin(cierra);
  let motivo = abierto ? 'abierto' : (ahora.minutos < aMin(cal.apertura) ? 'todavía no abre' : 'ya cerró');
  if (corto) motivo += ` (cierre corto: ${dia.que})`;
  return { ...base, habil: true, abierto, motivo, cierra, corto };
}

export function esHabil(fecha, cal) {
  return estadoMercado({ fecha, minutos: 600, dia: diaSemana(fecha) }, cal).habil;
}

export function sesionesAntes(fecha, n, cal) {
  const out = [];
  let f = fecha;
  for (let guard = 0; out.length < n && guard < n * 3 + 30; guard++) {
    f = sumarDias(f, -1);
    if (esHabil(f, cal)) out.unshift(f);
  }
  return out;
}

export function avisosCalendario(est) {
  if (est.calendario === 'por-caducar') return [`El calendario de mercado vence en ${est.dias_para_caducar} días: actualiza el plugin.`];
  if (est.calendario === 'caducado') return ['El calendario de mercado ya venció: solo conozco fines de semana. Actualiza el plugin.'];
  return [];
}

// ---------------------------------------------------------------------------------------------------------------
// Indicadores
// ---------------------------------------------------------------------------------------------------------------

export function media(xs) { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN; }
export function mediana(xs) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
// Percentil con interpolación lineal entre vecinos (p de 0 a 100).
export function percentil(xs, p) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const k = (s.length - 1) * (p / 100);
  const lo = Math.floor(k), hi = Math.ceil(k);
  return s[lo] + (s[hi] - s[lo]) * (k - lo);
}
export function desviacion(xs) {
  const m = media(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, xs.length - 1));
}
export function rangoVerdadero(b, previa) {
  if (!previa) return b.h - b.l;
  return Math.max(b.h - b.l, Math.abs(b.h - previa.c), Math.abs(b.l - previa.c));
}
// ATR como media simple de los últimos n rangos verdaderos (si hay menos de n, usa los que hay).
export function atr(barras, n = 14) {
  if (!barras.length) return NaN;
  const trs = barras.map((b, i) => rangoVerdadero(b, barras[i - 1]));
  return media(trs.slice(-n));
}
export function sma(xs, n) { return xs.length < n ? NaN : media(xs.slice(-n)); }
// Precio medio ponderado por volumen, con precio típico (máximo + mínimo + cierre) / 3.
export function vwap(barras) {
  let pv = 0, v = 0;
  for (const b of barras) { pv += ((b.h + b.l + b.c) / 3) * b.v; v += b.v; }
  return v ? pv / v : NaN;
}

// ---------------------------------------------------------------------------------------------------------------
// Dinero
// ---------------------------------------------------------------------------------------------------------------

// El 1e-9 evita que 41.35 * 100 = 4134.9999… baje un centavo de más.
export function centavoAbajo(x) { return Math.floor(x * 100 + 1e-9) / 100; }
export function centavoArriba(x) { return Math.ceil(x * 100 - 1e-9) / 100; }
export function redondear(x, d = 2) { const f = 10 ** d; return Math.round(x * f) / f; }
export function usd(x) { return Number.isFinite(x) ? `${x < 0 ? '-' : ''}${Math.abs(x).toFixed(2)} USD` : '[FALTA]'; }
export function pct(x, d = 2) { return Number.isFinite(x) ? `${x.toFixed(d)} %` : '[FALTA]'; }
export function enR(x) { return Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${x.toFixed(1)}R` : '[FALTA]'; }
export function colchonDe(nivel) { return Math.max(COLCHON_MIN_USD, redondear(nivel * COLCHON_PCT / 100, 4)); }

// ---------------------------------------------------------------------------------------------------------------
// Azar reproducible
// ---------------------------------------------------------------------------------------------------------------

export function mulberry32(semilla) {
  let a = semilla >>> 0;
  return function azar() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// FNV-1a de 32 bits: misma entrada, misma semilla, en cualquier máquina.
export function semillaDe(texto) {
  let h = 0x811c9dc5;
  for (const ch of Buffer.from(String(texto), 'utf8')) { h ^= ch; h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

export function sha256(texto) { return crypto.createHash('sha256').update(String(texto)).digest('hex'); }

// ---------------------------------------------------------------------------------------------------------------
// Velas: normalización, CSV y fuentes
// ---------------------------------------------------------------------------------------------------------------

// Acepta {t,o,h,l,c,v} u [t,o,h,l,c,v]. «t» puede ser ISO con zona (Alpaca), «AAAA-MM-DD HH:MM» de NY o
// «AAAA-MM-DD» (vela diaria). Devuelve la vela con fecha y hora de inicio en NY.
export function normalizarBarra(b) {
  const x = Array.isArray(b) ? { t: b[0], o: b[1], h: b[2], l: b[3], c: b[4], v: b[5] } : b;
  const t = String(x.t ?? x.time ?? x.fecha_hora ?? '');
  let fecha, hora;
  let m;
  if ((m = t.match(/^(\d{4}-\d{2}-\d{2})$/))) { fecha = m[1]; hora = '00:00'; }
  else if ((m = t.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?$/))) { fecha = m[1]; hora = m[2]; }
  else {
    const d = new Date(t);
    if (Number.isNaN(d.getTime())) return null;
    ({ fecha, hora } = partesEn(d));
  }
  const n = (k) => Number(k);
  const out = { t, fecha, hora, o: n(x.o ?? x.open), h: n(x.h ?? x.high), l: n(x.l ?? x.low), c: n(x.c ?? x.close), v: n(x.v ?? x.volume ?? 0) };
  if (![out.o, out.h, out.l, out.c].every(Number.isFinite)) return null;
  return out;
}

export function normalizarMapa(mapa) {
  const out = {};
  for (const [sim, lista] of Object.entries(mapa || {})) {
    out[sim.toUpperCase()] = (lista || []).map(normalizarBarra).filter(Boolean)
      .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
  }
  return out;
}

// CSV con columnas fecha_hora,apertura,maximo,minimo,cierre,volumen (o time,open,high,low,close,volume).
export function leerCsvBarras(ruta) {
  let texto;
  try { texto = fs.readFileSync(ruta, 'utf8'); } catch { throw new ErrorUso(`no pude leer el CSV ${ruta}`); }
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim());
  if (lineas.length < 2) throw new ErrorUso('el CSV no tiene renglones de datos');
  const cab = lineas[0].split(',').map((s) => s.trim().toLowerCase());
  const alias = { fecha_hora: 't', time: 't', timestamp: 't', fecha: 't', apertura: 'o', open: 'o', maximo: 'h', 'máximo': 'h', high: 'h',
    minimo: 'l', 'mínimo': 'l', low: 'l', cierre: 'c', close: 'c', volumen: 'v', volume: 'v' };
  const idx = {};
  cab.forEach((c, i) => { if (alias[c]) idx[alias[c]] = i; });
  for (const k of ['t', 'o', 'h', 'l', 'c']) if (idx[k] === undefined) throw new ErrorUso('el CSV debe traer fecha_hora,apertura,maximo,minimo,cierre,volumen');
  return lineas.slice(1).map((l) => {
    const c = l.split(',').map((s) => s.trim());
    return normalizarBarra({ t: c[idx.t], o: c[idx.o], h: c[idx.h], l: c[idx.l], c: c[idx.c], v: idx.v === undefined ? 0 : c[idx.v] });
  }).filter(Boolean);
}

export function dirOffline(ops, aqui = AQUI) {
  if (!ops.offline) return null;
  return typeof ops.offline === 'string' ? path.resolve(ops.offline) : path.join(aqui, 'fixtures');
}

// Reloj de los datos de ejemplo: traduce cada fecha de las fixtures a la sesión pedida. La fecha DIA_EJEMPLO cae en
// la sesión pedida; la sesión hábil anterior a DIA_EJEMPLO cae en la hábil anterior a la pedida, y así. Devuelve
// { destino, movido, fecha(f), instante(iso) }.
const relojes = new Map();
// Con --offline <carpeta> (datos tuyos o de una prueba) las fechas se usan tal cual: solo se recorren las fixtures
// que trae la skill.
export function relojEjemplo(ops = {}, aqui = AQUI) {
  const destino = ops.sesion || ahoraNY(ops).fecha;
  if (typeof ops.offline === 'string') return { destino, movido: false, fecha: (f) => f, instante: (iso) => iso };
  if (relojes.has(destino)) return relojes.get(destino);
  let cal = null;
  try { cal = cargarCalendario(aqui); } catch { cal = null; }
  const habil = (f) => (cal ? esHabil(f, cal) : ![0, 6].includes(diaSemana(f)));
  const haciaAtras = (desde) => {
    const out = [desde];
    for (let f = desde; out.length < SESIONES_RECORRIDAS;) { f = sumarDias(f, -1); if (habil(f)) out.push(f); }
    return out;
  };
  const delta = diasEntre(DIA_EJEMPLO, destino);
  let fecha = (f) => f;
  if (delta !== 0) {
    const origen = haciaAtras(DIA_EJEMPLO), llegada = haciaAtras(destino);
    const mapa = new Map(origen.map((f, i) => [f, llegada[i]]));
    // Una fecha que no es sesión hábil (o posterior al día de ejemplo) se recorre los mismos días de calendario.
    fecha = (f) => mapa.get(f) ?? sumarDias(f, delta);
  }
  const instante = (iso) => {
    if (delta === 0 || !iso) return iso;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const p = partesEn(d);
    return nyAInstante(fecha(p.fecha), p.hora).toISOString();
  };
  const reloj = { destino, movido: delta !== 0, fecha, instante };
  relojes.set(destino, reloj);
  return reloj;
}

function moverBarras(mapa, reloj) {
  if (!reloj.movido) return mapa;
  for (const lista of Object.values(mapa)) {
    for (const b of lista) {
      const diaria = /^\d{4}-\d{2}-\d{2}$/.test(b.t);
      b.fecha = reloj.fecha(b.fecha);
      b.t = diaria ? b.fecha : `${b.fecha} ${b.hora}`;
    }
  }
  return mapa;
}

export function fuenteDe(ops) {
  if (ops.csv) return 'csv';
  if (ops.offline) return 'ejemplo';
  return `alpaca-${(process.env.ALPACA_FEED || 'iex').toLowerCase() === 'sip' ? 'sip' : 'iex'}`;
}

function cabecerasAlpaca() {
  const id = process.env.ALPACA_API_KEY, secreto = process.env.ALPACA_SECRET_KEY;
  if (!id || !secreto) {
    throw new ErrorDatos('no hay llave de Alpaca. Pon ALPACA_API_KEY y ALPACA_SECRET_KEY (las de tu cuenta de práctica) en el .env de tu proyecto, pásame un CSV con --csv, o usa --offline para ver datos de ejemplo.');
  }
  return { 'APCA-API-KEY-ID': id, 'APCA-API-SECRET-KEY': secreto };
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
// 150 peticiones por minuto como máximo (400 ms entre una y otra): por debajo del tope del plan gratuito de Alpaca.
const ESPERA_ALPACA_MS = 400;
// Lotes de 50 símbolos: 50 × 35 velas diarias = 1,750 puntos, cabe holgado en una página.
const LOTE_SIMBOLOS = 50;
let ultimaPeticion = 0;

export async function pedir(url, { headers = {}, espera_ms = ESPERA_ALPACA_MS, reintentos = 2, texto = false } = {}) {
  for (let intento = 0; ; intento++) {
    const falta = ultimaPeticion + espera_ms - Date.now();
    if (falta > 0) await dormir(falta);
    ultimaPeticion = Date.now();
    let r;
    try { r = await fetch(url, { headers }); } catch (e) {
      if (intento < reintentos) { await dormir(1000 * (intento + 1)); continue; }
      throw new ErrorDatos(`no pude conectar con ${new URL(url).host}: ${e.message}`);
    }
    if (r.status === 429 && intento < reintentos) { await dormir(2000 * (intento + 1)); continue; }
    if (!r.ok) throw new ErrorDatos(`${new URL(url).host} respondió ${r.status}`);
    return texto ? r.text() : r.json();
  }
}

const VELA_ALPACA = { 5: '5Min', 10: '10Min', 15: '15Min', dia: '1Day' };

// Velas por símbolo. vela: 5|10|15|'dia'. offline: lee fixtures/barras-<vela>.json ({SIM: [...]}).
export async function barras({ simbolos, vela, desde, hasta, ops, aqui = AQUI }) {
  const dir = dirOffline(ops, aqui);
  const nombre = vela === 'dia' ? 'dia' : `${vela}min`;
  if (dir) {
    const datos = leerJson(path.join(dir, `barras-${nombre}.json`));
    if (!datos) throw new ErrorDatos(`no hay datos de ejemplo barras-${nombre}.json en ${dir}`);
    const todo = moverBarras(normalizarMapa(datos), relojEjemplo(ops, aqui));
    const out = {};
    for (const s of simbolos) if (todo[s]) out[s] = todo[s].filter((b) => (!desde || b.fecha >= desde) && (!hasta || b.fecha <= hasta));
    return out;
  }
  const headers = cabecerasAlpaca();
  const feed = (process.env.ALPACA_FEED || 'iex').toLowerCase() === 'sip' ? 'sip' : 'iex';
  const out = {};
  for (let i = 0; i < simbolos.length; i += LOTE_SIMBOLOS) {
    const lote = simbolos.slice(i, i + LOTE_SIMBOLOS);
    let token = null;
    do {
      const q = new URLSearchParams({ symbols: lote.join(','), timeframe: VELA_ALPACA[vela], start: `${desde}T00:00:00Z`,
        end: nyAInstante(hasta, '23:59').toISOString(), limit: '10000', adjustment: 'split', feed });
      if (token) q.set('page_token', token);
      const r = await pedir(`https://data.alpaca.markets/v2/stocks/bars?${q}`, { headers });
      for (const [s, lista] of Object.entries(r.bars || {})) (out[s] ||= []).push(...lista);
      token = r.next_page_token;
    } while (token);
  }
  return normalizarMapa(out);
}

// Último precio por símbolo: {SIM: {precio, hora_ny, cierre_previo}}.
export async function instantaneas({ simbolos, ops, aqui = AQUI }) {
  const dir = dirOffline(ops, aqui);
  if (dir) {
    const datos = leerJson(path.join(dir, 'instantaneas.json'));
    if (!datos) throw new ErrorDatos(`no hay datos de ejemplo instantaneas.json en ${dir}`);
    // El último precio de ejemplo se toma como de la sesión pedida (misma hora, otra fecha).
    const reloj = relojEjemplo(ops, aqui);
    return Object.fromEntries(simbolos.filter((s) => datos[s]).map((s) => [s, { ...datos[s], fecha_ny: reloj.fecha(datos[s].fecha_ny || DIA_EJEMPLO) }]));
  }
  const headers = cabecerasAlpaca();
  const feed = (process.env.ALPACA_FEED || 'iex').toLowerCase() === 'sip' ? 'sip' : 'iex';
  const out = {};
  for (let i = 0; i < simbolos.length; i += LOTE_SIMBOLOS) {
    const q = new URLSearchParams({ symbols: simbolos.slice(i, i + LOTE_SIMBOLOS).join(','), feed });
    const r = await pedir(`https://data.alpaca.markets/v2/stocks/snapshots?${q}`, { headers });
    for (const [s, x] of Object.entries(r || {})) {
      if (!x) continue;
      const t = x.latestTrade?.t || x.minuteBar?.t;
      out[s] = { precio: x.latestTrade?.p ?? x.minuteBar?.c, hora_ny: t ? partesEn(new Date(t)).hora : null,
        fecha_ny: t ? partesEn(new Date(t)).fecha : null, cierre_previo: x.prevDailyBar?.c ?? null };
    }
  }
  return out;
}

export async function activos({ ops, aqui = AQUI }) {
  const dir = dirOffline(ops, aqui);
  if (dir) {
    const datos = leerJson(path.join(dir, 'activos.json'));
    if (!datos) throw new ErrorDatos(`no hay datos de ejemplo activos.json en ${dir}`);
    return datos;
  }
  return pedir('https://paper-api.alpaca.markets/v2/assets?status=active&asset_class=us_equity', { headers: cabecerasAlpaca() });
}

export async function titularesAlpaca({ simbolos, desde, ops, aqui = AQUI }) {
  const dir = dirOffline(ops, aqui);
  if (dir) {
    const reloj = relojEjemplo(ops, aqui);
    return (leerJson(path.join(dir, 'titulares.json'), { news: [] }).news || [])
      .map((n) => ({ ...n, created_at: reloj.instante(n.created_at), updated_at: reloj.instante(n.updated_at) }));
  }
  if (!process.env.ALPACA_API_KEY || !process.env.ALPACA_SECRET_KEY) return null;
  const q = new URLSearchParams({ symbols: simbolos.join(','), start: desde, limit: '50', sort: 'desc' });
  const r = await pedir(`https://data.alpaca.markets/v1beta1/news?${q}`, { headers: cabecerasAlpaca() });
  return r.news || [];
}

// ---------------------------------------------------------------------------------------------------------------
// Límites de la persona (memoria/limites.json)
// ---------------------------------------------------------------------------------------------------------------

export function cargarLimites(proyecto) {
  const ruta = path.join(proyecto, 'memoria', 'limites.json');
  const l = leerJson(ruta);
  if (!l) return null;
  const capital = Number(l.cuenta?.capital);
  const r = l.riesgo || {};
  const derivados = {
    riesgo_usd: capital * Number(r.por_operacion_pct) / 100,
    perdida_dia_usd: capital * Number(r.por_dia_pct) / 100,
    posicion_max_usd: capital * Number(r.posicion_max_pct) / 100,
    colchon_usd: capital * Number(l.cuenta?.colchon_efectivo_pct ?? 0) / 100,
  };
  return { ...l, derivados };
}

export function techosRotos(l) {
  if (!l || l.acepto_techos === true) return [];
  const r = l.riesgo || {};
  return Object.entries(TECHOS).filter(([k, max]) => Number(r[k]) > max).map(([k, max]) => `${k} = ${r[k]} supera el techo de ${max}`);
}

// Huella de los límites: JSON con llaves ordenadas (sin los derivados), primeros 16 hex de sha256.
export function hashLimites(l) {
  const { derivados, ...resto } = l || {};
  const ordenar = (x) => Array.isArray(x) ? x.map(ordenar)
    : (x && typeof x === 'object') ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, ordenar(x[k])])) : x;
  return sha256(JSON.stringify(ordenar(resto))).slice(0, 16);
}

export function horarioDe(limites) {
  const h = limites?.horario || {};
  return {
    zona: h.zona_persona || null,
    desde: h.entradas_desde || ENTRADAS_DESDE,
    hasta: h.entradas_hasta || ENTRADAS_HASTA,
    antes_del_cierre: Number(h.minutos_antes_del_cierre ?? MIN_ANTES_DEL_CIERRE),
    tiempo_max_min: Number(h.tiempo_max_min ?? TIEMPO_MAX_MIN),
  };
}

export function velaDe(ops) {
  const v = ops.vela === undefined ? VELA_POR_DEFECTO : Number(ops.vela);
  if (!VELAS_VALIDAS.includes(v)) throw new ErrorUso('--vela puede ser 5, 10 o 15 (minutos)');
  return v;
}

// Un solo patrón de símbolo para todos los scripts (y el mismo que usan el sello y puertas.mjs): letras y, si
// acaso, un punto de clase de acción (BRK.B), hasta 6 caracteres.
export const RE_SIMBOLO = /^[A-Z][A-Z.]{0,5}$/;

export function simboloDe(ops, obligatorio = true) {
  if (!ops.simbolo) { if (obligatorio) throw new ErrorUso('falta --simbolo'); return null; }
  const s = String(ops.simbolo).trim().toUpperCase();
  if (!RE_SIMBOLO.test(s)) throw new ErrorUso(`«${ops.simbolo}» no parece un símbolo de acción`);
  return s;
}

export function marcaDeTiempo() { return new Date().toISOString(); }
