#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// escaner.mjs: marca qué acciones de tu lista cumplen hoy una regla de precio y volumen. Solo lee datos; no recomienda.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AQUI, AVISO_EJEMPLO, NO_ASESORIA, RANGO_INICIAL_MIN, ErrorUso,
  leerArgs, principal, imprimir, proyectoDe, cargarEnv, leerJson, escribirJson, leerLista, carpetaSesion, carpetaEstado,
  ahoraNY, cargarCalendario, estadoMercado, avisosCalendario, aMin, aHora, sumarDias, dosHoras,
  atr, sma, mediana, media, redondear, colchonDe, barras, activos, leerCsvBarras, fuenteDe, cargarLimites, horarioDe,
  velaDe, marcaDeTiempo,
} from './apoyo.mjs';

const AYUDA = `escaner.mjs: marca qué acciones cumplen hoy una regla de precio y volumen.

Uso:
  node escaner.mjs universo [--universo lista|mercado] [--lista <archivo>]
  node escaner.mjs diario   [--lista <archivo>] [--universo lista|mercado] [--top N]
  node escaner.mjs apertura [--lista <archivo>] [--vela 5|10|15] [--rango-min 30] [--top N]

Opciones comunes:
  --lista <archivo>   Símbolos, uno por renglón (por defecto memoria/lista-base.txt del proyecto).
  --simbolos A,B      Símbolos sueltos (en vez de la lista).
  --csv <archivo>     Velas que tú exportaste (fecha_hora,apertura,maximo,minimo,cierre,volumen); un solo símbolo.
  --offline [dir]     Datos de ejemplo (fixtures/ de la skill o la carpeta dada). Sin red.
  --ahora "AAAA-MM-DD HH:MM"   Hora de Nueva York (pruebas y demos).
  --proyecto <dir>    Carpeta del agente (por defecto la actual).
  --no-escribir       No guarda lista.json.
  --json              Salida en JSON.

Salida: 0 = hay candidatos · 1 = nada cumple o no hay mercado · 2 = error de uso.
${NO_ASESORIA} Marca reglas cumplidas; no dice qué comprar.`;

// ---------------------------------------------------------------------------------------------------------------
// Constantes de las reglas (nuestras; todas en ATR para que valgan igual en una acción quieta que en una nerviosa)
// ---------------------------------------------------------------------------------------------------------------

// 35 velas diarias: alcanzan para la media de 21, el ATR de 14 y margen. Pedimos 60 días de calendario para tenerlas.
const VELAS_DIARIAS = 35;
const DIAS_CALENDARIO = 60;
// Mínimo de velas para evaluar: 21 previas + la de hoy + margen para el impulso de la pausa.
const MIN_VELAS = 26;
// Precio mínimo de 8 USD: más abajo, un centavo de diferencial ya pesa en el stop.
const PRECIO_MIN = 8;
// Volumen de hoy ≥ 0.6 × su mediana de 21 sesiones: que no esté muerta hoy (relativo: con feed iex el volumen es parcial).
const VOL_MIN_REL = 0.6;
const SESIONES_MEDIANA = 21;
// maximo-de-mes: cierre sobre el mayor máximo de 21 sesiones y en el tercio superior del rango del día.
const TERCIO_SUPERIOR = 2 / 3;
// pausa-tras-impulso: avance ≥ 2.5 ATR entre las sesiones −9 y −4 y tres sesiones finales dentro de 1.2 ATR.
const IMPULSO_ATR = 2.5;
const PAUSA_ATR = 1.2;
const PAUSA_SESIONES = 3;
const MEDIA_CORTA = 9;
// rebote-en-media: la media de 21 sube (hoy contra hace 5) y el mínimo de hoy queda a ≤ 0.4 ATR de ella.
const MEDIA_LARGA = 21;
const PENDIENTE_SESIONES = 5;
const TOQUE_ATR = 0.4;
// hueco-con-volumen: abre ≥ 1.0 ATR sobre el cierre previo con volumen ≥ 1.8 × la mediana y no regala el hueco.
const HUECO_ATR = 1.0;
const HUECO_VOL_REL = 1.8;
// Rango inicial válido entre 0.25 % y 4 % del precio: más chico es ruido; más grande deja el stop lejísimos.
const RANGO_MIN_PCT = 0.25;
const RANGO_MAX_PCT = 4;
// La vela que rompe debe traer ≥ 1.2 × el volumen medio de las velas del rango.
const RUPTURA_VOL_REL = 1.2;
// La apertura no corre antes de las 10:10 NY: la primera media hora y una vela más tienen que estar cerradas.
const APERTURA_DESDE = '10:10';
// Universo «lista»: hasta 150 símbolos (opera lo que conoces). Universo «mercado»: 1 a 5 letras, sin puntos.
const MAX_LISTA = 150;
const BOLSAS = new Set(['NYSE', 'NASDAQ', 'ARCA', 'AMEX', 'BATS']);
const TOP_POR_DEFECTO = 40;

