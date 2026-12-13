#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// entrada.mjs: dice si una vela CERRADA confirmó un nivel. Solo lee; nunca llama a ticket ni a un broker.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AQUI, AVISO_EJEMPLO, NO_ASESORIA, RANGO_INICIAL_MIN, ErrorUso,
  leerArgs, principal, imprimir, proyectoDe, cargarEnv, leerJson, escribirJson, carpetaSesion,
  ahoraNY, cargarCalendario, estadoMercado, avisosCalendario, aMin, aHora, dosHoras, enZona, nyAInstante,
  mediana, media, vwap, redondear, colchonDe, barras, leerCsvBarras, fuenteDe, cargarLimites, horarioDe, velaDe, simboloDe,
  marcaDeTiempo,
} from './apoyo.mjs';

const AYUDA = `entrada.mjs: confirma con una vela cerrada que un nivel se rompió.

Uso:
  node entrada.mjs revisar --simbolo ZZAA [--setup rango-inicial|nivel|vwap] [--nivel 41.20]
  node entrada.mjs vigilar --simbolo ZZAA [...]   (una línea JSON por vela; termina al disparar o al vencer)

Opciones:
  --setup             rango-inicial (por defecto, o el de lista.json), nivel o vwap.
  --nivel X           Nivel que das tú (setup nivel). Sin --nivel se usa el de lista.json y la salida lo dice.
  --vela 5|10|15      Minutos por vela (10 por defecto).
  --sin-volumen       No exige volumen en la vela que rompe.
  --csv <archivo>     Velas que exportaste tú (fecha_hora,apertura,maximo,minimo,cierre,volumen).
  --offline [dir]     Datos de ejemplo. Sin red.
  --ahora "AAAA-MM-DD HH:MM"   Hora de Nueva York (pruebas y demos).
  --max-vueltas N     vigilar: corta tras N velas (pruebas).
  --proyecto <dir>  --sesion AAAA-MM-DD  --no-escribir  --json

Salida: 0 = disparada · 1 = esperando, perseguida, vencida o sin datos · 2 = error de uso.
${NO_ASESORIA} Describe velas; no dice que entres.`;

// La vela que rompe debe traer ≥ 1.2 × la mediana de volumen de las velas del día hasta ahí.
const VOL_REL_MIN = 1.2;
// Si la vela mide más de 2.5 × el rango medio de las previas, ya corrió: entrar ahí es perseguir.
const PERSEGUIDA_X = 2.5;
// vwap: al menos 3 velas cerradas por debajo antes de recuperarlo (si no, es ruido alrededor del precio medio).
const VWAP_DEBAJO_MIN = 3;
// La ventana termina a más tardar 90 minutos antes del cierre: deja tiempo para que el plan se cumpla.
const MIN_ANTES_CIERRE_ENTRADA = 90;
// vigilar despierta 4 segundos después del cierre de cada vela: lo justo para que el proveedor la publique.
const ESPERA_TRAS_CIERRE_S = 4;
const SETUPS = ['rango-inicial', 'nivel', 'vwap'];

export function ventanaDe(est, horario) {
  const cierre = aMin(est.cierra);
  return { desde: horario.desde, hasta: aHora(Math.min(aMin(horario.hasta), cierre - MIN_ANTES_CIERRE_ENTRADA)) };
}

