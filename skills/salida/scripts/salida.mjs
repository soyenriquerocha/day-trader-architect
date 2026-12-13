#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// salida.mjs: convierte una entrada disparada en un plan: stop, objetivo y hora de salida pase lo que pase.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AQUI, AVISO_EJEMPLO, NO_ASESORIA, RANGO_INICIAL_MIN, ErrorUso,
  leerArgs, principal, imprimir, proyectoDe, cargarEnv, leerJson, escribirJson, carpetaSesion, carpetaEstado,
  ahoraNY, cargarCalendario, estadoMercado, avisosCalendario, aMin, aHora, dosHoras, sumarDias,
  atr, redondear, centavoAbajo, centavoArriba, barras, leerCsvBarras, fuenteDe, cargarLimites, horarioDe, velaDe, simboloDe,
  marcaDeTiempo, enR, usd,
} from './apoyo.mjs';

const AYUDA = `salida.mjs: arma el plan de salida (stop, objetivo y hora) de una entrada disparada.

Uso:
  node salida.mjs --simbolo ZZAA [--stop vela|rango|atr:K|precio:X] [--objetivo R:K|precio:X] [--entrada X]

Opciones:
  --stop       vela (por defecto: mínimo de la vela de disparo − 0.1 ATR), rango (mínimo del rango inicial),
               atr:K (entrada − K × ATR de 10 velas; K = 1.5 si no lo das) o precio:X.
  --objetivo   R:K (por defecto R:1.6) o precio:X.
  --entrada X  Precio de entrada si no hay entrada-<SIM>.json (entonces el stop por defecto es atr:1.5).
  --tolerancia-pct N  Margen del peor llenado sobre la entrada, en % (por defecto 0.1, igual que tamano). El objetivo
               en R y tu R mínimo se miden desde ese peor precio, igual que en riesgo.
  --hora HH:MM Hora NY de la entrada manual (por defecto, la actual).
  --vela 5|10|15  --csv <archivo>  --offline [dir]  --ahora "AAAA-MM-DD HH:MM"  --proyecto <dir>  --no-escribir  --json

Salida: 0 = plan listo · 1 = plan rechazado (y por qué) · 2 = error de uso.
${NO_ASESORIA} Arma tu plan con tus reglas; no dice que entres.`;

// Stop «vela»: mínimo de la vela de disparo menos 0.1 ATR intradía (un respiro para no salir por un centavo).
const RESPIRO_ATR = 0.1;
// ATR intradía de las últimas 10 velas (con menos, usa las que hay y lo avisa).
const ATR_VELAS = 10;
const K_ATR_POR_DEFECTO = 1.5;
// Banda de cordura del stop: entre 0.15 % y 3 % de la entrada. Más cerca lo toca el ruido; más lejos ya no es intradía.
const BANDA_MIN_PCT = 0.15;
const BANDA_MAX_PCT = 3;
// Peor llenado: el mismo 0.1 % sobre la entrada que usan tamano (precio límite) y riesgo (donde mide el R). El
// objetivo y el R mínimo se miden desde ese peor precio para que un plan que sale de aquí no muera en riesgo por
// «relación» solo porque el stop es corto (con un stop de 0.3 % y el R medido en la entrada ideal, 1.6R se volvía
// menos de 1R en el peor llenado).
export const TOLERANCIA_PCT = 0.1;
// Objetivo por defecto 1.6R: basta acertar 1 ÷ 2.6 ≈ 39 % de las veces para empatar, y cabe en una mañana.
const R_POR_DEFECTO = 1.6;
// Si la persona no tiene límites, el R mínimo que pedimos (con menos hay que acertar más de 43 % solo para empatar).
const R_MINIMO_POR_DEFECTO = 1.3;
// ATR diario de 14 sesiones para el aviso «objetivo-lejos».
const ATR_DIARIO_N = 14;
const DIAS_CALENDARIO = 40;

export function leerStop(txt) {
  const t = String(txt || 'vela').trim().toLowerCase();
  if (t === 'vela' || t === 'rango') return { tipo: t };
  let m = t.match(/^atr(?::(\d+(?:\.\d+)?))?$/);
  if (m) return { tipo: 'atr', k: m[1] ? Number(m[1]) : K_ATR_POR_DEFECTO };
  m = t.match(/^precio:(\d+(?:\.\d+)?)$/);
  if (m) return { tipo: 'precio', x: Number(m[1]) };
  throw new ErrorUso(`--stop no entiendo «${txt}» (vela, rango, atr:K o precio:X)`);
}

