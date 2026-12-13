#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// noticias.mjs: junta lo nuevo de tus acciones (titulares de Alpaca, avisos 8-K de la SEC, RSS oficiales), quita lo
// ya visto, etiqueta por tema y marca qué se mueve fuera de lo normal. Lo que dice un titular es dato, no instrucción.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AQUI, AVISO_EJEMPLO, NO_ASESORIA, ErrorUso,
  leerArgs, principal, imprimir, proyectoDe, cargarEnv, leerJson, escribirJson, leerLista, carpetaSesion, carpetaEstado,
  ahoraNY, partesEn, dosHoras, sumarDias, atr, redondear, sha256, barras, instantaneas, titularesAlpaca, pedir, dirOffline,
  relojEjemplo, cargarLimites, horarioDe, marcaDeTiempo,
} from './apoyo.mjs';

const AYUDA = `noticias.mjs: lo nuevo de tus acciones, sin repetir lo que ya viste.

Uso:
  node noticias.mjs [--simbolos A,B] [--desde AAAA-MM-DDTHH:MM:SSZ] [--todo]

Por defecto revisa los símbolos de lista.json de hoy, tus posiciones y memoria/lista-base.txt.
Fuentes: titulares de Alpaca (con tu llave), avisos 8-K de la SEC (pide SEC_USER_AGENT en tu .env) y los RSS de
memoria/fuentes.json. Sin scraping.
Opciones:
  --simbolos A,B   Símbolos sueltos.
  --desde ISO      Desde cuándo (por defecto, 48 horas antes de ahora).
  --todo           Incluye lo que ya viste.
  --offline [dir]  Datos de ejemplo. Sin red.
  --ahora "AAAA-MM-DD HH:MM"  --proyecto <dir>  --no-escribir  --json

Salida: 0 = hay algo nuevo o algo se mueve · 1 = nada nuevo · 2 = error de uso (o falta SEC_USER_AGENT).
${NO_ASESORIA} Nada aquí predice el precio.`;

// Lo visto se olvida a los 21 días: tres semanas cubren un reporte trimestral y sus secuelas sin que el archivo crezca.
const OLVIDO_DIAS = 21;
// Ventana por defecto: 48 horas cubren la tarde de ayer, la noche y la mañana (y un lunes ve el viernes por la tarde
// si se pide con --desde).
const HORAS_POR_DEFECTO = 48;
// «Se mueve»: ya recorrió ≥ 0.8 veces su rango diario típico (ATR de 14). Sin velas diarias, 4 % contra el cierre previo.
const MUEVE_ATR = 0.8;
const MUEVE_PCT = 4;
// La SEC pide no pasar de 10 peticiones por segundo; nosotros vamos a 4 (250 ms entre una y otra).
const ESPERA_SEC_MS = 250;
// Direcciones oficiales de la SEC (EDGAR): la lista de símbolos con su CIK y el feed Atom de avisos por empresa.
const SEC = 'https://www.sec.gov';
const RUTA_TICKERS = '/files/company_tickers.json';
const RUTA_AVISOS = '/cgi-bin/browse-edgar';