// ---------------------------------------------------------------------------------------------------------------
// Reglas diarias (puras, para probarlas una por una)
// ---------------------------------------------------------------------------------------------------------------

export function evaluarDiario(velas) {
  if (velas.length < MIN_VELAS) return { ok: false, motivo: `solo ${velas.length} velas diarias` };
  const hoy = velas.at(-1);
  const previas = velas.slice(0, -1);
  const a = atr(velas, 14);
  const cierres = velas.map((b) => b.c);
  const volMed = mediana(previas.slice(-SESIONES_MEDIANA).map((b) => b.v));
  const volRel = volMed > 0 ? hoy.v / volMed : NaN;
  const base = { precio: hoy.c, atr: redondear(a, 4), vol_rel: redondear(volRel, 2), fecha: hoy.fecha };
  if (hoy.c < PRECIO_MIN) return { ok: false, motivo: `precio ${hoy.c} debajo de ${PRECIO_MIN} USD`, ...base };
  if (!(volRel >= VOL_MIN_REL)) return { ok: false, motivo: `volumen de hoy ${base.vol_rel}× su mediana (mínimo ${VOL_MIN_REL}×)`, ...base };
  const reglas = [];

  // 1. maximo-de-mes
  const maxMes = Math.max(...previas.slice(-SESIONES_MEDIANA).map((b) => b.h));
  const enTercio = hoy.h > hoy.l && (hoy.c - hoy.l) / (hoy.h - hoy.l) >= TERCIO_SUPERIOR;
  if (hoy.c > maxMes && enTercio) reglas.push({ setup: 'maximo-de-mes', nivel: hoy.h, nota: `cerró en ${hoy.c} sobre el máximo de 21 sesiones (${maxMes})` });

  // 2. pausa-tras-impulso: sesiones −9 a −4 contando hoy como 0.
  const n = velas.length - 1;
  const impulso = velas[n - 4].c - velas[n - 9].c;
  const pausa = velas.slice(-PAUSA_SESIONES);
  const anchoPausa = Math.max(...pausa.map((b) => b.h)) - Math.min(...pausa.map((b) => b.l));
  const media9 = sma(cierres, MEDIA_CORTA);
  if (impulso >= IMPULSO_ATR * a && anchoPausa <= PAUSA_ATR * a && hoy.c > media9) {
    reglas.push({ setup: 'pausa-tras-impulso', nivel: Math.max(...pausa.map((b) => b.h)),
      nota: `subió ${redondear(impulso / a, 1)} ATR y lleva ${PAUSA_SESIONES} sesiones dentro de ${redondear(anchoPausa / a, 1)} ATR` });
  }

  // 3. rebote-en-media
  const m21 = sma(cierres, MEDIA_LARGA);
  const m21antes = sma(cierres.slice(0, -PENDIENTE_SESIONES), MEDIA_LARGA);
  if (m21 > m21antes && Math.abs(hoy.l - m21) <= TOQUE_ATR * a && hoy.c > hoy.o && hoy.c > m21) {
    reglas.push({ setup: 'rebote-en-media', nivel: hoy.h, nota: `tocó la media de 21 (${redondear(m21)}) y cerró arriba de ella y de su apertura` });
  }

  // 4. hueco-con-volumen
  const previa = velas[n - 1];
  if (hoy.o >= previa.c + HUECO_ATR * a && volRel >= HUECO_VOL_REL && hoy.c >= hoy.o) {
    reglas.push({ setup: 'hueco-con-volumen', nivel: hoy.h, nota: `abrió ${redondear((hoy.o - previa.c) / a, 1)} ATR arriba del cierre previo con ${base.vol_rel}× volumen` });
  }
  if (!reglas.length) return { ok: false, motivo: 'ninguna regla se cumple', ...base };
  return { ok: true, ...base, setup: reglas[0].setup, nivel: reglas[0].nivel, nota: reglas.map((r) => `${r.setup}: ${r.nota}`).join(' · '), reglas: reglas.map((r) => r.setup) };
}

