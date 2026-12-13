#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// simulador.mjs: repite miles de veces el resto de la sesión con bloques de velas reales recientes y cuenta qué
// tan seguido el plan llegó primero al objetivo, al stop o a la hora de salida. Describe el pasado; no predice.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AQUI, AVISO_EJEMPLO, NO_ASESORIA, COSTO_BPS, ErrorUso, ErrorDatos,
  leerArgs, principal, imprimir, proyectoDe, cargarEnv, leerJson, escribirJson, carpetaSesion,
  ahoraNY, cargarCalendario, estadoMercado, aMin, aHora, sumarDias,
  media, percentil, desviacion, redondear, mulberry32, semillaDe, barras, leerCsvBarras, fuenteDe, cargarLimites, horarioDe,
  simboloDe, marcaDeTiempo,
} from './apoyo.mjs';

const AYUDA = `simulador.mjs: Monte Carlo por bloques del resto de la sesión para un plan.

Uso:
  node simulador.mjs --simbolo ZZAA [--replicas 6000] [--semilla N] [--sesiones 45] [--bloque 3] [--costo-bps 3]
  node simulador.mjs --simbolo ZZAA --entrada 41.30 --stop 40.96 --objetivo 41.84 --hora 10:10

Lee plan-<SIM>.json de la sesión (de la skill salida) o toma --entrada/--stop/--objetivo/--hora.
Opciones:
  --replicas N    Réplicas (6000 por defecto).
  --semilla N     Semilla (por defecto se deriva del símbolo y la fecha; siempre se imprime).
  --sesiones N    Sesiones completas de historia (45 por defecto; mínimo 25).
  --bloque N      Velas seguidas por bloque (3 por defecto).
  --costo-bps N   Costo por lado en puntos base (3 por defecto).
  --csv <archivo>  --offline [dir]  --ahora "AAAA-MM-DD HH:MM"  --proyecto <dir>  --sesion AAAA-MM-DD  --no-escribir  --json

Salida: 0 = simulación hecha (cualquier veredicto) · 1 = sin historia suficiente o plan inválido · 2 = error de uso.
${NO_ASESORIA} Describe el pasado reciente; no predice.`;

// Velas de 10 minutos: 39 por sesión completa (09:30 a 16:00).
const VELA = 10;
const VELAS_SESION = 39;
// Una sesión sirve si trae al menos 35 de sus 39 velas. Con el feed gratuito (iex) una vela de 10 minutos sin
// operaciones simplemente no llega; las que faltan se rellenan planas con el cierre anterior. Con más de 4 huecos el
// día dice más del feed que del precio, y no se usa.
const VELAS_MIN_SESION = 35;
// 45 sesiones: unos dos meses de bolsa; bastante para variar sin arrastrar un mercado que ya no es el de hoy.
const SESIONES_POR_DEFECTO = 45;
// Con menos de 25 sesiones los bloques se repiten demasiado y el resultado depende de pocos días.
const SESIONES_MIN = 25;
// 6,000 réplicas: el error de una proporción cercana a 50 % ronda 0.65 puntos; más no cambia el veredicto.
const REPLICAS_POR_DEFECTO = 6000;
// Bloques de 3 velas seguidas: conservan que la volatilidad viene en rachas.
const BLOQUE_POR_DEFECTO = 3;
// Tramos del día (en minutos desde medianoche NY): apertura hasta 11:00, medio, cierre desde 14:30.
const FIN_APERTURA = aMin('11:00');
const INICIO_CIERRE = aMin('14:30');
// Rango de 90 % «si los días hubieran sido otros»: las réplicas se reparten en juegos; cada juego saca, con
// reemplazo, otras tantas sesiones de la historia y simula solo con ellas. La variación entre juegos (sin el ruido
// propio de cada juego) mide cuánto depende el resultado de qué 45 días tocaron. 200 juegos de 30 réplicas: con
// menos juegos el rango salta de una semilla a otra; con menos réplicas por juego el ruido interno tapa la señal.
const JUEGOS = 200;
const REPLICAS_POR_JUEGO_MIN = 20;
// 1.645: cuantil de la normal para un rango central de 90 % (hecho, no elección).
const Z_90 = 1.645;
// Mínimo de réplicas: 10 juegos de 20.
const REPLICAS_MIN = 200;
// Para decir «A favor» al menos 60 % de las réplicas debe resolverse (stop u objetivo) dentro de la ventana. Si la
// mayoría termina por tiempo, el R promedio describe cómo cerró el reloj, no si el plan funciona.
const RESUELTAS_MIN_PCT = 60;
// Veredicto: menos de una décima de R se la comen el deslizamiento y un mal llenado.
const UMBRAL_R = 0.10;
// Si más de 8 % de las réplicas toca stop y objetivo en la misma vela, la vela es gruesa para este stop.
const AMBIGUAS_MAX_PCT = 8;
// Si más de 35 % termina por tiempo, el plan casi nunca se resuelve: se dice.
const TIEMPO_ALTO_PCT = 35;
const BARRAS_HISTOGRAMA = 15;
// Caminos que se guardan para el abanico (p10/p50/p90 por vela): 1,500 es un cuarto de las 6,000 réplicas. Con 1,500
// el p10 de cada vela cae sobre unas 150 muestras, y su error es de centavos frente al ancho del abanico; guardar más
// solo engorda la memoria sin mover el dibujo.
const CAMINOS_ABANICO = 1500;