// velas: las del día, ordenadas. Devuelve el estado y la vela que decide (si la hay).
export function evaluar(velas, { setup, nivel, vela, ahoraMin, ventana, sinVolumen = false, rangoMin = RANGO_INICIAL_MIN, apertura = '09:30' }) {
  const cerradas = velas.filter((b) => aMin(b.hora) + vela <= ahoraMin);
  if (!cerradas.length) return { estado: 'sin-datos', motivo: 'todavía no hay velas cerradas de hoy' };
  const desde = aMin(ventana.desde), hasta = aMin(ventana.hasta);
  let rango = null;
  if (setup === 'rango-inicial') {
    const fin = aMin(apertura) + rangoMin;
    const del = cerradas.filter((b) => aMin(b.hora) < fin);
    if (del.length < Math.round(rangoMin / vela)) {
      return { estado: 'sin-datos', motivo: 'el rango inicial todavía no termina' };
    }
    rango = { alto: Math.max(...del.map((b) => b.h)), bajo: Math.min(...del.map((b) => b.l)) };
    nivel = rango.alto;
  }
  if (setup !== 'vwap' && !Number.isFinite(nivel)) return { estado: 'sin-datos', motivo: 'falta el nivel' };
  let debajo = 0;
  let ultimoNivel = nivel;
  // Con un nivel tuyo, una ruptura necesita al menos un cierre anterior por debajo: si el precio ya venía arriba desde
  // la primera vela, no hay nada que confirmar.
  let huboDebajo = setup !== 'nivel';
  for (let i = 0; i < cerradas.length; i++) {
    const b = cerradas[i];
    const previas = cerradas.slice(0, i);
    const cierreMin = aMin(b.hora) + vela;
    let nivelAqui = nivel;
    if (setup === 'vwap') {
      nivelAqui = vwap(cerradas.slice(0, i + 1));
      ultimoNivel = nivelAqui;
      const yaAbajo = debajo;
      debajo = b.c < nivelAqui ? debajo + 1 : 0;
      if (b.c < nivelAqui || yaAbajo < VWAP_DEBAJO_MIN) continue;
    }
    if (setup === 'rango-inicial' && aMin(b.hora) < aMin(apertura) + rangoMin) continue;
    const yaHabiaDebajo = huboDebajo;
    if (b.c < nivelAqui) huboDebajo = true;
    if (cierreMin < desde || cierreMin > hasta) continue;
    const colchon = colchonDe(nivelAqui);
    if (b.c < nivelAqui + colchon || !yaHabiaDebajo) continue;
    // La vela confirma el nivel. ¿Ya corrió demasiado?
    const rangoMedio = media(previas.map((x) => x.h - x.l));
    const tam = b.h - b.l;
    const base = { nivel: redondear(nivelAqui, 4), colchon, rango, vela: b, hora_cierre: aHora(cierreMin) };
    if (previas.length && tam > PERSEGUIDA_X * rangoMedio) {
      return { ...base, estado: 'perseguida', motivo: `la vela mide ${redondear(tam / rangoMedio, 1)} veces el rango medio: ya corrió` };
    }
    const volMed = mediana(previas.map((x) => x.v));
    const volRel = volMed > 0 ? b.v / volMed : NaN;
    // Sin velas previas no hay mediana de volumen: sin volumen medible no se dispara (salvo --sin-volumen).
    if (!sinVolumen && !(volRel >= VOL_REL_MIN)) continue;
    return { ...base, estado: 'disparada', vol_rel: Number.isFinite(volRel) ? redondear(volRel, 2) : null, precio_referencia: b.c };
  }
  const ultima = cerradas.at(-1);
  if (!huboDebajo) return { estado: 'ya-arriba', motivo: `el precio ya estaba arriba de ${nivel} desde la primera vela de hoy: no hubo un cierre por debajo, así que no hay ruptura que confirmar`, nivel, rango };
  if (ahoraMin > hasta) return { estado: 'vencida', motivo: `pasó la ventana (hasta las ${ventana.hasta} NY) sin confirmación`, nivel: ultimoNivel, rango };
  const objetivo = Number.isFinite(ultimoNivel) ? ultimoNivel + colchonDe(ultimoNivel) : NaN;
  return { estado: 'esperando', nivel: redondear(ultimoNivel, 4), rango, colchon: colchonDe(ultimoNivel), ultima,
    distancia_usd: redondear(objetivo - ultima.c, 2), distancia_pct: redondear(((objetivo - ultima.c) / ultima.c) * 100, 2) };
}

function nivelDeLista(proyecto, fecha, simbolo) {
  const lista = leerJson(path.join(carpetaSesion(proyecto, fecha), 'lista.json'));
  return lista?.candidatos?.find((c) => c.simbolo === simbolo) || null;
}

async function velasDeHoy(ops, simbolo, vela, fecha) {
  if (ops.csv) return leerCsvBarras(path.resolve(ops.csv)).filter((b) => b.fecha === fecha);
  const d = await barras({ simbolos: [simbolo], vela, desde: fecha, hasta: fecha, ops, aqui: AQUI });
  return (d[simbolo] || []).filter((b) => b.fecha === fecha);
}