// ---------------------------------------------------------------------------------------------------------------
// Rango inicial (velas intradía del día, ya ordenadas)
// ---------------------------------------------------------------------------------------------------------------

export function evaluarApertura(velas, { vela, rangoMin = RANGO_INICIAL_MIN, ahoraMin, apertura = '09:30' }) {
  const inicio = aMin(apertura);
  const finRango = inicio + rangoMin;
  const delRango = velas.filter((b) => aMin(b.hora) >= inicio && aMin(b.hora) < finRango);
  if (delRango.length < Math.round(rangoMin / vela)) return { ok: false, motivo: 'faltan velas del rango inicial' };
  const alto = Math.max(...delRango.map((b) => b.h));
  const bajo = Math.min(...delRango.map((b) => b.l));
  const precio = delRango.at(-1).c;
  const anchoPct = ((alto - bajo) / precio) * 100;
  const rango = { alto, bajo, ancho_pct: redondear(anchoPct, 2) };
  if (anchoPct < RANGO_MIN_PCT || anchoPct > RANGO_MAX_PCT) return { ok: false, motivo: `rango de ${rango.ancho_pct} % (válido entre ${RANGO_MIN_PCT} y ${RANGO_MAX_PCT} %)`, rango };
  const volRango = media(delRango.map((b) => b.v));
  const colchon = colchonDe(alto);
  const cerradas = velas.filter((b) => aMin(b.hora) >= finRango && aMin(b.hora) + vela <= ahoraMin);
  for (const b of cerradas) {
    if (b.c >= alto + colchon) {
      const volRel = b.v / volRango;
      if (volRel < RUPTURA_VOL_REL) continue;
      return { ok: true, setup: 'rango-inicial', nivel: alto, precio: b.c, vol_rel: redondear(volRel, 2), rango,
        atr: redondear(atr(velas.filter((x) => aMin(x.hora) + vela <= ahoraMin), 10), 4), hora_senal: aHora(aMin(b.hora) + vela),
        nota: `cerró ${b.c} sobre el máximo del rango (${alto}) en la vela de ${b.hora}` };
    }
  }
  return { ok: false, motivo: 'ninguna vela cerrada rompió el rango con volumen', rango };
}

// ---------------------------------------------------------------------------------------------------------------

function simbolosDe(ops, proyecto) {
  if (ops.simbolos) return String(ops.simbolos).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (ops.universo === 'mercado') {
    const u = leerJson(path.join(carpetaEstado(proyecto), 'universo.json'));
    if (!u) throw new ErrorUso('no hay universo del mercado guardado: corre primero «escaner.mjs universo --universo mercado»');
    return u.simbolos;
  }
  const ruta = ops.lista ? path.resolve(ops.lista) : path.join(proyecto, 'memoria', 'lista-base.txt');
  let lista = leerLista(ruta);
  if (!lista && ops.offline) lista = ['ZZAA', 'ZZAB', 'ZZAC', 'ZZAD', 'ZZAE'];
  if (!lista) throw new ErrorUso(`no encuentro tu lista (${ruta}). Pásala con --lista o --simbolos, o usa --offline`);
  return lista.slice(0, MAX_LISTA);
}

async function cargar(ops, simbolos, vela, desde, hasta) {
  if (ops.csv) {
    if (simbolos.length !== 1) throw new ErrorUso('con --csv indica un solo símbolo con --simbolos');
    return { [simbolos[0]]: leerCsvBarras(path.resolve(ops.csv)).filter((b) => b.fecha >= desde && b.fecha <= hasta) };
  }
  return barras({ simbolos, vela, desde, hasta, ops, aqui: AQUI });
}

function tabla(candidatos) {
  if (!candidatos.length) return '';
  const filas = candidatos.map((c) => `| ${c.simbolo} | cumple la regla ${c.setup} | ${c.nivel} | ${c.precio} | ${c.vol_rel}× | ${c.nota} |`);
  return ['| Símbolo | Regla | Nivel a vigilar | Precio | Vol. relativo | Nota |', '|---|---|---|---|---|---|', ...filas].join('\n');
}