export const FRASES = { 'a-favor': 'A favor', 'en-contra': 'En contra', 'sin-ventaja': 'Sin ventaja clara' };

export function tramoDe(minuto) { return minuto < FIN_APERTURA ? 0 : minuto >= INICIO_CIERRE ? 2 : 1; }

// Agrupa velas por fecha y se queda con las sesiones normales (09:30 a 16:00) anteriores a la fecha del plan que
// traen al menos VELAS_MIN_SESION velas; las que faltan se rellenan planas con el cierre anterior.
export function sesionesCompletas(velas, fecha, n) {
  const porDia = new Map();
  for (const b of velas) { if (b.fecha < fecha) (porDia.get(b.fecha) || porDia.set(b.fecha, []).get(b.fecha)).push(b); }
  const horas = Array.from({ length: VELAS_SESION }, (_, i) => aHora(aMin('09:30') + i * VELA));
  const dias = [];
  for (const [f, v] of [...porDia.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const porHora = new Map(v.map((b) => [b.hora, b]));
    const presentes = horas.filter((h) => porHora.has(h)).length;
    // Un día de cierre corto (o con velas fuera de horario) no cuenta como sesión normal.
    if (presentes < VELAS_MIN_SESION || v.some((b) => !horas.includes(b.hora))) continue;
    const llenas = [];
    let previo = porHora.get(horas.find((h) => porHora.has(h))).o;
    for (const h of horas) {
      const b = porHora.get(h) || { fecha: f, hora: h, o: previo, h: previo, l: previo, c: previo, v: 0, relleno: true };
      llenas.push(b);
      previo = b.c;
    }
    dias.push({ fecha: f, velas: llenas, huecos: VELAS_SESION - presentes });
  }
  return dias.slice(-n);
}

// Cada vela como cuatro variaciones logarítmicas respecto del cierre anterior. La primera vela del día se mide
// contra su propia apertura: el hueco de la noche no ocurre dentro de una sesión y no debe colarse en los bloques.
export function variaciones(sesiones) {
  return sesiones.map((s) => {
    let previo = s.velas[0].o;
    return s.velas.map((b) => {
      const v = { lo: Math.log(b.o / previo), lh: Math.log(b.h / previo), ll: Math.log(b.l / previo), lc: Math.log(b.c / previo), min: aMin(b.hora) };
      previo = b.c;
      return v;
    });
  });
}

// Recorre una secuencia de variaciones con el plan. Devuelve {fin, salida, ambigua, camino[]}.
function recorrer(pasos, plan, costoBps, guardar) {
  let p = plan.entrada;
  const camino = guardar ? [] : null;
  for (const v of pasos) {
    const o = p * Math.exp(v.lo), h = p * Math.exp(v.lh), l = p * Math.exp(v.ll), c = p * Math.exp(v.lc);
    const tocaStop = l <= plan.stop, tocaObj = h >= plan.objetivo;
    if (tocaStop) {
      if (guardar) camino.push(plan.stop);
      return { fin: 'stop', salida: Math.min(plan.stop, o), ambigua: tocaObj, camino };
    }
    if (tocaObj) {
      if (guardar) camino.push(plan.objetivo);
      // Una orden límite de venta en el objetivo se llena a la apertura si la vela ya abre arriba.
      return { fin: 'objetivo', salida: o > plan.objetivo ? o : plan.objetivo, ambigua: false, camino };
    }
    p = c;
    if (guardar) camino.push(c);
  }
  return { fin: 'tiempo', salida: p, ambigua: false, camino };
}

export function rNeto(salida, plan, costoBps) {
  const riesgo = plan.entrada - plan.stop;
  const costo = ((plan.entrada + salida) * costoBps) / 10000;
  return (salida - plan.entrada - costo) / riesgo;
}

// Minutos de inicio de las velas a simular: desde la hora de entrada hasta la salida por tiempo.
export function slotsRestantes(horaEntrada, planoA, tiempoMax) {
  const fin = Math.min(aMin(planoA), aMin(horaEntrada) + tiempoMax);
  const out = [];
  for (let m = aMin(horaEntrada); m < fin; m += VELA) out.push(m);
  return out;
}

// Índice de bloques por tramo: (día, posición) donde caben `bloque` velas seguidas sin salir del tramo.
function indicePorTramo(hist, dias, bloque) {
  const porTramo = [[], [], []];
  for (const d of dias) {
    const dia = hist[d];
    for (let j = 0; j + bloque - 1 < dia.length; j++) {
      const t = tramoDe(dia[j].min);
      if (tramoDe(dia[j + bloque - 1].min) === t) porTramo[t].push([d, j]);
    }
  }
  return porTramo;
}

export function simular({ plan, hist, replicas, semilla, bloque, costoBps, slots }) {
  const azar = mulberry32(semilla);
  const completo = indicePorTramo(hist, hist.map((_, d) => d), bloque);
  const juegos = Math.max(1, Math.min(JUEGOS, Math.floor(replicas / REPLICAS_POR_JUEGO_MIN)));
  const rs = new Float64Array(replicas);
  const mediasJuego = [], varianzasJuego = [], tamanos = [];
  let nObj = 0, nStop = 0, nTiempo = 0, nAmb = 0;
  const caminos = [];
  let r = 0;
  for (let g = 0; g < juegos; g++) {
    // Las sesiones de este juego: tantas como hay, sacadas con reemplazo.
    const dias = Array.from({ length: hist.length }, () => Math.floor(azar() * hist.length));
    const porTramo = indicePorTramo(hist, dias, bloque);
    const hasta = Math.round(((g + 1) * replicas) / juegos);
    const desde = r;
    for (; r < hasta; r++) {
      const pasos = [];
      let i = 0;
      while (i < slots.length) {
        const t = tramoDe(slots[i]);
        let largo = 1;
        while (largo < bloque && i + largo < slots.length && tramoDe(slots[i + largo]) === t) largo++;
        const fuente = porTramo[t].length ? porTramo[t] : completo[t];
        const [d, j] = fuente[Math.floor(azar() * fuente.length)];
        for (let k = 0; k < largo; k++) pasos.push(hist[d][j + k]);
        i += largo;
      }
      const guardar = r < CAMINOS_ABANICO;
      const res = recorrer(pasos, plan, costoBps, guardar);
      if (guardar) caminos.push(res.camino);
      rs[r] = rNeto(res.salida, plan, costoBps);
      if (res.fin === 'objetivo') nObj++; else if (res.fin === 'stop') nStop++; else nTiempo++;
      if (res.ambigua) nAmb++;
    }
    const delJuego = Array.from(rs.subarray(desde, r));
    mediasJuego.push(media(delJuego));
    varianzasJuego.push(delJuego.length > 1 ? desviacion(delJuego) ** 2 : 0);
    tamanos.push(delJuego.length);
  }
  const lista = Array.from(rs);
  const m = media(lista);
  // Varianza entre juegos menos la parte que es solo ruido de simular pocas réplicas por juego.
  const ruidoInterno = media(varianzasJuego.map((v, k) => v / tamanos[k]));
  const entreJuegos = juegos > 1 ? desviacion(mediasJuego) ** 2 : 0;
  const deLosDias = Math.max(0, entreJuegos - ruidoInterno);
  const ruidoTotal = (lista.length > 1 ? desviacion(lista) ** 2 : 0) / lista.length;
  const se = Math.sqrt(deLosDias + ruidoTotal);
  const min = Math.min(...lista), max = Math.max(...lista);
  const ancho = (max - min) / BARRAS_HISTOGRAMA || 1;
  const histograma = Array.from({ length: BARRAS_HISTOGRAMA }, (_, k) => ({ desde: redondear(min + k * ancho, 2), hasta: redondear(min + (k + 1) * ancho, 2), n: 0 }));
  for (const x of lista) histograma[Math.min(BARRAS_HISTOGRAMA - 1, Math.floor((x - min) / ancho))].n++;
  const abanico = slots.map((minuto, k) => {
    const precios = caminos.map((c) => c[Math.min(k, c.length - 1)]);
    return { hora: aHora(minuto + VELA), p10: redondear(percentil(precios, 10)), p50: redondear(percentil(precios, 50)), p90: redondear(percentil(precios, 90)) };
  });
  return {
    p_objetivo: redondear((nObj / replicas) * 100, 1), p_stop: redondear((nStop / replicas) * 100, 1), p_tiempo: redondear((nTiempo / replicas) * 100, 1),
    ambiguas_pct: redondear((nAmb / replicas) * 100, 1), r_esperado: redondear(m, 3),
    r_rango_dias: [redondear(m - Z_90 * se, 3), redondear(m + Z_90 * se, 3)], juegos,
    r_p10: redondear(percentil(lista, 10), 2), r_p50: redondear(percentil(lista, 50), 2), r_p90: redondear(percentil(lista, 90), 2),
    histograma, abanico,
  };
}

// La misma regla aplicada a los días reales, a la misma hora, con las mismas distancias en porcentaje.
export function historiaReal({ plan, sesiones, slots, costoBps }) {
  const cuenta = { objetivo: 0, stop: 0, tiempo: 0, dias: 0 };
  const rs = [];
  const fStop = plan.stop / plan.entrada, fObj = plan.objetivo / plan.entrada;
  for (const s of sesiones) {
    const previa = s.velas.filter((b) => aMin(b.hora) < slots[0]).at(-1);
    const tramo = s.velas.filter((b) => slots.includes(aMin(b.hora)));
    if (!previa || !tramo.length) continue;
    const p0 = previa.c;
    const local = { entrada: p0, stop: p0 * fStop, objetivo: p0 * fObj };
    let prev = p0;
    const pasos = tramo.map((b) => { const v = { lo: Math.log(b.o / prev), lh: Math.log(b.h / prev), ll: Math.log(b.l / prev), lc: Math.log(b.c / prev) }; prev = b.c; return v; });
    const r = recorrer(pasos, local, costoBps, false);
    cuenta[r.fin]++; cuenta.dias++;
    rs.push(rNeto(r.salida, local, costoBps));
  }
  return { ...cuenta, r_promedio: rs.length ? redondear(media(rs), 3) : null };
}

// rango: el de 90 % por remuestreo de sesiones. resueltasPct: % de réplicas que tocó stop u objetivo.
export function veredictoDe(rango, resueltasPct = 100) {
  if (rango[0] > UMBRAL_R && resueltasPct >= RESUELTAS_MIN_PCT) return 'a-favor';
  if (rango[1] < -UMBRAL_R) return 'en-contra';
  return 'sin-ventaja';
}

function planDe(ops, proyecto, fecha, simbolo, horario, est) {
  const manual = ['entrada', 'stop', 'objetivo'].filter((k) => ops[k] !== undefined);
  if (manual.length && manual.length < 3) throw new ErrorUso('para un plan a mano da --entrada, --stop y --objetivo');
  if (manual.length === 3) {
    const hora = ops.hora || '10:00';
    if (!/^\d{2}:\d{2}$/.test(hora)) throw new ErrorUso('--hora va como HH:MM (Nueva York)');
    return { entrada: ops.entrada, stop: ops.stop, objetivo: ops.objetivo, hora_entrada: hora,
      plano_a: aHora(aMin(est.cierra) - horario.antes_del_cierre), tiempo_max_min: horario.tiempo_max_min, de: 'a mano' };
  }
  const plan = leerJson(path.join(carpetaSesion(proyecto, fecha), `plan-${simbolo}.json`));
  if (!plan) throw new ErrorUso(`no hay plan-${simbolo}.json de ${fecha}: corre la skill salida o da --entrada, --stop y --objetivo`);
  return { ...plan, de: `plan-${simbolo}.json` };
}

const DIRECTO = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (DIRECTO) await principal(async () => {
  const { ops } = leerArgs(process.argv.slice(2), {
    str: ['simbolo', 'csv', 'hora'], num: ['replicas', 'semilla', 'sesiones', 'bloque', 'costo-bps', 'entrada', 'stop', 'objetivo'],
  });
  if (ops.help) { process.stdout.write(AYUDA + '\n'); return 0; }
  const simbolo = simboloDe(ops);
  const proyecto = proyectoDe(ops);
  cargarEnv(proyecto);
  const ahora = ahoraNY(ops);
  const fecha = ops.sesion || ahora.fecha;
  const cal = cargarCalendario(AQUI);
  const est = estadoMercado({ ...ahora, fecha }, cal);
  const horario = horarioDe(cargarLimites(proyecto));
  const plan = planDe(ops, proyecto, fecha, simbolo, horario, est);
  if (!(plan.stop < plan.entrada && plan.objetivo > plan.entrada)) {
    imprimir(ops, { v: 1, simbolo, ok: false, motivo: 'el plan debe tener stop debajo y objetivo arriba de la entrada' }, `${simbolo}: el plan debe tener stop debajo y objetivo arriba de la entrada (solo largos).`);
    return 1;
  }
  const replicas = Math.round(ops.replicas ?? REPLICAS_POR_DEFECTO);
  const bloque = Math.round(ops.bloque ?? BLOQUE_POR_DEFECTO);
  const nSes = Math.round(ops.sesiones ?? SESIONES_POR_DEFECTO);
  const costoBps = ops['costo-bps'] ?? COSTO_BPS;
  if (replicas < REPLICAS_MIN) throw new ErrorUso(`--replicas debe ser al menos ${REPLICAS_MIN}`);
  if (bloque < 1 || bloque > 12) throw new ErrorUso('--bloque va de 1 a 12 velas');
  if (costoBps < 0) throw new ErrorUso('--costo-bps no puede ser negativo');
  const semilla = Number.isFinite(ops.semilla) ? ops.semilla >>> 0 : semillaDe(simbolo + fecha);

  let velas;
  if (ops.csv) velas = leerCsvBarras(path.resolve(ops.csv));
  else velas = (await barras({ simbolos: [simbolo], vela: VELA, desde: sumarDias(fecha, -Math.ceil(nSes * 1.6) - 10), hasta: sumarDias(fecha, -1), ops, aqui: AQUI }))[simbolo] || [];
  const sesiones = sesionesCompletas(velas, fecha, nSes);
  if (sesiones.length < SESIONES_MIN) {
    const motivo = `solo hay ${sesiones.length} sesiones completas de velas de ${VELA} minutos (mínimo ${SESIONES_MIN})`;
    imprimir(ops, { v: 1, simbolo, ok: false, motivo }, `${simbolo}: no simulo. ${motivo}.`);
    return 1;
  }
  const slots = slotsRestantes(plan.hora_entrada, plan.plano_a, plan.tiempo_max_min);
  if (!slots.length) throw new ErrorDatos('no queda sesión para simular después de la hora de entrada');
  const hist = variaciones(sesiones);
  const t0 = Date.now();
  const r = simular({ plan, hist, replicas, semilla, bloque, costoBps, slots });
  const historia = historiaReal({ plan, sesiones, slots, costoBps });
  const resueltas = redondear(r.p_objetivo + r.p_stop, 1);
  const veredicto = veredictoDe(r.r_rango_dias, resueltas);
  const avisos = [];
  const pocoResuelto = r.r_rango_dias[0] > UMBRAL_R && veredicto !== 'a-favor';
  if (pocoResuelto) avisos.push(`El R promedio sale positivo, pero solo ${resueltas} % de las réplicas tocó stop u objetivo (mínimo ${RESUELTAS_MIN_PCT} % para decir «A favor»): casi siempre sales por tiempo, así que no hay evidencia de que el plan funcione.`);
  const rellenos = sesiones.reduce((a, x) => a + x.huecos, 0);
  if (rellenos) avisos.push(`${rellenos} velas sin operaciones en la historia se rellenaron planas (el feed no manda velas vacías).`);
  if (r.ambiguas_pct > AMBIGUAS_MAX_PCT) avisos.push(`En ${r.ambiguas_pct} % de las réplicas una misma vela tocó stop y objetivo (contaron como stop): la vela es muy gruesa para este stop, usa velas más chicas.`);
  if (r.p_tiempo > TIEMPO_ALTO_PCT && !pocoResuelto) avisos.push(`${r.p_tiempo} % de las réplicas terminó por tiempo: el plan muchas veces no se resuelve en la ventana.`);
  if (historia.r_promedio !== null && ((veredicto === 'a-favor' && historia.r_promedio < 0) || (veredicto === 'en-contra' && historia.r_promedio > 0))) {
    avisos.push(`La historia real a esta hora (${historia.dias} días, R promedio ${historia.r_promedio}) contradice a la simulación.`);
  }
  const cierreFrase = `${replicas} réplicas · semilla ${semilla} · ${sesiones.length} sesiones · costos incluidos. Describe el pasado reciente; no predice.`;
  const frase = `${FRASES[veredicto]}. ${cierreFrase}`;
  const fuente = fuenteDe(ops);
  const salida = {
    v: 1, hecho_el: marcaDeTiempo(), fuente, datos_hasta: sesiones.at(-1).fecha, simbolo, fecha, plan_de: plan.de,
    plan: { entrada: plan.entrada, stop: plan.stop, objetivo: plan.objetivo, hora_entrada: plan.hora_entrada, plano_a: plan.plano_a, tiempo_max_min: plan.tiempo_max_min },
    replicas, semilla, sesiones: sesiones.length, vela: `${VELA}Min`, bloque, costo_bps: costoBps,
    ...r, resueltas_pct: resueltas, historia, veredicto, frase, avisos, segundos: redondear((Date.now() - t0) / 1000, 2),
  };
  if (!ops['no-escribir']) escribirJson(path.join(carpetaSesion(proyecto, fecha), `simulacion-${simbolo}.json`), salida);
  const lineasAbanico = r.abanico.map((a) => `${a.hora}  p10 ${a.p10.toFixed(2)}  p50 ${a.p50.toFixed(2)}  p90 ${a.p90.toFixed(2)}`);
  const txt = [
    fuente === 'ejemplo' ? AVISO_EJEMPLO : null,
    `${simbolo} · ${plan.de} · entrada ${plan.entrada} · stop ${plan.stop} · objetivo ${plan.objetivo} · desde ${plan.hora_entrada} NY`,
    '',
    `Veredicto: ${frase}`,
    '',
    `Primero al objetivo: ${r.p_objetivo} % · primero al stop: ${r.p_stop} % · por tiempo: ${r.p_tiempo} %`,
    `R esperado (neto de costos): ${r.r_esperado} · rango de 90 % si los días hubieran sido otros (remuestreo de sesiones): ${r.r_rango_dias[0]} a ${r.r_rango_dias[1]} · p10 ${r.r_p10} · p50 ${r.r_p50} · p90 ${r.r_p90}`,
    `Historia real a esta hora: ${historia.dias} días · objetivo ${historia.objetivo} · stop ${historia.stop} · tiempo ${historia.tiempo}`,
    ...avisos.map((a) => `Aviso: ${a}`),
    '', 'Abanico de precios (p10 / p50 / p90 al cierre de cada vela):', ...lineasAbanico, '',
    `Siguiente: tamano. ${NO_ASESORIA}`,
  ].filter((x) => x !== null).join('\n');
  imprimir(ops, salida, txt);
  return 0;
});

