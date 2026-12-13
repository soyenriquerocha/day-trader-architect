#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// tamano.mjs: cuántas acciones caben en el plan de un símbolo sin pasar los límites de la persona. Escribe
// orden-<SIM>.json en la carpeta de la sesión para que la revise «riesgo». Node >= 20, solo librería estándar.
// No manda nada a ningún lado.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ErrorUso, ErrorDatos, leerArgs, principal, imprimir, proyectoDe, leerJson, escribirJson, leerJsonl,
  carpetaSesion, carpetaEstado, ahoraNY, partesEn, cargarLimites, techosRotos, centavoArriba, redondear, usd, pct,
  simboloDe, marcaDeTiempo, AVISO_EJEMPLO, NO_ASESORIA,
} from './apoyo.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

// 0.1 %: un décimo de punto sobre la entrada alcanza para llenarse en una ruptura normal sin pagar de más; el riesgo
// se mide con ese peor precio, no con la entrada ideal.
export const TOLERANCIA_PCT = 0.1;
// Mala racha: 3 pérdidas en las últimas 5 operaciones cerradas. Cinco mira esta semana, no el mes; tres de cinco ya
// es más de la mitad.
export const RACHA_VENTANA = 5;
export const RACHA_PERDIDAS = 3;
// Lo que puede valer cada factor de limites.tamano, de menos a más estricto.
export const FACTORES = { igual: 1, mitad: 0.5, nada: 0 };

const AYUDA = `tamano.mjs: cuántas acciones caben en tu plan sin pasar tus límites.

Uso:
  node tamano.mjs --simbolo ZZAA [opciones]

Lee memoria/limites.json, trabajo/<sesión>-sesion/plan-<SIM>.json, simulacion-<SIM>.json (si existe) y
trabajo/estado/{cartera.json, operaciones.jsonl}. Escribe trabajo/<sesión>-sesion/orden-<SIM>.json.

Opciones:
  --simbolo SIM          Símbolo del plan (obligatorio).
  --tipo limite|mercado  Tipo de orden (por defecto limite).
  --tolerancia-pct N     Margen sobre la entrada para el precio límite, en % (por defecto el del plan, o ${TOLERANCIA_PCT}).
  --sesion AAAA-MM-DD    Sesión (por defecto hoy en Nueva York).
  --ahora "AAAA-MM-DD HH:MM"  Hora de Nueva York para pruebas.
  --proyecto <carpeta>   Carpeta del agente (por defecto la actual).
  --offline [carpeta]    Usa los datos de ejemplo de fixtures/ cuando falte algo en el proyecto.
  --no-escribir          Solo calcula; no escribe la orden.
  --json                 Salida en JSON.
  --help                 Esta ayuda.

Salida: 0 = hay orden · 1 = no cabe nada, plan de otro día o techo roto · 2 = error de uso o faltan límites.
${NO_ASESORIA}`;

// ---------------------------------------------------------------------------------------------------------------
// Cálculo puro (lo usan las pruebas)
// ---------------------------------------------------------------------------------------------------------------

// Devuelve {acciones, limite_que_manda, por: {riesgo, posicion, efectivo}, precio_limite, riesgo_por_accion}.
export function calcularBase({ entrada, stop, riesgo_usd, posicion_max_usd, efectivo_libre, tolerancia_pct = TOLERANCIA_PCT }) {
  const precio_limite = centavoArriba(entrada * (1 + tolerancia_pct / 100));
  const riesgo_por_accion = redondear(precio_limite - stop, 4);
  if (!(riesgo_por_accion > 0)) {
    throw new ErrorDatos(`el stop (${stop}) no está debajo del precio límite (${precio_limite}): este paso solo arma posiciones largas`);
  }
  const por = {
    'riesgo-por-operacion': Math.floor(riesgo_usd / riesgo_por_accion + 1e-9),
    'posicion-maxima': Math.floor(posicion_max_usd / precio_limite + 1e-9),
    'efectivo-libre': Math.floor(Math.max(0, efectivo_libre) / precio_limite + 1e-9),
  };
  let limite_que_manda = 'riesgo-por-operacion';
  for (const [k, v] of Object.entries(por)) if (v < por[limite_que_manda]) limite_que_manda = k;
  return { acciones: Math.max(0, por[limite_que_manda]), limite_que_manda, por, precio_limite, riesgo_por_accion };
}