async function cmdUniverso(ops, proyecto) {
  const modo = ops.universo || 'lista';
  if (!['lista', 'mercado'].includes(modo)) throw new ErrorUso('--universo puede ser lista o mercado');
  let simbolos;
  if (modo === 'mercado') {
    const todos = await activos({ ops, aqui: AQUI });
    simbolos = todos.filter((a) => a.tradable && BOLSAS.has(a.exchange) && /^[A-Z]{1,5}$/.test(a.symbol)).map((a) => a.symbol).sort();
  } else simbolos = simbolosDe({ ...ops, universo: 'lista' }, proyecto);
  const salida = { v: 1, hecho_el: marcaDeTiempo(), fuente: modo === 'mercado' ? fuenteDe(ops) : 'lista', universo: modo, simbolos };
  if (!ops['no-escribir'] && modo === 'mercado') escribirJson(path.join(carpetaEstado(proyecto), 'universo.json'), salida);
  const texto = `${ops.offline ? AVISO_EJEMPLO + '\n' : ''}Universo «${modo}»: ${simbolos.length} símbolos.${modo === 'mercado' && !ops['no-escribir'] ? ' Guardado en trabajo/estado/universo.json.' : ''}`;
  imprimir(ops, salida, texto);
  return simbolos.length ? 0 : 1;
}

async function cmdDiario(ops, proyecto, ahora, est) {
  const simbolos = simbolosDe(ops, proyecto);
  const datos = await cargar(ops, simbolos, 'dia', sumarDias(ahora.fecha, -DIAS_CALENDARIO), ahora.fecha);
  const candidatos = [], fallidos = [], descartes = [];
  let datosHasta = null;
  for (const s of simbolos) {
    const velas = (datos[s] || []).slice(-VELAS_DIARIAS);
    if (!velas.length) { fallidos.push({ simbolo: s, motivo: 'sin datos' }); continue; }
    datosHasta = !datosHasta || velas.at(-1).fecha > datosHasta ? velas.at(-1).fecha : datosHasta;
    const r = evaluarDiario(velas);
    if (r.ok) candidatos.push({ simbolo: s, setup: r.setup, nivel: r.nivel, precio: r.precio, vol_rel: r.vol_rel, atr: r.atr, nota: r.nota, reglas: r.reglas });
    else if (/velas diarias/.test(r.motivo)) fallidos.push({ simbolo: s, motivo: r.motivo });
    else descartes.push({ simbolo: s, motivo: r.motivo });
  }
  candidatos.sort((x, y) => y.vol_rel - x.vol_rel);
  const avisos = avisosCalendario(est);
  if (!est.habil) avisos.push(`Hoy no hay mercado (${est.motivo}): uso la última sesión con datos.`);
  return { candidatos: candidatos.slice(0, ops.top ?? TOP_POR_DEFECTO), revisados: simbolos.length, fallidos, descartes, datos_hasta: datosHasta, avisos };
}