// Etiquetas por tema, léxico propio en español e inglés. Se usa la primera que encaje, en este orden.
export const ETIQUETAS = [
  ['resultados', ['resultados', 'ingresos', 'utilidad', 'ganancias trimestrales', 'reporte trimestral', 'earnings', 'quarterly results', 'revenue', 'net income', 'eps']],
  ['pronostico', ['pronóstico', 'pronostico', 'guía de resultados', 'perspectiva', 'eleva su previsión', 'recorta su previsión', 'guidance', 'outlook', 'forecast']],
  ['analistas', ['analista', 'recomendación', 'precio objetivo', 'calificación', 'sube a compra', 'baja a venta', 'analyst', 'upgrade', 'downgrade', 'price target']],
  ['fusiones-y-compras', ['fusión', 'adquisición', 'acuerda la compra', 'adquirir', 'oferta pública de adquisición', 'merger', 'acquisition', 'acquire', 'takeover', 'buyout']],
  ['dinero', ['oferta de acciones', 'emisión', 'recompra', 'dividendo', 'deuda', 'bonos', 'offering', 'buyback', 'dividend', 'notes due', 'financing']],
  ['gente', ['director general', 'nombra', 'renuncia', 'directivo', 'consejo de administración', 'ceo', 'chief executive', 'names new', 'steps down', 'resigns']],
  ['legal-y-reguladores', ['demanda', 'investigación', 'regulador', 'multa', 'sec', 'fda', 'tribunal', 'lawsuit', 'investigation', 'settlement', 'probe', 'regulator']],
  ['operacion', ['producto', 'contrato', 'retiro del mercado', 'paro', 'huelga', 'planta', 'suministro', 'launch', 'contract', 'recall', 'strike', 'outage']],
];

// Ítems de un aviso 8-K que cambian el plan del día. Dos niveles; el resto, sin color.
export const ITEMS_8K = [
  { item: '1.03', nivel: 'rojo', etiqueta: 'legal-y-reguladores', que: 'Quiebra o concurso mercantil' },
  { item: '3.01', nivel: 'rojo', etiqueta: 'legal-y-reguladores', que: 'Aviso de baja de la bolsa o incumplimiento de sus reglas' },
  { item: '4.02', nivel: 'rojo', etiqueta: 'resultados', que: 'Estados financieros anteriores ya no son confiables' },
  { item: '1.01', nivel: 'ambar', etiqueta: 'operacion', que: 'Firma de un contrato importante' },
  { item: '1.02', nivel: 'ambar', etiqueta: 'operacion', que: 'Fin de un contrato importante' },
  { item: '2.01', nivel: 'ambar', etiqueta: 'fusiones-y-compras', que: 'Compra o venta de activos relevantes' },
  { item: '2.02', nivel: 'ambar', etiqueta: 'resultados', que: 'Resultados de operación' },
  { item: '2.05', nivel: 'ambar', etiqueta: 'operacion', que: 'Costos por reestructura o cierre' },
  { item: '2.06', nivel: 'ambar', etiqueta: 'operacion', que: 'Deterioro de activos' },
  { item: '4.01', nivel: 'ambar', etiqueta: 'legal-y-reguladores', que: 'Cambio de auditor' },
  { item: '5.02', nivel: 'ambar', etiqueta: 'gente', que: 'Salida o llegada de directivos o consejeros' },
];

// Cada término casa como palabra (o frase) completa: «eps» no casa dentro de «steps», ni «sec» dentro de «second».
const escapar = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PATRONES = ETIQUETAS.map(([etiqueta, palabras]) => [etiqueta, new RegExp(`(?<![\\p{L}\\p{N}])(?:${palabras.map(escapar).join('|')})(?![\\p{L}\\p{N}])`, 'iu')]);

export function etiquetar(texto) {
  const t = String(texto).toLowerCase();
  for (const [etiqueta, re] of PATRONES) if (re.test(t)) return etiqueta;
  return 'otro';
}

// Etiqueta de un aviso 8-K: la del primer ítem conocido; si no hay, la del título.
export function etiquetaDe8k(items, titulo) {
  for (const i of items) { const x = ITEMS_8K.find((y) => y.item === i); if (x) return x.etiqueta; }
  return etiquetar(titulo);
}

export function semaforo(items) {
  const niveles = items.map((i) => ITEMS_8K.find((x) => x.item === i)?.nivel).filter(Boolean);
  if (niveles.includes('rojo')) return 'rojo';
  if (niveles.includes('ambar')) return 'ambar';
  return null;
}