export function leerObjetivo(txt) {
  const t = String(txt || `R:${R_POR_DEFECTO}`).trim();
  let m = t.match(/^[Rr]:(\d+(?:\.\d+)?)$/);
  if (m) return { tipo: 'R', k: Number(m[1]) };
  m = t.match(/^precio:(\d+(?:\.\d+)?)$/i);
  if (m) return { tipo: 'precio', x: Number(m[1]) };
  throw new ErrorUso(`--objetivo no entiendo «${txt}» (R:K o precio:X)`);
}

// Calcula el precio de stop crudo (sin redondear) para un tipo. ctx: {entrada, velaDisparo, rango, atrIntra}.
export function precioStop(stop, ctx) {
  switch (stop.tipo) {
    case 'vela':
      if (!ctx.velaDisparo) return { error: 'no hay vela de disparo (usa atr:K o precio:X)' };
      return { precio: ctx.velaDisparo.l - RESPIRO_ATR * ctx.atrIntra };
    case 'rango':
      if (!ctx.rango) return { error: 'no hay rango inicial de hoy' };
      return { precio: ctx.rango.bajo };
    case 'atr':
      if (!Number.isFinite(ctx.atrIntra)) return { error: 'no hay velas para medir el ATR' };
      return { precio: ctx.entrada - stop.k * ctx.atrIntra };
    case 'precio':
      return { precio: stop.x };
    default:
      return { error: 'tipo de stop desconocido' };
  }
}

// Arma el plan y devuelve {ok, plan} o {ok:false, rechazos[]}.
export function armarPlan({ entrada, stop, objetivo, ctx, rMinimo, toleranciaPct = TOLERANCIA_PCT, cierre, antesDelCierre, tiempoMax, ventana, horaEntrada, atrDiario, recorridoHoy }) {
  const rechazos = [];
  const avisos = [];
  const s = precioStop(stop, ctx);
  if (s.error) return { ok: false, rechazos: [s.error] };
  const precioS = centavoAbajo(s.precio);
  if (precioS >= entrada) rechazos.push(`el stop (${precioS}) debe quedar debajo de la entrada (${entrada}); aquí solo hay largos`);
  const dist = entrada - precioS;
  const distPct = (dist / entrada) * 100;
  if (precioS < entrada && (distPct < BANDA_MIN_PCT || distPct > BANDA_MAX_PCT)) {
    rechazos.push(`el stop queda a ${redondear(distPct, 2)} % de la entrada (debe estar entre ${BANDA_MIN_PCT} y ${BANDA_MAX_PCT} %)`);
  }
  // Peor llenado y riesgo medido desde ahí (lo mismo que hará riesgo con el precio límite de tamano).
  const peor = centavoArriba(entrada * (1 + toleranciaPct / 100));
  const distPeor = peor - precioS;
  // Con R:K el objetivo se pone a K veces el riesgo del peor llenado, redondeado hacia arriba para no quedar en 1.59R.
  const precioO = objetivo.tipo === 'R' ? centavoArriba(peor + objetivo.k * distPeor) : centavoAbajo(objetivo.x);
  if (precioO <= peor) rechazos.push(`el objetivo (${precioO}) debe quedar arriba de la entrada con el peor llenado (${peor})`);
  const rObj = distPeor > 0 ? (precioO - peor) / distPeor : NaN;
  const rIdeal = dist > 0 ? (precioO - entrada) / dist : NaN;
  if (Number.isFinite(rObj) && precioO > peor && rObj + 1e-9 < rMinimo) rechazos.push(`con el peor llenado (${peor}) la relación es ${redondear(rObj, 2)}R y tu mínimo es ${rMinimo}R`);
  if (horaEntrada && ventana && (aMin(horaEntrada) < aMin(ventana.desde) || aMin(horaEntrada) > aMin(ventana.hasta))) {
    rechazos.push(`la entrada (${horaEntrada} NY) cae fuera de tu ventana (${ventana.desde} a ${ventana.hasta} NY)`);
  }
  if (ctx.atrAvisoPocas) avisos.push(`ATR medido con ${ctx.atrAvisoPocas} velas (pedí ${ATR_VELAS}).`);
  if (Number.isFinite(atrDiario) && Number.isFinite(recorridoHoy)) {
    const queda = atrDiario - recorridoHoy;
    if (precioO - entrada > queda) avisos.push(`objetivo-lejos: pide ${redondear(precioO - entrada, 2)} USD y al día le quedan ~${redondear(Math.max(queda, 0), 2)} USD de su rango típico (ATR diario ${redondear(atrDiario, 2)}).`);
  }
  if (rechazos.length) return { ok: false, rechazos, avisos };
  const planoA = aHora(aMin(cierre) - antesDelCierre);
  return { ok: true, avisos, plan: {
    entrada, stop: precioS, stop_tipo: stop.tipo === 'atr' ? `atr:${stop.k}` : stop.tipo, objetivo: precioO,
    r_objetivo: redondear(rObj, 2), r_ideal: redondear(rIdeal, 2), peor_llenado: peor, tolerancia_pct: toleranciaPct,
    riesgo_por_accion: redondear(dist, 2), riesgo_peor_llenado: redondear(distPeor, 2), plano_a: planoA, tiempo_max_min: tiempoMax,
  } };
}

