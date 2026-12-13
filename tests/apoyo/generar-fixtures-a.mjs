#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// Genera los datos de ejemplo (sintéticos) de escaner, noticias, entrada, salida, simulador y riesgo.
// Nada sale de datos reales: cinco símbolos ficticios ZZAA…ZZAE, empresas ficticias como «Zeta Zafiro Corp» (ZZAC,
// la misma de analista y congreso), caminatas aleatorias con semilla fija y velas dibujadas a mano para que cada regla tenga un caso que la cumple.
// Uso: node tests/apoyo/generar-fixtures-a.mjs [--revisar]   (--revisar: no escribe; sale 1 si algo cambiaría)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, cargarCalendario, sesionesAntes, aHora } from '../../skills/escaner/scripts/apoyo.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..', '..');
const CAL = cargarCalendario(path.join(RAIZ, 'skills', 'escaner', 'scripts'));

// Día de ejemplo: viernes 11 de diciembre de 2026 (sesión normal).
export const DIA = '2026-12-11';
// Semilla fija: cambiarla cambia todos los números de ejemplo (y los tests que los esperan).
const SEMILLA = 20261211;
let azar = mulberry32(SEMILLA);
function normal() { const u = Math.max(azar(), 1e-12), v = azar(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const r2 = (x) => Math.round(x * 100) / 100;

// Volumen en forma de U: la apertura y el cierre mueven más que el mediodía.
function volumenU(i, n, base) { const x = (i - (n - 1) / 2) / ((n - 1) / 2); return Math.round(base * (0.7 + 1.3 * x * x)); }

function horaDeSlot(i, vela = 10) { return aHora(9 * 60 + 30 + i * vela); }

// ---------------------------------------------------------------------------------------------------------------
// Día de ejemplo, velas de 10 minutos (39 por sesión), dibujadas por escenario
// ---------------------------------------------------------------------------------------------------------------

// Cada escenario da los cierres de las 39 velas y, si hace falta, retoques de una vela (máximo, mínimo, volumen).
function dibujarDia(cierres, { apertura, volBase, retoques = {}, mecha = 0.0012 }) {
  const out = [];
  let previo = apertura;
  cierres.forEach((c, i) => {
    const o = i === 0 ? apertura : previo;
    const r = retoques[i] || {};
    const h = r.h ?? Math.max(o, c) * (1 + mecha * (0.5 + azar()));
    const l = r.l ?? Math.min(o, c) * (1 - mecha * (0.5 + azar()));
    const v = r.v ?? volumenU(i, cierres.length, volBase);
    out.push([`${DIA} ${horaDeSlot(i)}`, r2(r.o ?? o), r2(h), r2(l), r2(c), v]);
    previo = c;
  });
  return out;
}

function camino(desde, pasos, deriva, ruido) {
  const xs = [];
  let p = desde;
  for (let i = 0; i < pasos; i++) { p *= 1 + deriva + ruido * normal(); xs.push(p); }
  return xs;
}

function intradiaDelDia() {
  // ZZAA: rango 40.70–41.10 en la primera media hora; la vela de 10:00 cierra en 41.30 con volumen: ruptura limpia.
  const zzaa = [40.95, 40.78, 41.02, 41.30, ...camino(41.30, 35, 0.0003, 0.0015)];
  const ZZAA = dibujarDia(zzaa, { apertura: 40.80, volBase: 42000, retoques: {
    0: { h: 41.05, l: 40.70 }, 1: { h: 41.10, l: 40.72 }, 2: { h: 41.08, l: 40.75 }, 3: { h: 41.36, l: 41.00, v: 120000 } } });
  // ZZAB: rango 25.40–25.70 y se queda adentro todo el día (esperando).
  const zzab = [];
  for (let i = 0; i < 39; i++) zzab.push(25.55 + 0.1 * Math.sin(i / 3) + 0.02 * normal());
  const ZZAB = dibujarDia(zzab.map((x) => Math.min(25.66, Math.max(25.44, x))), { apertura: 25.50, volBase: 30000, retoques: {
    0: { h: 25.70, l: 25.40 } } });
  // ZZAC: rango 60.00–60.50 con velas chicas; la vela de 10:00 se dispara 1.6 USD de golpe (perseguida).
  const zzac = [60.30, 60.20, 60.42, 62.00, ...camino(62.0, 35, -0.0002, 0.0012)];
  const ZZAC = dibujarDia(zzac, { apertura: 60.10, volBase: 25000, retoques: {
    0: { h: 60.40, l: 60.00 }, 1: { h: 60.35, l: 60.10 }, 2: { h: 60.50, l: 60.18 }, 3: { o: 60.45, h: 62.10, l: 60.40, v: 120000 } } });
  // ZZAD: abre con hueco, pasa cuatro velas bajo el precio medio (VWAP) y la de 10:20 lo recupera con volumen.
  const zzad = [33.20, 33.00, 32.85, 32.80, 32.82, 33.15, ...camino(33.15, 33, 0.0002, 0.0012)];
  const ZZAD = dibujarDia(zzad, { apertura: 33.00, volBase: 60000, retoques: {
    0: { h: 33.30, l: 32.90, v: 200000 }, 5: { h: 33.20, l: 32.80, v: 150000 } } });
  // ZZAE: acción barata con rango inicial de casi 8 %: rango inválido.
  const zzae = [6.30, 6.00, 6.35, ...camino(6.2, 36, 0, 0.004)];
  const ZZAE = dibujarDia(zzae, { apertura: 6.10, volBase: 80000, retoques: { 0: { h: 6.40, l: 5.90 } } });
  return { ZZAA, ZZAB, ZZAC, ZZAD, ZZAE };
}

// ---------------------------------------------------------------------------------------------------------------
// Velas diarias: 40 sesiones que terminan en el día de ejemplo; la última es la suma del día de 10 minutos
// ---------------------------------------------------------------------------------------------------------------

function agregar(velas) {
  return { o: velas[0][1], h: Math.max(...velas.map((b) => b[2])), l: Math.min(...velas.map((b) => b[3])), c: velas.at(-1)[4],
    v: velas.reduce((a, b) => a + b[5], 0) };
}

function diaria(fecha, o, c, rangoPct, v) {
  const h = Math.max(o, c) * (1 + rangoPct * (0.3 + 0.4 * azar()));
  const l = Math.min(o, c) * (1 - rangoPct * (0.3 + 0.4 * azar()));
  return [fecha, r2(o), r2(h), r2(l), r2(c), Math.round(v)];
}

// Construye 39 sesiones previas con una lista de cierres objetivo y volumen base; la sesión 40 es el día de ejemplo.
function serieDiaria(fechas, cierres, { volBase, rangoPct = 0.018, hoy, volHoy }) {
  const out = [];
  let previo = cierres[0] * 0.995;
  cierres.forEach((c, i) => {
    out.push(diaria(fechas[i], previo * (1 + 0.002 * normal()), c, rangoPct, volBase * (0.85 + 0.3 * azar())));
    previo = c;
  });
  out.push([DIA, hoy.o, hoy.h, hoy.l, hoy.c, volHoy ?? hoy.v]);
  return out;
}

function diarioDelDia(intra) {
  const fechas = sesionesAntes(DIA, 39, CAL);
  const hoy = Object.fromEntries(Object.entries(intra).map(([s, v]) => [s, agregar(v)]));
  // ZZAA: viene lateral bajo 41.8 y hoy cierra arriba del máximo del mes (máximo de mes).
  const aa = camino(39.6, 39, 0, 0.006).map((x) => Math.min(x, 40.9));
  // ZZAB: impulso fuerte entre las sesiones −9 y −4 y tres sesiones apretadas al final (pausa tras impulso).
  const ab = [...camino(22.0, 29, 0, 0.004), 22.4, 22.9, 23.5, 24.1, 24.8, 25.5, 25.6, 25.55, 25.5, 25.6];
  // ZZAC: tendencia suave al alza con pico de 63 y regreso a la media de 21 (rebote en la media).
  const ac = [...camino(55.5, 26, 0.0035, 0.003), 61.0, 62.0, 62.8, 63.0, 62.6, 62.0, 61.4, 61.0, 60.7, 60.5, 60.4, 60.3, 60.3].map(r2);
  // ZZAD: venía bajando desde 36 y hoy abre con hueco sobre el cierre de ayer (hueco con volumen).
  const ad = camino(36.0, 39, -0.003, 0.004).map((x) => Math.max(x, 31.2));
  ad[38] = 31.40;
  // ZZAE: precio debajo de 8 USD (lo saca el filtro de precio).
  const ae = camino(6.0, 39, 0, 0.01);
  return {
    ZZAA: serieDiaria(fechas, aa, { volBase: 1.6e6, hoy: hoy.ZZAA, volHoy: 2.1e6 }),
    ZZAB: serieDiaria(fechas, ab, { volBase: 1.1e6, rangoPct: 0.009, hoy: { o: 25.52, h: 25.70, l: 25.40, c: 25.58 }, volHoy: 0.9e6 }),
    ZZAC: serieDiaria(fechas, ac, { volBase: 0.8e6, rangoPct: 0.012, hoy: { o: 61.00, h: 61.95, l: 60.90, c: 61.60 }, volHoy: 1.0e6 }),
    ZZAD: serieDiaria(fechas, ad, { volBase: 1.4e6, rangoPct: 0.014, hoy: hoy.ZZAD, volHoy: 3.6e6 }),
    ZZAE: serieDiaria(fechas, ae, { volBase: 2.0e6, rangoPct: 0.03, hoy: hoy.ZZAE }),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Historia de 10 minutos para el simulador: sesiones previas, con deriva conocida por símbolo
// ---------------------------------------------------------------------------------------------------------------

// Volatilidad por vela de 10 minutos (0.25 %) y multiplicador por tramo del día: la apertura se mueve más que el
// mediodía. La deriva por vela es lo que decide el veredicto esperado de cada símbolo.
const SIGMA = 0.0025;
const MULT_TRAMO = (i) => (i < 9 ? 1.4 : i >= 30 ? 1.1 : 0.8);
// ZZAB lleva una deriva mínima que solo compensa los costos y el sesgo de las mechas: sin ventaja neta.
const DERIVAS = { ZZAA: 0.0007, ZZAB: 0.00012, ZZAC: -0.0007 };

function historia(simbolo, n, nivel, deriva) {
  const fechas = sesionesAntes(DIA, n, CAL);
  const out = [];
  for (const f of fechas) {
    const corto = CAL.dias.some((d) => d.fecha === f && d.tipo === 'corto');
    const velas = corto ? 21 : 39;
    // Incrementos con media muestral exacta igual a la deriva en cada tramo del día (apertura, medio, cierre): así
    // el veredicto esperado de cada símbolo no depende del azar de la muestra.
    const inc = Array.from({ length: velas }, (_, i) => SIGMA * MULT_TRAMO(i) * normal());
    const tramo = (i) => (i < 9 ? 0 : i >= 30 ? 2 : 1);
    const medias = [0, 1, 2].map((t) => { const xs = inc.filter((_, i) => tramo(i) === t); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0; });
    let p = nivel * (1 + 0.01 * normal());
    for (let i = 0; i < velas; i++) {
      const o = p;
      const c = o * (1 + inc[i] - medias[tramo(i)] + deriva);
      const amp = SIGMA * MULT_TRAMO(i) * 0.6;
      const h = Math.max(o, c) * (1 + amp * azar());
      const l = Math.min(o, c) * (1 - amp * azar());
      out.push([`${f} ${horaDeSlot(i)}`, Math.round(o * 1e4) / 1e4, Math.round(h * 1e4) / 1e4, Math.round(l * 1e4) / 1e4,
        Math.round(c * 1e4) / 1e4, volumenU(i, 39, 30000)]);
      p = c;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Noticias, avisos de la SEC, RSS, activos e instantáneas (todo inventado)
// ---------------------------------------------------------------------------------------------------------------

const EMPRESAS = { ZZAA: 'Zeta Andina Corp', ZZAB: 'Zeta Zafiro Logística', ZZAC: 'Zeta Zafiro Corp', ZZAD: 'Zeta Salud Digital', ZZAE: 'Zafiro Energía Solar' };
const CIKS = { ZZAA: 9990001, ZZAB: 9990002, ZZAC: 9990003, ZZAD: 9990004, ZZAE: 9990005 };

function titulares() {
  const t = (id, sim, hora, titular, fuente = 'ejemplo') => ({ id, headline: titular, summary: '', author: 'Redacción de ejemplo',
    created_at: `${DIA}T${hora}:00Z`, updated_at: `${DIA}T${hora}:00Z`, url: `https://ejemplo.invalid/noticia/${id}`, symbols: [sim], source: fuente });
  return { news: [
    t(7001, 'ZZAA', '12:05', 'Zeta Andina Corp reporta ingresos trimestrales por encima de lo esperado'),
    t(7002, 'ZZAA', '13:40', 'Zeta Andina raises full-year guidance after strong quarter'),
    t(7003, 'ZZAB', '11:15', 'Analista sube a compra la recomendación de Zeta Zafiro Logística y eleva el precio objetivo'),
    t(7004, 'ZZAC', '14:20', 'Zeta Zafiro Corp anuncia oferta de acciones por 200 millones'),
    t(7005, 'ZZAC', '14:55', 'Regulador abre investigación a Zeta Zafiro Corp por reportes contables'),
    t(7006, 'ZZAD', '13:10', 'Zeta Salud Digital acuerda la compra de una clínica en línea'),
    t(7007, 'ZZAD', '15:30', 'Zeta Salud Digital names new chief executive officer'),
    t(7008, 'ZZAE', '16:45', 'Zafiro Energía Solar firma contrato de suministro con una red estatal'),
  ] };
}

// Títulos oficiales de los ítems 8-K que usan los ejemplos (formulario público de la SEC).
const TITULOS_8K = { '4.02': 'Non-Reliance on Previously Issued Financial Statements or a Related Audit Report or Completed Interim Review',
  '8.01': 'Other Events', '9.01': 'Financial Statements and Exhibits' };

// Dos formatos de resumen: «corto» (Items 2.02, 9.01, dentro de CDATA) y «edgar», como lo manda el feed real:
// HTML escapado, un renglón «Item X.XX: título» por ítem separado con <br>.
function resumen8k(fecha, id, items, formato) {
  if (formato !== 'edgar') return `<![CDATA[<b>Filed:</b> ${fecha.slice(0, 10)} <b>AccNo:</b> ${id} Items ${items}]]>`;
  const renglones = items.split(/,\s*/).map((i) => `&lt;br&gt;Item ${i}: ${TITULOS_8K[i] || 'Other'}`).join('');
  return `&lt;b&gt;Filed:&lt;/b&gt; ${fecha.slice(0, 10)} &lt;b&gt;AccNo:&lt;/b&gt; ${id} &lt;b&gt;Size:&lt;/b&gt; 210 KB${renglones}`;
}

function atomSec(sim, entradas, formato = 'corto') {
  const cuerpo = entradas.map(([id, fecha, items]) => `  <entry>
    <title>8-K - ${EMPRESAS[sim]} (000${CIKS[sim]}) (Filer)</title>
    <link rel="alternate" type="text/html" href="https://ejemplo.invalid/sec/${sim}/${id}-index.htm"/>
    <summary type="html">${resumen8k(fecha, id, items, formato)}</summary>
    <updated>${fecha}</updated>
    <id>urn:ejemplo:${sim}:${id}</id>
  </entry>`).join('\n');
  return `<?xml version="1.0" encoding="ISO-8859-1" ?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Avisos de ejemplo de ${EMPRESAS[sim]}</title>
${cuerpo}
</feed>
`;
}

function rss() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Comunicados de ejemplo de un regulador</title>
  <item>
    <title><![CDATA[El regulador de ejemplo publica nueva guía sobre reportes de emisoras]]></title>
    <link>https://ejemplo.invalid/regulador/comunicado-31</link>
    <pubDate>Fri, 11 Dec 2026 15:00:00 GMT</pubDate>
  </item>
  <item>
    <title>Banco central de ejemplo mantiene la tasa de interés sin cambios</title>
    <link>https://ejemplo.invalid/banco/comunicado-12</link>
    <pubDate>Fri, 11 Dec 2026 19:00:00 GMT</pubDate>
  </item>
</channel></rss>
`;
}

function activosEjemplo() {
  const a = (symbol, exchange, tradable = true, clase = 'us_equity') => ({ symbol, exchange, tradable, class: clase, status: 'active', name: EMPRESAS[symbol] || symbol });
  return [a('ZZAA', 'NASDAQ'), a('ZZAB', 'NYSE'), a('ZZAC', 'NYSE'), a('ZZAD', 'NASDAQ'), a('ZZAE', 'ARCA'),
    a('ZZAF.W', 'NYSE'), a('ZZAGX', 'OTC'), a('ZZAH', 'NASDAQ', false), a('ZZAIABC', 'NYSE')];
}

function instantaneasDe(intra, diario) {
  const out = {};
  for (const s of Object.keys(intra)) {
    const ult = intra[s][10];
    out[s] = { precio: ult[4], hora_ny: '11:30', fecha_ny: DIA, cierre_previo: diario[s].at(-2)[4] };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------

export function generar() {
  azar = mulberry32(SEMILLA);
  const intra = intradiaDelDia();
  const diario = diarioDelDia(intra);
  const hist = {
    ZZAA: historia('ZZAA', 46, 41, DERIVAS.ZZAA),
    ZZAB: historia('ZZAB', 46, 25.5, DERIVAS.ZZAB),
    ZZAC: historia('ZZAC', 46, 60, DERIVAS.ZZAC),
    ZZAD: historia('ZZAD', 20, 33, 0),
  };
  const inst = instantaneasDe(intra, diario);
  const tickers = Object.fromEntries(Object.keys(CIKS).map((s, i) => [String(i), { cik_str: CIKS[s], ticker: s, title: EMPRESAS[s] }]));
  const j = (x) => JSON.stringify(x) + '\n';
  const archivos = {
    'escaner/scripts/fixtures/barras-dia.json': j(diario),
    'escaner/scripts/fixtures/barras-10min.json': j(intra),
    'escaner/scripts/fixtures/activos.json': j(activosEjemplo()),
    'entrada/scripts/fixtures/barras-10min.json': j(intra),
    'salida/scripts/fixtures/barras-10min.json': j(intra),
    'salida/scripts/fixtures/barras-dia.json': j(diario),
    'simulador/scripts/fixtures/barras-10min.json': j(Object.fromEntries(Object.entries(hist).map(([s, v]) => [s, [...v, ...(intra[s] || [])]]))),
    'noticias/scripts/fixtures/titulares.json': j(titulares()),
    'noticias/scripts/fixtures/sec-tickers.json': j(tickers),
    'noticias/scripts/fixtures/sec-ZZAA.atom': atomSec('ZZAA', [['0009990001-26-000041', `${DIA}T16:31:00-05:00`, '2.02, 9.01']]),
    'noticias/scripts/fixtures/sec-ZZAB.atom': atomSec('ZZAB', [['0009990002-26-000017', `${DIA}T09:05:00-05:00`, '5.02']]),
    'noticias/scripts/fixtures/sec-ZZAC.atom': atomSec('ZZAC', [['0009990003-26-000008', `${DIA}T08:15:00-05:00`, '4.02, 9.01'],
      ['0009990003-26-000002', '2026-10-02T08:00:00-04:00', '8.01']], 'edgar'),
    'noticias/scripts/fixtures/rss-reguladores.xml': rss(),
    'noticias/scripts/fixtures/instantaneas.json': j(inst),
    'noticias/scripts/fixtures/barras-dia.json': j(diario),
    'riesgo/scripts/fixtures/instantaneas.json': j(inst),
  };
  return archivos;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const revisar = process.argv.includes('--revisar');
  let cambios = 0;
  for (const [rel, contenido] of Object.entries(generar())) {
    const ruta = path.join(RAIZ, 'skills', rel);
    const actual = fs.existsSync(ruta) ? fs.readFileSync(ruta, 'utf8') : null;
    if (actual === contenido) continue;
    cambios++;
    if (revisar) { console.log(`cambiaría: skills/${rel}`); continue; }
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    fs.writeFileSync(ruta, contenido);
    console.log(`escrito: skills/${rel}`);
  }
  if (revisar && cambios) process.exitCode = 1;
  if (!cambios) console.log('Sin cambios.');
}