async function revisar(ops, ctx, ahora) {
  const { simbolo, vela, setup, nivelDado, nivelDe, zona, est, ventana, proyecto, previo } = ctx;
  if (previo && previo.estado === 'disparada' && previo.setup === setup) {
    return { ...previo, nota: 'Ya hubo disparo hoy para este símbolo: un disparo por día.' };
  }
  const velas = await velasDeHoy(ops, simbolo, vela, ahora.fecha);
  const r = evaluar(velas, { setup, nivel: nivelDado, vela, ahoraMin: ahora.minutos, ventana, sinVolumen: Boolean(ops['sin-volumen']) });
  const v = r.vela;
  const salida = {
    v: 1, hecho_el: marcaDeTiempo(), fuente: fuenteDe(ops), simbolo, fecha: ahora.fecha, setup,
    nivel: r.nivel ?? nivelDado ?? null, nivel_de: nivelDe ?? null, colchon: r.colchon ?? null, estado: r.estado, motivo: r.motivo ?? null,
    vela: v ? { inicio: v.hora, cierre: r.hora_cierre, o: v.o, h: v.h, l: v.l, c: v.c, v: v.v } : null,
    precio_referencia: r.precio_referencia ?? null, vol_rel: r.vol_rel ?? null,
    hora_ny: r.hora_cierre ?? null, hora_local: r.hora_cierre && zona ? enZona(ahora.fecha, r.hora_cierre, zona) : null,
    distancia_usd: r.distancia_usd ?? null, distancia_pct: r.distancia_pct ?? null, rango: r.rango ?? null,
    ventana, vela_min: vela, datos_hasta: velas.length ? `${ahora.fecha} ${aHora(Math.min(ahora.minutos, aMin(velas.at(-1).hora) + vela))}` : null,
    avisos: avisosCalendario(est),
  };
  if (!ops['no-escribir'] && ['disparada', 'perseguida', 'esperando', 'vencida'].includes(r.estado)) {
    escribirJson(path.join(carpetaSesion(proyecto, ahora.fecha), `entrada-${simbolo}.json`), salida);
  }
  return salida;
}

// De dónde salió el nivel cuando no lo calculó el script: así nadie confunde el de lista.json con uno dictado.
export const ORIGEN_NIVEL = { '--nivel': 'nivel que diste con --nivel', 'lista.json': 'nivel tomado de lista.json (no diste --nivel)' };