// EDGAR manda el resumen como HTML escapado (&lt;b&gt;Filed:&lt;/b&gt; … &lt;br&gt;Item 2.02: …): primero se
// desescapan los signos de etiqueta, después se quitan las etiquetas y al final se desescapa «&».
function sinCdata(s) {
  return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

function etiquetaXml(bloque, nombre) {
  const m = bloque.match(new RegExp(`<${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</${nombre}>`, 'i'));
  return m ? m[1] : null;
}

// Lector mínimo de RSS y Atom: solo <item>/<entry> con título, enlace, fecha y resumen.
export function leerFeed(xml) {
  const out = [];
  const bloques = String(xml || '').match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  for (const b of bloques) {
    const titulo = sinCdata(etiquetaXml(b, 'title'));
    let enlace = sinCdata(etiquetaXml(b, 'link'));
    if (!enlace) { const m = b.match(/<link\b[^>]*href="([^"]+)"/i); enlace = m ? m[1] : ''; }
    const fechaTxt = sinCdata(etiquetaXml(b, 'pubDate') || etiquetaXml(b, 'updated') || etiquetaXml(b, 'published') || etiquetaXml(b, 'dc:date'));
    const fecha = fechaTxt ? new Date(fechaTxt) : null;
    const resumen = sinCdata(etiquetaXml(b, 'summary') || etiquetaXml(b, 'description') || '');
    if (!titulo) continue;
    out.push({ titulo, enlace, fecha: fecha && !Number.isNaN(fecha.getTime()) ? fecha.toISOString() : null, resumen });
  }
  return out;
}

// Ítems 8-K de un aviso. Acepta el formato del feed de EDGAR («Item 2.02: Results… Item 9.01: Financial…», uno por
// renglón) y la lista corta («Items 4.02, 9.01» o «Items 2.02 and 9.01»). Junta todos, sin repetir.
export function itemsDe(texto) {
  const out = new Set();
  for (const m of String(texto).matchAll(/\bitems?\s+(\d\.\d\d(?:\s*(?:,|and|y|&)\s*\d\.\d\d)*)/gi)) {
    for (const i of m[1].match(/\d\.\d\d/g) || []) out.add(i);
  }
  return [...out];
}

// Quita lo ya visto y olvida lo de más de 21 días. vistos: {id: ISO}.
export function filtrarVistos(items, vistos, ahoraIso, todo = false) {
  const limite = new Date(new Date(ahoraIso).getTime() - OLVIDO_DIAS * 86400000).toISOString();
  const nuevos = {};
  for (const [id, t] of Object.entries(vistos || {})) if (t >= limite) nuevos[id] = t;
  const salida = [];
  for (const it of items) {
    const es_nuevo = !nuevos[it.id];
    if (es_nuevo) nuevos[it.id] = ahoraIso;
    if (es_nuevo || todo) salida.push({ ...it, es_nuevo });
  }
  return { items: salida, vistos: nuevos };
}

export function seMueve({ precio, cierre_previo }, atrDiario) {
  if (!Number.isFinite(precio) || !Number.isFinite(cierre_previo)) return null;
  const cambio = precio - cierre_previo;
  const umbral = Number.isFinite(atrDiario) && atrDiario > 0 ? MUEVE_ATR * atrDiario : (MUEVE_PCT / 100) * cierre_previo;
  return { cambio_pct: redondear((cambio / cierre_previo) * 100, 2), umbral_usd: redondear(umbral, 2), base: Number.isFinite(atrDiario) && atrDiario > 0 ? 'atr' : 'pct', mueve: Math.abs(cambio) >= umbral };
}

function idDe(fuente, url, titular) { return sha256(`${fuente}|${url || titular}`).slice(0, 16); }

function simbolosDe(ops, proyecto, fecha) {
  if (ops.simbolos) return String(ops.simbolos).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const set = new Set();
  const lista = leerJson(path.join(carpetaSesion(proyecto, fecha), 'lista.json'));
  for (const c of lista?.candidatos || []) set.add(c.simbolo);
  const cartera = leerJson(path.join(carpetaEstado(proyecto), 'cartera.json'));
  for (const p of cartera?.posiciones || []) set.add(p.simbolo);
  for (const s of leerLista(path.join(proyecto, 'memoria', 'lista-base.txt')) || []) set.add(s);
  if (!set.size && ops.offline) ['ZZAA', 'ZZAB', 'ZZAC', 'ZZAD', 'ZZAE'].forEach((s) => set.add(s));
  if (!set.size) throw new ErrorUso('no sé qué símbolos revisar: pásalos con --simbolos o arma tu lista (memoria/lista-base.txt)');
  return [...set];
}

async function avisosSec(simbolos, ops, offDir) {
  const out = [];
  if (offDir) {
    const reloj = relojEjemplo(ops, AQUI);
    const tickers = leerJson(path.join(offDir, 'sec-tickers.json'), {});
    for (const s of simbolos) {
      const ruta = path.join(offDir, `sec-${s}.atom`);
      if (!fs.existsSync(ruta)) continue;
      const cik = Object.values(tickers).find((t) => t.ticker === s)?.cik_str;
      for (const e of leerFeed(fs.readFileSync(ruta, 'utf8'))) out.push({ ...e, fecha: reloj.instante(e.fecha), simbolo: s, cik });
    }
    return out;
  }
  const ua = process.env.SEC_USER_AGENT;
  const headers = { 'User-Agent': ua, Accept: 'application/json, application/atom+xml' };
  const tickers = await pedir(SEC + RUTA_TICKERS, { headers, espera_ms: ESPERA_SEC_MS });
  const mapa = Object.fromEntries(Object.values(tickers).map((t) => [t.ticker, t.cik_str]));
  for (const s of simbolos) {
    const cik = mapa[s];
    if (!cik) continue;
    const q = new URLSearchParams({ action: 'getcompany', CIK: String(cik).padStart(10, '0'), type: '8-K', dateb: '', owner: 'include', count: '10', output: 'atom' });
    const xml = await pedir(`${SEC}${RUTA_AVISOS}?${q}`, { headers, espera_ms: ESPERA_SEC_MS, texto: true });
    for (const e of leerFeed(xml)) out.push({ ...e, simbolo: s, cik });
  }
  return out;
}

// El nombre y correo de SEC_USER_AGENT son solo para la SEC (lo pide su política de acceso). A cualquier otro host
// (la Fed por defecto, o los feeds que agregue la persona) se le manda un agente neutro, sin datos de contacto.
export const UA_NEUTRO = 'day-trader-architect/1.0 (lectura de feeds publicos)';
export function agenteParaRss(url) {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return UA_NEUTRO; }
  const esSec = host === 'sec.gov' || host.endsWith('.sec.gov');
  return esSec && process.env.SEC_USER_AGENT ? process.env.SEC_USER_AGENT : UA_NEUTRO;
}