async function cargarVelas(ops, simbolo, vela, desde, hasta, diaria) {
  if (ops.csv && !diaria) return leerCsvBarras(path.resolve(ops.csv)).filter((b) => b.fecha >= desde && b.fecha <= hasta);
  if (ops.csv && diaria) return [];
  const d = await barras({ simbolos: [simbolo], vela: diaria ? 'dia' : vela, desde, hasta, ops, aqui: AQUI });
  return d[simbolo] || [];
}

const DIRECTO = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (DIRECTO) await principal(async () => {
  const { ops } = leerArgs(process.argv.slice(2), { str: ['simbolo', 'stop', 'objetivo', 'csv', 'hora', 'lado'], num: ['entrada', 'vela', 'tolerancia-pct'] });
  if (ops.help) { process.stdout.write(AYUDA + '\n'); return 0; }
  const simbolo = simboloDe(ops);
  if (ops.lado && !/^(compra|largo|long)$/i.test(ops.lado)) {
    imprimir(ops, { v: 1, simbolo, ok: false, rechazos: ['aquí solo hay largos: sin cortos'] }, `${simbolo}: rechazado. Aquí solo hay largos (sin cortos).`);
    return 1;
  }
  const stop = leerStop(ops.stop);
  const objetivo = leerObjetivo(ops.objetivo);
  const proyecto = proyectoDe(ops);
  cargarEnv(proyecto);
  const ahora = ahoraNY(ops);
  const fecha = ops.sesion || ahora.fecha;
  const cal = cargarCalendario(AQUI);
  const est = estadoMercado({ ...ahora, fecha }, cal);
  const limites = cargarLimites(proyecto);
  const horario = horarioDe(limites);
  const rMinimo = Number(limites?.riesgo?.r_minimo ?? R_MINIMO_POR_DEFECTO);
  const sesion = carpetaSesion(proyecto, fecha);
  const ent = leerJson(path.join(sesion, `entrada-${simbolo}.json`));
  const vela = ent?.vela_min ?? velaDe(ops);

  let entrada, horaEntrada, setup, velaDisparo = null;
  if (Number.isFinite(ops.entrada)) {
    entrada = ops.entrada; horaEntrada = ops.hora || ahora.hora; setup = ent?.setup || 'manual';
    if (ops.hora && !/^\d{2}:\d{2}$/.test(ops.hora)) throw new ErrorUso('--hora va como HH:MM (Nueva York)');
  } else if (ent) {
    if (ent.estado !== 'disparada') {
      const motivo = `la entrada de ${simbolo} está «${ent.estado}», no disparada: no hay plan sin disparo`;
      imprimir(ops, { v: 1, simbolo, ok: false, rechazos: [motivo] }, `${simbolo}: rechazado. ${motivo}.`);
      return 1;
    }
    entrada = ent.precio_referencia; horaEntrada = ent.hora_ny; setup = ent.setup;
    velaDisparo = ent.vela ? { ...ent.vela, hora: ent.vela.inicio } : null;
  } else {
    throw new ErrorUso(`no hay entrada-${simbolo}.json de hoy: corre la skill entrada o dame --entrada X`);
  }
  const stopElegido = !ops.stop && !velaDisparo ? { tipo: 'atr', k: K_ATR_POR_DEFECTO } : stop;

  const velas = (await cargarVelas(ops, simbolo, vela, fecha, fecha, false)).filter((b) => b.fecha === fecha);
  const hastaMin = aMin(horaEntrada);
  const previas = velas.filter((b) => aMin(b.hora) + vela <= hastaMin);
  const ultimas = previas.slice(-ATR_VELAS);
  const fin = aMin('09:30') + RANGO_INICIAL_MIN;
  const delRango = velas.filter((b) => aMin(b.hora) < fin && aMin(b.hora) + vela <= hastaMin);
  const ctx = {
    entrada, velaDisparo,
    rango: delRango.length ? { alto: Math.max(...delRango.map((b) => b.h)), bajo: Math.min(...delRango.map((b) => b.l)) } : null,
    atrIntra: ultimas.length ? atr(ultimas, ATR_VELAS) : NaN,
    atrAvisoPocas: ultimas.length && ultimas.length < ATR_VELAS ? ultimas.length : 0,
  };
  const diarias = await cargarVelas(ops, simbolo, vela, sumarDias(fecha, -DIAS_CALENDARIO), sumarDias(fecha, -1), true);
  const atrDiario = diarias.length >= 2 ? atr(diarias.filter((b) => b.fecha < fecha), ATR_DIARIO_N) : NaN;
  const recorridoHoy = previas.length ? Math.max(...previas.map((b) => b.h)) - Math.min(...previas.map((b) => b.l)) : NaN;
  const ventana = { desde: horario.desde, hasta: horario.hasta };
  const toleranciaPct = ops['tolerancia-pct'] ?? TOLERANCIA_PCT;
  if (!(toleranciaPct >= 0 && toleranciaPct <= 1)) throw new ErrorUso('--tolerancia-pct va entre 0 y 1');
  const base = { entrada, ctx, rMinimo, toleranciaPct, cierre: est.cierra, antesDelCierre: horario.antes_del_cierre, tiempoMax: horario.tiempo_max_min,
    ventana, horaEntrada, atrDiario, recorridoHoy };
  const r = armarPlan({ ...base, stop: stopElegido, objetivo });

  // Tabla con las otras opciones de stop, para comparar.
  const opciones = [{ tipo: 'vela' }, { tipo: 'rango' }, { tipo: 'atr', k: K_ATR_POR_DEFECTO }].map((s) => {
    const x = armarPlan({ ...base, stop: s, objetivo });
    const nombre = s.tipo === 'atr' ? `atr:${s.k}` : s.tipo;
    return x.ok ? { stop_tipo: nombre, stop: x.plan.stop, objetivo: x.plan.objetivo, riesgo_por_accion: x.plan.riesgo_peor_llenado, r: x.plan.r_objetivo, ok: true }
      : { stop_tipo: nombre, ok: false, motivo: x.rechazos[0] };
  });

  // Con posición abierta, el stop solo se mueve a favor.
  const cartera = leerJson(path.join(carpetaEstado(proyecto), 'cartera.json'));
  const abierta = cartera?.posiciones?.find((p) => p.simbolo === simbolo);
  if (r.ok && abierta && Number.isFinite(abierta.stop) && r.plan.stop < abierta.stop) {
    r.ok = false;
    r.rechazos = [`ya tienes ${simbolo} abierta con stop en ${abierta.stop}: el stop solo se mueve a favor, nunca más abajo (${r.plan.stop})`];
  }
  const fuente = fuenteDe(ops);
  const avisos = [...(r.avisos || []), ...avisosCalendario(est)];
  if (!r.ok) {
    const s = { v: 1, hecho_el: marcaDeTiempo(), simbolo, ok: false, rechazos: r.rechazos, avisos, opciones };
    imprimir(ops, s, `${fuente === 'ejemplo' ? AVISO_EJEMPLO + '\n' : ''}${simbolo}: plan rechazado.\n- ${r.rechazos.join('\n- ')}\n${NO_ASESORIA}`);
    return 1;
  }
  const plan = { v: 1, hecho_el: marcaDeTiempo(), fuente, datos_hasta: velas.length ? `${fecha} ${horaEntrada}` : null, simbolo, fecha, sesion: fecha, setup,
    hora_entrada: horaEntrada, ...r.plan, avisos, opciones };
  if (!ops['no-escribir']) escribirJson(path.join(sesion, `plan-${simbolo}.json`), plan);
  const zona = horario.zona;
  const filas = opciones.map((o) => (o.ok ? `| ${o.stop_tipo} | ${o.stop} | ${o.objetivo} | ${o.riesgo_por_accion} | ${o.r}R |` : `| ${o.stop_tipo} | — | — | — | no sirve: ${o.motivo} |`));
  const txt = [
    fuente === 'ejemplo' ? AVISO_EJEMPLO : null,
    `${simbolo} · plan: entrada ${plan.entrada} · stop ${plan.stop} (${plan.stop_tipo}) · objetivo ${plan.objetivo} (${enR(plan.r_objetivo).replace('+', '')} con el peor llenado, ${plan.peor_llenado}) · riesgo ${usd(plan.riesgo_peor_llenado)} por acción.`,
    `Sales pase lo que pase a las ${dosHoras(fecha, plan.plano_a, zona)} o a los ${plan.tiempo_max_min} minutos de entrar, lo que llegue primero.`,
    ...avisos.map((a) => `Aviso: ${a}`),
    '', '| Stop | Precio | Objetivo | Riesgo/acción (peor llenado) | R |', '|---|---|---|---|---|', ...filas, '',
    `Siguiente: simulador. ${NO_ASESORIA}`,
  ].filter((x) => x !== null).join('\n');
  imprimir(ops, plan, txt);
  return 0;
});