// Mala racha: la sesión anterior con cierres perdió al menos la pérdida máxima del día, o RACHA_PERDIDAS de las
// últimas RACHA_VENTANA operaciones cerradas fueron pérdidas.
export function malaRacha(operaciones, sesion, perdida_dia_usd) {
  const cerradas = operaciones.filter((o) => o.que === 'cerrada' && Number.isFinite(Number(o.salida)));
  const fechaDe = (o) => (o.sesion || (o.ts ? partesEn(new Date(o.ts)).fecha : '')) || '';
  const previas = cerradas.filter((o) => fechaDe(o) < sesion);
  const motivos = [];
  if (previas.length) {
    const ultimaFecha = previas.map(fechaDe).sort().at(-1);
    const pnl = previas.filter((o) => fechaDe(o) === ultimaFecha)
      .reduce((a, o) => a + (Number(o.salida) - Number(o.entrada)) * Number(o.cantidad), 0);
    if (Number.isFinite(perdida_dia_usd) && perdida_dia_usd > 0 && pnl <= -perdida_dia_usd) {
      motivos.push(`la sesión ${ultimaFecha} cerró en ${usd(pnl)}, tu pérdida máxima del día`);
    }
  }
  const ultimas = cerradas.slice(-RACHA_VENTANA);
  const perdidas = ultimas.filter((o) => Number(o.salida) < Number(o.entrada)).length;
  if (perdidas >= RACHA_PERDIDAS) motivos.push(`${perdidas} pérdidas en tus últimas ${ultimas.length} operaciones`);
  return motivos;
}

// Aplica los factores de limites.tamano. No se multiplican: gana el más estricto, y se listan todos.
export function aplicarFactores(acciones, { veredicto, racha }, reglas = {}) {
  const factores = [];
  const valor = (campo, porDefecto) => {
    const v = reglas[campo] ?? porDefecto;
    if (!(v in FACTORES)) throw new ErrorUso(`limites.tamano.${campo} = «${v}»: debe ser igual, mitad o nada`);
    return v;
  };
  if (veredicto === 'sin-ventaja') factores.push({ por: 'simulador: sin ventaja clara', efecto: valor('si_sin_ventaja', 'mitad') });
  else if (veredicto === 'en-contra') factores.push({ por: 'simulador: en contra', efecto: valor('si_en_contra', 'nada') });
  if (racha.length) factores.push({ por: `mala racha (${racha.join('; ')})`, efecto: valor('tras_mala_racha', 'mitad') });
  const mult = factores.reduce((m, f) => Math.min(m, FACTORES[f.efecto]), 1);
  return { acciones: Math.floor(acciones * mult + 1e-9), factores, multiplicador: mult };
}

// ---------------------------------------------------------------------------------------------------------------
// Programa
// ---------------------------------------------------------------------------------------------------------------

function buscar(rutas) {
  for (const r of rutas) { const d = leerJson(r); if (d) return { datos: d, ruta: r }; }
  return { datos: null, ruta: null };
}