async function cmdApertura(ops, proyecto, ahora, est, limites) {
  if (!est.habil) return { sinMercado: `Hoy no hay mercado (${est.motivo}).` };
  const h = horarioDe(limites);
  if (ahora.minutos < aMin(APERTURA_DESDE)) return { sinMercado: `Muy temprano: el rango inicial se mide hasta las 10:00 y la apertura corre desde las ${APERTURA_DESDE} NY.` };
  if (ahora.minutos > aMin(h.hasta)) return { sinMercado: `Ya pasó tu ventana de entradas (hasta las ${h.hasta} NY).` };
  const vela = velaDe(ops);
  const rangoMin = ops['rango-min'] ?? RANGO_INICIAL_MIN;
  if (rangoMin % vela !== 0 || rangoMin < vela) throw new ErrorUso('--rango-min debe ser múltiplo de la vela');
  const simbolos = simbolosDe(ops, proyecto);
  const datos = await cargar(ops, simbolos, vela, ahora.fecha, ahora.fecha);
  const candidatos = [], fallidos = [], descartes = [];
  let datosHasta = null;
  for (const s of simbolos) {
    const velas = (datos[s] || []).filter((b) => b.fecha === ahora.fecha);
    if (!velas.length) { fallidos.push({ simbolo: s, motivo: 'sin velas de hoy' }); continue; }
    const r = evaluarApertura(velas, { vela, rangoMin, ahoraMin: ahora.minutos });
    const ultima = velas.filter((b) => aMin(b.hora) + vela <= ahora.minutos).at(-1);
    if (ultima) { const t = aHora(aMin(ultima.hora) + vela); datosHasta = !datosHasta || t > datosHasta ? t : datosHasta; }
    if (r.ok) candidatos.push({ simbolo: s, setup: r.setup, nivel: r.nivel, precio: r.precio, vol_rel: r.vol_rel, atr: r.atr,
      nota: `${r.nota} (señal ${dosHoras(ahora.fecha, r.hora_senal, h.zona)})`, hora_senal: r.hora_senal, rango: r.rango });
    else if (/faltan velas/.test(r.motivo)) fallidos.push({ simbolo: s, motivo: r.motivo });
    else descartes.push({ simbolo: s, motivo: r.motivo });
  }
  candidatos.sort((x, y) => y.vol_rel - x.vol_rel);
  return { candidatos: candidatos.slice(0, ops.top ?? TOP_POR_DEFECTO), revisados: simbolos.length, fallidos, descartes,
    datos_hasta: datosHasta ? `${ahora.fecha} ${datosHasta}` : null, avisos: avisosCalendario(est), vela, rango_min: rangoMin };
}

const DIRECTO = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (DIRECTO) await principal(async () => {
  const { ops, pos } = leerArgs(process.argv.slice(2), {
    str: ['lista', 'universo', 'simbolos', 'csv'], num: ['top', 'vela', 'rango-min'],
  });
  if (ops.help || !pos.length) { process.stdout.write(AYUDA + '\n'); return ops.help ? 0 : 2; }
  const modo = pos[0];
  if (!['universo', 'diario', 'apertura'].includes(modo)) throw new ErrorUso(`no conozco el modo «${modo}» (universo, diario o apertura)`);
  if (ops.top !== undefined && (!Number.isInteger(ops.top) || ops.top < 1)) throw new ErrorUso('--top es un número entero de 1 en adelante');
  const proyecto = proyectoDe(ops);
  cargarEnv(proyecto);
  if (modo === 'universo') return cmdUniverso(ops, proyecto);

  const ahora = ahoraNY(ops);
  const est = estadoMercado(ahora, cargarCalendario(AQUI));
  const limites = cargarLimites(proyecto);
  const zona = horarioDe(limites).zona;
  const r = modo === 'diario' ? await cmdDiario(ops, proyecto, ahora, est) : await cmdApertura(ops, proyecto, ahora, est, limites);
  if (r.sinMercado) {
    imprimir(ops, { v: 1, modo, candidatos: [], motivo: r.sinMercado }, `${r.sinMercado} No corrí el escáner de apertura.`);
    return 1;
  }
  const fuente = fuenteDe(ops);
  const salida = { v: 1, hecho_el: marcaDeTiempo(), datos_hasta: r.datos_hasta, fuente, modo, universo: ops.universo || 'lista',
    revisados: r.revisados, fallidos: r.fallidos, candidatos: r.candidatos, descartes: r.descartes, avisos: r.avisos };
  if (!ops['no-escribir'] && r.candidatos.length) escribirJson(path.join(carpetaSesion(proyecto, ahora.fecha), 'lista.json'), salida);
  const encabezado = [
    fuente === 'ejemplo' ? AVISO_EJEMPLO : null,
    `Escáner ${modo} · revisé ${r.revisados} · fallaron ${r.fallidos.length} · datos hasta ${r.datos_hasta ?? '[FALTA: sin datos]'} · fuente ${fuente} · ahora ${dosHoras(ahora.fecha, ahora.hora, zona)}`,
    ...r.avisos,
  ].filter(Boolean).join('\n');
  const cuerpo = r.candidatos.length ? tabla(r.candidatos) : 'Nada cumple hoy ninguna regla.';
  imprimir(ops, salida, `${encabezado}\n\n${cuerpo}\n\n${NO_ASESORIA} «Cumple la regla» describe datos; no es una señal de compra.`);
  return r.candidatos.length ? 0 : 1;
});