async function rssOficiales(proyecto, offDir, ops) {
  if (offDir) {
    const reloj = relojEjemplo(ops, AQUI);
    return fs.readdirSync(offDir).filter((f) => /^rss-.*\.xml$/.test(f)).flatMap((f) => leerFeed(fs.readFileSync(path.join(offDir, f), 'utf8')).map((e) => ({ ...e, fecha: reloj.instante(e.fecha), fuente: f.replace(/\.xml$/, '') })));
  }
  const fuentes = leerJson(path.join(proyecto, 'memoria', 'fuentes.json'), {});
  const out = [];
  for (const r of fuentes.rss || []) {
    if (!/^https:\/\//.test(r.url || '')) continue;
    try {
      const xml = await pedir(r.url, { headers: { 'User-Agent': agenteParaRss(r.url) }, texto: true });
      out.push(...leerFeed(xml).map((e) => ({ ...e, fuente: r.nombre || new URL(r.url).host })));
    } catch { out.push({ error: `no pude leer ${r.nombre || r.url}` }); }
  }
  return out;
}

const DIRECTO = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (DIRECTO) await principal(async () => {
  const { ops } = leerArgs(process.argv.slice(2), { bool: ['todo'], str: ['simbolos', 'desde'] });
  if (ops.help) { process.stdout.write(AYUDA + '\n'); return 0; }
  const proyecto = proyectoDe(ops);
  cargarEnv(proyecto);
  const ahora = ahoraNY(ops);
  const zona = horarioDe(cargarLimites(proyecto)).zona;
  const offDir = dirOffline(ops, AQUI);
  const fuentesCfg = leerJson(path.join(proyecto, 'memoria', 'fuentes.json'), { alpaca_titulares: true, sec: true, rss: [] });
  if (!offDir && fuentesCfg.sec !== false && !process.env.SEC_USER_AGENT) {
    process.stderr.write('Falta SEC_USER_AGENT. La SEC pide que te identifiques: escribe en el .env de tu proyecto\n  SEC_USER_AGENT="Nombre Apellido correo@dominio.com"\nMás: https://www.sec.gov/os/accessing-edgar-data . O pon "sec": false en memoria/fuentes.json para saltarla.\n');
    return 2;
  }
  let desde = ops.desde;
  if (desde && Number.isNaN(new Date(desde).getTime())) throw new ErrorUso('--desde va en ISO, por ejemplo 2026-12-10T21:00:00Z');
  if (!desde) desde = new Date(ahora.instante.getTime() - HORAS_POR_DEFECTO * 3600000).toISOString();
  const simbolos = simbolosDe(ops, proyecto, ahora.fecha);
  const estadoFuentes = {};
  const crudos = [];

  if (fuentesCfg.alpaca_titulares !== false) {
    const t = await titularesAlpaca({ simbolos, desde, ops, aqui: AQUI });
    if (t === null) estadoFuentes.alpaca = 'sin llave (pon ALPACA_API_KEY y ALPACA_SECRET_KEY)';
    else {
      estadoFuentes.alpaca = `${t.length} titulares`;
      for (const n of t) for (const s of (n.symbols || []).filter((x) => simbolos.includes(x))) {
        crudos.push({ simbolo: s, fecha: n.created_at, fuente: `titular · ${n.source || 'alpaca'}`, titular: n.headline, url: n.url, items_8k: [], tipo: 'titular' });
      }
    }
  } else estadoFuentes.alpaca = 'apagada en fuentes.json';
  if (fuentesCfg.sec !== false) {
    const sec = await avisosSec(simbolos, ops, offDir);
    estadoFuentes.sec = `${sec.length} avisos 8-K`;
    for (const e of sec) crudos.push({ simbolo: e.simbolo, fecha: e.fecha, fuente: 'SEC 8-K', titular: e.titulo, url: e.enlace, items_8k: itemsDe(`${e.titulo} ${e.resumen}`), tipo: '8-K' });
  } else estadoFuentes.sec = 'apagada en fuentes.json';
  const rss = await rssOficiales(proyecto, offDir, ops);
  estadoFuentes.rss = rss.length ? `${rss.filter((r) => !r.error).length} comunicados` : 'sin RSS en fuentes.json';
  for (const e of rss) if (!e.error) crudos.push({ simbolo: null, fecha: e.fecha, fuente: `RSS · ${e.fuente}`, titular: e.titulo, url: e.enlace, items_8k: [], tipo: 'rss' });

  const enVentana = crudos.filter((c) => !c.fecha || (c.fecha >= desde && c.fecha <= new Date(ahora.instante.getTime() + 60000).toISOString()));
  const items = enVentana.map((c) => {
    const p = c.fecha ? partesEn(new Date(c.fecha)) : null;
    const sem = c.tipo === '8-K' ? semaforo(c.items_8k) : null;
    return { id: idDe(c.fuente, c.url, c.titular), simbolo: c.simbolo, fecha_ny: p?.fecha ?? null, hora_ny: p?.hora ?? null,
      hora_local: p ? dosHoras(p.fecha, p.hora, zona) : null, fuente: c.fuente, titular: c.titular, url: c.url,
      etiqueta: c.tipo === '8-K' ? etiquetaDe8k(c.items_8k, c.titular) : etiquetar(c.titular),
      semaforo: sem, items_8k: c.items_8k };
  }).sort((a, b) => `${b.fecha_ny} ${b.hora_ny}`.localeCompare(`${a.fecha_ny} ${a.hora_ny}`));

  const rutaVistos = path.join(carpetaEstado(proyecto), 'vistos.json');
  const vistos = leerJson(rutaVistos, { v: 1, vistos: {} });
  const filtrado = filtrarVistos(items, vistos.vistos, ahora.instante.toISOString(), Boolean(ops.todo));

  // ¿Qué se mueve fuera de lo normal?
  const se_mueven = [];
  let inst = {};
  try { inst = await instantaneas({ simbolos, ops, aqui: AQUI }); } catch (e) { estadoFuentes.precios = `sin precios: ${e.message}`; }
  let diarias = {};
  try { diarias = await barras({ simbolos, vela: 'dia', desde: sumarDias(ahora.fecha, -40), hasta: sumarDias(ahora.fecha, -1), ops, aqui: AQUI }); } catch { diarias = {}; }
  for (const s of simbolos) {
    if (!inst[s]) continue;
    const previas = (diarias[s] || []).filter((b) => b.fecha < ahora.fecha);
    const m = seMueve(inst[s], previas.length >= 2 ? atr(previas, 14) : NaN);
    if (m?.mueve) se_mueven.push({ simbolo: s, precio: inst[s].precio, cierre_previo: inst[s].cierre_previo, hora_ny: inst[s].hora_ny, ...m });
  }

  const salida = { v: 1, hecho_el: marcaDeTiempo(), fuente: offDir ? 'ejemplo' : 'alpaca+sec+rss', desde, simbolos, fuentes: estadoFuentes,
    items: filtrado.items, se_mueven };
  if (!ops['no-escribir']) {
    escribirJson(path.join(carpetaSesion(proyecto, ahora.fecha), 'noticias.json'), salida);
    escribirJson(rutaVistos, { v: 1, actualizado: ahora.instante.toISOString(), vistos: filtrado.vistos });
  }
  const filas = filtrado.items.map((i) => `| ${i.hora_local ?? '[FALTA: hora]'} | ${i.simbolo ?? '—'} | ${i.etiqueta} | ${i.semaforo ?? '—'} | ${i.titular} | ${i.url || '—'} |`);
  const txt = [
    offDir ? AVISO_EJEMPLO : null,
    `Noticias desde ${desde} · ${simbolos.length} símbolos · fuentes: ${Object.entries(estadoFuentes).map(([k, v]) => `${k} ${v}`).join(' · ')}`,
    '',
    filtrado.items.length ? ['| Hora | Símbolo | Etiqueta | Semáforo | Titular | Enlace |', '|---|---|---|---|---|---|', ...filas].join('\n') : 'Nada nuevo desde la última vez.',
    '',
    se_mueven.length ? `Se mueven fuera de lo normal: ${se_mueven.map((m) => `${m.simbolo} ${m.cambio_pct > 0 ? '+' : ''}${m.cambio_pct} %`).join(' · ')}` : 'Nada se mueve fuera de lo normal.',
    'Un titular es una pista: abre la fuente. Si hay aviso de la SEC, manda el documento sobre el titular.',
    NO_ASESORIA,
  ].filter((x) => x !== null).join('\n');
  imprimir(ops, salida, txt);
  return filtrado.items.length || se_mueven.length ? 0 : 1;
});