export function texto(s, zona, offline) {
  const origen = ORIGEN_NIVEL[s.nivel_de];
  const cab = `${offline ? `${AVISO_EJEMPLO}\n` : ''}${origen && s.estado !== 'sin-datos' ? `${origen.charAt(0).toUpperCase()}${origen.slice(1)}: ${s.nivel}.\n` : ''}`;
  const hora = (h) => (h ? dosHoras(s.fecha, h, zona) : '[FALTA: hora]');
  switch (s.estado) {
    case 'disparada':
      return `${cab}${s.simbolo} · ${s.setup} · DISPARADA: la vela de ${s.vela.inicio} cerró en ${s.vela.c} sobre ${s.nivel} + colchón ${s.colchon} (cierre de la vela ${hora(s.hora_ny)}; volumen ${s.vol_rel ?? '—'}× la mediana).\nPrecio de referencia: ${s.precio_referencia}. ${s.nota ?? ''}\nSiguiente: salida.`;
    case 'perseguida':
      return `${cab}${s.simbolo} · ${s.setup} · PERSEGUIDA: la vela de ${s.vela.inicio} cerró en ${s.vela.c}, pero ${s.motivo}. No cuenta como disparo.`;
    case 'esperando':
      return `${cab}${s.simbolo} · ${s.setup} · ESPERANDO: falta ${s.distancia_usd} USD (${s.distancia_pct} %) para cerrar sobre ${s.nivel} + colchón ${s.colchon}. Ventana hasta las ${s.ventana.hasta} NY. Puedo vigilarlo en segundo plano: solo avisa.`;
    case 'vencida':
      return `${cab}${s.simbolo} · ${s.setup} · VENCIDA: ${s.motivo}.`;
    case 'ya-arriba':
      return `${cab}${s.simbolo} · ${s.setup} · YA ESTABA ARRIBA: ${s.motivo}. Elige otro nivel o espera a que el precio regrese.`;
    default:
      return `${cab}${s.simbolo} · SIN DATOS: ${s.motivo ?? 'no hay velas'}.`;
  }
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const DIRECTO = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (DIRECTO) await principal(async () => {
  const { ops, pos } = leerArgs(process.argv.slice(2), {
    bool: ['sin-volumen'], str: ['simbolo', 'setup', 'csv'], num: ['nivel', 'vela', 'max-vueltas'],
  });
  if (ops.help || !pos.length) { process.stdout.write(AYUDA + '\n'); return ops.help ? 0 : 2; }
  const sub = pos[0];
  if (!['revisar', 'vigilar'].includes(sub)) throw new ErrorUso(`no conozco «${sub}» (revisar o vigilar)`);
  const simbolo = simboloDe(ops);
  const proyecto = proyectoDe(ops);
  cargarEnv(proyecto);
  const vela = velaDe(ops);
  let ahora = ahoraNY(ops);
  if (ops.sesion && ops.sesion !== ahora.fecha) throw new ErrorUso('--sesion distinta de hoy: entrada solo revisa la sesión en curso (usa --ahora para otra fecha)');
  const cal = cargarCalendario(AQUI);
  const est = estadoMercado(ahora, cal);
  const limites = cargarLimites(proyecto);
  const horario = horarioDe(limites);
  const deLista = nivelDeLista(proyecto, ahora.fecha, simbolo);
  const setup = ops.setup || (deLista?.setup === 'rango-inicial' ? 'rango-inicial' : deLista ? 'nivel' : 'rango-inicial');
  if (!SETUPS.includes(setup)) throw new ErrorUso('--setup puede ser rango-inicial, nivel o vwap');
  let nivelDado = ops.nivel;
  let nivelDe = Number.isFinite(nivelDado) ? '--nivel' : null;
  if (setup === 'nivel' && !Number.isFinite(nivelDado)) { nivelDado = deLista?.nivel; nivelDe = Number.isFinite(nivelDado) ? 'lista.json' : null; }
  if (setup === 'nivel' && !Number.isFinite(nivelDado)) throw new ErrorUso('con --setup nivel dime el nivel con --nivel (o que esté en lista.json)');
  if (Number.isFinite(nivelDado) && nivelDado <= 0) throw new ErrorUso('--nivel es un precio mayor que 0');
  if (!est.habil) {
    const s = { v: 1, simbolo, fecha: ahora.fecha, setup, estado: 'sin-datos', motivo: `hoy no hay mercado (${est.motivo})` };
    imprimir(ops, s, `${simbolo} · hoy no hay mercado (${est.motivo}).`);
    return 1;
  }
  const ventana = ventanaDe(est, horario);
  const rutaPrevio = path.join(carpetaSesion(proyecto, ahora.fecha), `entrada-${simbolo}.json`);
  const ctx = { simbolo, vela, setup, nivelDado, nivelDe, zona: horario.zona, est, ventana, proyecto, previo: leerJson(rutaPrevio) };

  if (sub === 'revisar') {
    const s = await revisar(ops, ctx, ahora);
    imprimir(ops, s, `${texto(s, horario.zona, ops.offline)}\n${NO_ASESORIA}`);
    return s.estado === 'disparada' ? 0 : 1;
  }

  // vigilar: una línea JSON por vela cerrada. Con --ahora el reloj es simulado (avanza una vela por vuelta).
  const max = ops['max-vueltas'] ?? Infinity;
  const simulado = Boolean(ops.ahora);
  for (let vuelta = 0; vuelta < max; vuelta++) {
    const s = await revisar({ ...ops, json: true }, ctx, ahora);
    process.stdout.write(JSON.stringify({ hora_ny: ahora.hora, estado: s.estado, nivel: s.nivel, cierre: s.vela?.c ?? null,
      distancia_usd: s.distancia_usd }) + '\n');
    if (s.estado === 'disparada') return 0;
    if (['vencida', 'perseguida', 'ya-arriba'].includes(s.estado)) return 1;
    ctx.previo = null;
    const proximo = (Math.floor(ahora.minutos / vela) + 1) * vela;
    if (simulado) {
      ahora = { ...ahora, minutos: proximo, hora: aHora(proximo), instante: nyAInstante(ahora.fecha, aHora(proximo)) };
    } else {
      const objetivo = nyAInstante(ahora.fecha, aHora(proximo)).getTime() + ESPERA_TRAS_CIERRE_S * 1000;
      await dormir(Math.max(1000, objetivo - Date.now()));
      ahora = ahoraNY({});
    }
  }
  return 1;
});