async function main() {
  const { ops } = leerArgs(process.argv.slice(2), { str: ['simbolo', 'tipo', 'csv'], num: ['tolerancia-pct'] });
  if (ops.help) { process.stdout.write(AYUDA + '\n'); return 0; }
  const simbolo = simboloDe(ops);
  const tipo = ops.tipo || 'limite';
  if (!['limite', 'mercado'].includes(tipo)) throw new ErrorUso('--tipo puede ser limite o mercado');
  // Si no la das, se usa la del plan (salida midió el R con ese mismo peor llenado) o la de por defecto.
  let tolerancia = ops['tolerancia-pct'];
  if (tolerancia !== undefined && !(tolerancia >= 0 && tolerancia <= 2)) throw new ErrorUso('--tolerancia-pct va de 0 a 2');

  const proyecto = proyectoDe(ops);
  const ahora = ahoraNY(ops);
  const sesion = ops.sesion || ahora.fecha;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sesion)) throw new ErrorUso('--sesion va así: AAAA-MM-DD');
  const dirEjemplo = ops.offline ? (typeof ops.offline === 'string' ? path.resolve(ops.offline) : path.join(AQUI, 'fixtures')) : null;
  const avisos = [];

  let limites = cargarLimites(proyecto);
  let limitesDeEjemplo = false;
  if (!limites && dirEjemplo) {
    limites = cargarLimites(dirEjemplo) || null;
    limitesDeEjemplo = Boolean(limites);
  }
  if (!limites) {
    throw new ErrorUso('no encuentro memoria/limites.json. Arma tus límites con la skill empezar, o prueba con --offline (datos de ejemplo).');
  }
  if (limitesDeEjemplo) avisos.push(`${AVISO_EJEMPLO} Límites de ejemplo, no los tuyos.`);
  const rotos = techosRotos(limites);
  if (rotos.length) {
    return salida(ops, 1, { ok: false, motivo: 'techo', techos: rotos, avisos },
      `Tus límites pasan un techo de cordura: ${rotos.join('; ')}. Solo tú puedes aceptarlo, a mano, con "acepto_techos": true.`);
  }
  if (limites.permisos?.cortos === true || limites.permisos?.margen === true) {
    avisos.push('Tus límites encienden cortos o margen; este paso igual solo arma posiciones largas en efectivo.');
  }

  const dirSesion = carpetaSesion(proyecto, sesion);
  const dirEstado = carpetaEstado(proyecto);
  const plan = buscar([path.join(dirSesion, `plan-${simbolo}.json`), ...(dirEjemplo ? [path.join(dirEjemplo, `plan-${simbolo}.json`)] : [])]);
  if (!plan.datos) {
    return salida(ops, 1, { ok: false, motivo: 'sin-plan', avisos },
      `[FALTA: plan de ${simbolo}] No hay plan-${simbolo}.json en ${path.relative(proyecto, dirSesion) || '.'}. Ármalo con la skill salida.`);
  }
  const planEsEjemplo = dirEjemplo && plan.ruta.startsWith(dirEjemplo);
  if (planEsEjemplo) avisos.push(`${AVISO_EJEMPLO} Plan de ejemplo.`);
  const p = plan.datos;
  if (!planEsEjemplo) {
    // salida escribe «fecha» y «sesion» (la sesión del plan); hecho_el (reloj real) solo si el plan no trae ninguna.
    const fechaPlan = p.fecha ?? p.sesion ?? (p.hecho_el ? partesEn(new Date(p.hecho_el)).fecha : null);
    if (fechaPlan !== sesion) {
      return salida(ops, 1, { ok: false, motivo: 'plan-de-otro-dia', fecha_plan: fechaPlan, sesion, avisos },
        `El plan de ${simbolo} es de ${fechaPlan || 'una fecha que no conozco'} y la sesión es ${sesion}: los precios de un plan viejo ya no son. Vuelve a correr salida.`);
    }
  }
  const entrada = Number(p.entrada), stop = Number(p.stop), objetivo = Number(p.objetivo);
  if (!Number.isFinite(entrada) || entrada <= 0) throw new ErrorDatos(`el plan de ${simbolo} no trae una entrada válida`);
  if (!Number.isFinite(stop) || stop <= 0) {
    return salida(ops, 1, { ok: false, motivo: 'sin-stop', avisos },
      `[FALTA: stop] El plan de ${simbolo} no trae stop. Tus límites piden stop siempre (require_stop).`);
  }
  if (Number.isFinite(objetivo) && objetivo <= entrada) {
    return salida(ops, 1, { ok: false, motivo: 'no-es-largo', avisos },
      `El objetivo (${objetivo}) no está arriba de la entrada (${entrada}): aquí solo se arman posiciones largas.`);
  }

  if (tolerancia === undefined) tolerancia = typeof p.tolerancia_pct === "number" && p.tolerancia_pct >= 0 && p.tolerancia_pct <= 2 ? Number(p.tolerancia_pct) : TOLERANCIA_PCT;
  if (Number.isFinite(Number(p.peor_llenado)) && tolerancia !== Number(p.tolerancia_pct)) {
    avisos.push(`Usas un margen de ${tolerancia} % y salida midió el R con ${p.tolerancia_pct} %: riesgo va a medir la relación con tu precio límite.`);
  }

  const sim = buscar([path.join(dirSesion, `simulacion-${simbolo}.json`), ...(planEsEjemplo ? [path.join(dirEjemplo, `simulacion-${simbolo}.json`)] : [])]);
  const veredicto = sim.datos?.veredicto || null;
  if (!veredicto) avisos.push('Sin simulación de hoy: no apliqué ese factor.');

  const cartera = leerJson(path.join(dirEstado, 'cartera.json'));
  const operaciones = leerJsonl(path.join(dirEstado, 'operaciones.jsonl'));
  const d = limites.derivados;
  const efectivo = Number.isFinite(Number(cartera?.efectivo)) ? Number(cartera.efectivo) : Number(limites.cuenta?.capital);
  const efectivo_libre = redondear(efectivo - d.colchon_usd, 2);
  if (cartera?.posiciones?.some((x) => String(x.simbolo).toUpperCase() === simbolo)) {
    avisos.push(`Ya tienes una posición abierta en ${simbolo}; riesgo lo va a revisar.`);
  }

  const base = calcularBase({ entrada, stop, riesgo_usd: d.riesgo_usd, posicion_max_usd: d.posicion_max_usd, efectivo_libre, tolerancia_pct: tolerancia });
  const racha = malaRacha(operaciones, sesion, d.perdida_dia_usd);
  const fin = aplicarFactores(base.acciones, { veredicto, racha }, limites.tamano || {});
  if (tipo === 'mercado') avisos.push('Orden a mercado: el llenado real puede ser peor que el precio de referencia que usé para el riesgo.');

  const capital = Number(limites.cuenta?.capital);
  const costo = redondear(fin.acciones * base.precio_limite, 2);
  const riesgoTotal = redondear(fin.acciones * base.riesgo_por_accion, 2);
  const orden = {
    v: 1,
    hecho_el: marcaDeTiempo(),
    sesion,
    simbolo,
    lado: 'compra',
    cantidad: fin.acciones,
    tipo,
    precio_limite: tipo === 'limite' ? base.precio_limite : null,
    precio_referencia: base.precio_limite,
    vigencia: 'dia',
    stop,
    objetivo: Number.isFinite(objetivo) ? objetivo : null,
    destino: limites.cuenta?.destino || 'cuaderno',
    modo: limites.paper === false ? 'real' : 'papel',
    costo_usd: costo,
    riesgo_total_usd: riesgoTotal,
    riesgo_pct_cuenta: capital > 0 ? redondear(riesgoTotal / capital * 100, 3) : null,
    porque: {
      riesgo_usd: redondear(d.riesgo_usd, 2),
      limite_que_manda: base.limite_que_manda,
      por_limite: base.por,
      factores: fin.factores,
      plan: { ruta: planEsEjemplo ? 'ejemplo' : path.relative(proyecto, plan.ruta), setup: p.setup || null, entrada, stop, objetivo: Number.isFinite(objetivo) ? objetivo : null },
    },
    fuente: planEsEjemplo || limitesDeEjemplo ? 'ejemplo' : (p.fuente || null),
    avisos,
  };

  if (fin.acciones === 0) {
    const porQue = fin.factores.some((f) => f.efecto === 'nada')
      ? `tus reglas dicen «nada» cuando ${fin.factores.filter((f) => f.efecto === 'nada').map((f) => f.por).join(' y ')}`
      : `el límite que manda (${base.limite_que_manda}) da 0 acciones con riesgo por acción de ${base.riesgo_por_accion}`;
    return salida(ops, 1, { ok: false, motivo: 'cero-acciones', orden, avisos }, `Caben 0 acciones de ${simbolo}: ${porQue}. No escribí orden.`);
  }

  let ruta = null;
  if (!ops['no-escribir']) {
    ruta = path.join(dirSesion, `orden-${simbolo}.json`);
    escribirJson(ruta, orden);
  }
  const texto = [
    ...avisos.filter((a) => a.startsWith(AVISO_EJEMPLO)),
    `${simbolo}: caben ${fin.acciones} acciones según tus límites (${tipo}${orden.precio_limite ? ` a ${orden.precio_limite.toFixed(2)}` : ''}).`,
    `Costo: ${usd(costo)} · riesgo al stop ${stop}: ${usd(riesgoTotal)} (${pct(orden.riesgo_pct_cuenta, 2)} de la cuenta).`,
    `Límite que manda: ${base.limite_que_manda} (riesgo ${base.por['riesgo-por-operacion']}, posición ${base.por['posicion-maxima']}, efectivo ${base.por['efectivo-libre']}).`,
    fin.factores.length ? `Factores: ${fin.factores.map((f) => `${f.por} → ${f.efecto}`).join('; ')}.` : 'Factores: ninguno.',
    ...avisos.filter((a) => !a.startsWith(AVISO_EJEMPLO)),
    ruta ? `Orden escrita en ${path.relative(proyecto, ruta)}. Siguiente: riesgo.` : 'No escribí la orden (--no-escribir).',
    NO_ASESORIA,
  ].join('\n');
  return salida(ops, 0, { ok: true, orden, ruta, avisos }, texto);
}

function salida(ops, codigo, objeto, texto) {
  imprimir(ops, { ...objeto, aviso: NO_ASESORIA }, texto);
  return codigo;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal(main);
