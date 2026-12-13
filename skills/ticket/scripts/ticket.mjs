#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// ticket.mjs: el último paso de una orden. Muestra el ticket, y solo con las tres puertas (riesgo PASA vigente con
// la misma huella, sello de la persona escrito por el hook y la aprobación de la guardia) la anota en el cuaderno de
// papel o la manda al broker. También registra el resultado, cierra o cancela, una por una. Falla cerrado: ante la
// duda, no manda. Node >= 20, solo librería estándar. Nunca imprime llaves ni cabeceras.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ErrorUso, ErrorDatos, leerArgs, principal, imprimir, proyectoDe, cargarEnv, leerJson, escribirJson, anexarJsonl,
  leerJsonl, carpetaSesion, carpetaEstado, ahoraNY, partesEn, aMin, aHora, cargarCalendario, estadoMercado,
  cargarLimites, techosRotos, hashLimites, sha256, barras, leerCsvBarras, instantaneas, redondear, usd, pct, enR,
  simboloDe, marcaDeTiempo, COSTO_BPS, VIGENCIA_RIESGO_MIN, MIN_ANTES_DEL_CIERRE, TIEMPO_MAX_MIN, NO_ASESORIA,
} from './apoyo.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

// Un «sí» de hace más de 5 minutos ya no es un «sí» a este precio.
export const VIGENCIA_SELLO_MIN = 5;
// Una orden límite que no se llena en 2 velas ya llegó tarde: la ruptura se fue sin ella.
export const VELAS_PARA_LLENAR = 2;
// 40 operaciones cerradas en papel antes de real, si limites.json no dice otra cosa: con menos, el R promedio todavía
// cambia demasiado de una semana a otra para saber si el plan sirve.
export const PAPEL_MINIMO_POR_DEFECTO = 40;
// Hosts oficiales de Alpaca. El real solo se usa con todos los interruptores puestos por la persona.
const HOST_PAPEL = 'https://paper-api.alpaca.markets';
const HOST_REAL = 'https://api.alpaca.markets';
// El permiso de un solo uso que deja el hook puertas.mjs al ver la forma canónica de una orden (mismo nombre y misma
// vigencia que PERMISO_SEG y ARCHIVO_PERMISO de puertas.mjs; una prueba lo comprueba). Se mide con el reloj real,
// también en las pruebas: el permiso lo escribe el hook en el momento, no una fecha de ejemplo.
export const ARCHIVO_PERMISO = 'permiso-orden.json';
export const PERMISO_SEG = 180;
// Estados después de los cuales una huella ya no se puede volver a enviar.
const YA_ENVIADA = new Set(['sellado', 'enviado', 'lleno', 'cerrado', 'vencido', 'rechazado', 'cancelado']);

const AYUDA = `ticket.mjs: muestra, envía, registra, cierra o cancela una orden revisada. Una a la vez.

Uso:
  node ticket.mjs mostrar   --simbolo SIM
  ARQ_SI=1 node ticket.mjs enviar   --simbolo SIM
  node ticket.mjs resultado --simbolo SIM [--vela 10] [--csv archivo]
  node ticket.mjs resultado --simbolo SIM --llenado N [--salida N --motivo M]   (broker por MCP)
  node ticket.mjs resultado --simbolo SIM --vencida                           (broker por MCP, no se llenó)
  ARQ_SI=1 node ticket.mjs cerrar   --simbolo SIM [--precio N]
  ARQ_SI=1 node ticket.mjs cancelar --simbolo SIM
  node ticket.mjs bitacora  [--n 10]

enviar, cerrar y cancelar necesitan las tres puertas: riesgo en PASA vigente con la misma huella, la frase de sello
de la persona (registrada por el hook en trabajo/estado/aprobaciones.jsonl, de hace menos de ${VIGENCIA_SELLO_MIN} minutos y sin
usar) y la aprobación de la guardia. Además, el hook puertas.mjs tiene que haber visto el comando en su forma exacta
(deja un permiso de un solo uso que este script exige y borra). Nunca en segundo plano, en bucle ni desde un subagente.

Con un broker conectado por MCP, enviar deja el ticket sellado y anota la orden como enviada (cuenta para tus límites
del día); luego lees el llenado con la herramienta del broker y lo registras con resultado --llenado/--salida.

El subcomando va siempre primero.

Opciones comunes:
  --sesion AAAA-MM-DD        Sesión (por defecto hoy en Nueva York).
  --proyecto <carpeta>       Carpeta del agente (por defecto la actual).
  --ahora, --offline         Solo para las pruebas del plugin (ARQ_PRUEBAS=1). En enviar, cerrar, cancelar y
                             resultado se rechazan: una orden real no corre con reloj falso ni respuestas inventadas.
  --json                     Salida en JSON.
  --help                     Esta ayuda.

Salida: 0 = ok · 1 = no pasa (dice cuál puerta) · 2 = error de uso.
${NO_ASESORIA}`;

// ---------------------------------------------------------------------------------------------------------------
// Piezas puras (las usan las pruebas)
// ---------------------------------------------------------------------------------------------------------------

// Huella de una orden: la misma fórmula que usa riesgo.mjs (si cambia allá, cambia aquí; una prueba lo comprueba).
// Junta la sesión, los campos que definen la orden y la huella de los límites; primeros 20 hex de sha256. Si cambia
// un número o cambian los límites, cambia la huella.
export function huellaOrden(orden, fecha, hashLim) {
  const campos = ['v1', fecha, orden.simbolo, orden.lado, orden.cantidad, orden.precio_limite ?? '', orden.stop ?? '', orden.objetivo ?? '', orden.modo, hashLim];
  return sha256(campos.map((x) => String(x)).join('|')).slice(0, 20);
}
// El % de la cuenta en riesgo con el mismo redondeo que tamano.mjs (3 decimales antes de mostrar 2): así los dos
// scripts dicen el mismo número para la misma orden. Si la orden ya lo trae, se usa ese.
export function riesgoPctCuenta(orden, riesgoUsd, capital) {
  if (Number.isFinite(Number(orden?.riesgo_pct_cuenta)) && orden.riesgo_pct_cuenta !== null) return Number(orden.riesgo_pct_cuenta);
  return capital > 0 ? redondear(riesgoUsd / capital * 100, 3) : NaN;
}
// Campos que además deben seguir iguales entre el ticket mostrado y el envío.
export const CAMPOS_ORDEN = ['simbolo', 'lado', 'cantidad', 'tipo', 'precio_limite', 'vigencia', 'stop', 'objetivo', 'destino', 'modo'];
const mismaOrden = (a, b) => CAMPOS_ORDEN.every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));

export function fraseDeSello(tipo, simbolo, cantidad, real) {
  if (tipo === 'cierra') return `sí cierra ${simbolo}`;
  if (tipo === 'cancela') return `sí cancela ${simbolo}`;
  return real ? `sí REAL ${simbolo} ${cantidad}` : `sí ${simbolo} ${cantidad}`;
}

// Busca un sello válido: mismo tipo y símbolo (y cantidad y REAL en compras), de hace menos de VIGENCIA_SELLO_MIN
// minutos y que no esté en usados. Devuelve {sello} o {motivo}.
export function buscarSello(sellos, { tipo, simbolo, cantidad, real }, ahoraMs, usados) {
  const delTipo = sellos.filter((s) => s && s.tipo === tipo && String(s.simbolo || '').toUpperCase() === simbolo);
  if (!delTipo.length) return { motivo: 'sin-sello' };
  const recientes = delTipo.filter((s) => {
    const t = Date.parse(s.ts);
    return Number.isFinite(t) && t <= ahoraMs + 60_000 && ahoraMs - t < VIGENCIA_SELLO_MIN * 60_000;
  });
  if (!recientes.length) return { motivo: 'sello-viejo' };
  const libres = recientes.filter((s) => !usados.has(s.id));
  if (!libres.length) return { motivo: 'sello-usado' };
  if (tipo === 'compra') {
    const misma = libres.filter((s) => Number(s.cantidad) === Number(cantidad));
    if (!misma.length) return { motivo: 'cantidad-distinta' };
    const conModo = misma.filter((s) => Boolean(s.real) === Boolean(real));
    if (!conModo.length) return { motivo: real ? 'sello-sin-real' : 'sello-real-en-papel' };
    return { sello: conModo.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))[0] };
  }
  return { sello: libres.sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))[0] };
}

// Los interruptores de dinero real. Devuelve la lista de los que faltan (vacía = todos puestos).
export function faltanParaReal({ limites, env, operaciones, sello, destino }) {
  const faltan = [];
  if (limites?.paper !== false) faltan.push('"paper": false en memoria/limites.json (lo pones tú, a mano)');
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(limites?.real?.confirmado_por_la_persona_el || ''))) {
    faltan.push('real.confirmado_por_la_persona_el con fecha en memoria/limites.json (lo pones tú, a mano)');
  }
  if (String(env.ALPACA_PAPER_TRADE || '').toLowerCase() !== 'false') faltan.push('ALPACA_PAPER_TRADE=false en tu .env (lo pones tú, a mano)');
  const minimas = Number(limites?.real?.operaciones_papel_minimas ?? PAPEL_MINIMO_POR_DEFECTO);
  const hechas = operaciones.filter((o) => o.que === 'cerrada' && o.modo === 'papel').length;
  if (hechas < minimas) faltan.push(`${minimas} operaciones cerradas en papel (llevas ${hechas})`);
  if (!sello?.real) faltan.push('la palabra REAL en tu frase de sello');
  if (destino === 'cuaderno') faltan.push('un broker conectado por ti: el cuaderno es solo de papel');
  return faltan;
}

// Traducción campo por campo de nuestra orden al formato de órdenes de Alpaca (bracket: entrada con stop y objetivo).
export function ordenAlpaca(orden, huella) {
  const cuerpo = {
    symbol: orden.simbolo,
    qty: String(orden.cantidad),
    side: 'buy',
    type: orden.tipo === 'mercado' ? 'market' : 'limit',
    time_in_force: 'day',
    client_order_id: huella,
  };
  if (orden.tipo !== 'mercado') cuerpo.limit_price = Number(orden.precio_limite).toFixed(2);
  if (Number.isFinite(Number(orden.objetivo)) && orden.objetivo !== null) {
    cuerpo.order_class = 'bracket';
    cuerpo.take_profit = { limit_price: Number(orden.objetivo).toFixed(2) };
    cuerpo.stop_loss = { stop_price: Number(orden.stop).toFixed(2) };
  } else {
    cuerpo.order_class = 'oto';
    cuerpo.stop_loss = { stop_price: Number(orden.stop).toFixed(2) };
  }
  return cuerpo;
}

// Simula el cuaderno con velas ya filtradas desde el envío. Devuelve el llenado y, si se cerró, la salida.
// Reglas: límite se llena si una vela baja hasta el límite (precio = el menor entre límite y apertura); mercado se
// llena a la apertura de la primera vela. Sin llenarse en VELAS_PARA_LLENAR velas → vencido. Ya dentro: la primera
// vela que toca stop u objetivo (si toca los dos, stop: peor caso); en la vela del llenado solo cuenta el stop.
// Si no, sale al cierre de la vela donde llega la hora de salida (plano_a) o el tiempo máximo.
export function simularCuaderno({ velas, orden, vela_min, hora_salida, tiempo_max_min, llenado_previo = null }) {
  let llenado = llenado_previo;
  let i = 0;
  if (!llenado) {
    for (; i < velas.length && i < VELAS_PARA_LLENAR; i++) {
      const b = velas[i];
      if (orden.tipo === 'mercado') { llenado = { precio: b.o, hora: b.hora, fecha: b.fecha }; break; }
      if (b.l <= orden.precio_limite) { llenado = { precio: Math.min(orden.precio_limite, b.o), hora: b.hora, fecha: b.fecha }; break; }
    }
    if (!llenado) {
      if (velas.length >= VELAS_PARA_LLENAR) return { estado: 'vencido' };
      return { estado: 'enviado' };
    }
  } else {
    i = velas.findIndex((b) => b.fecha + b.hora > llenado.fecha + llenado.hora);
    if (i < 0) return { estado: 'lleno', llenado };
  }
  const velaDelLlenado = llenado_previo ? -1 : i;
  const limiteTiempo = Math.min(aMin(hora_salida), aMin(llenado.hora) + tiempo_max_min);
  for (let k = i; k < velas.length; k++) {
    const b = velas[k];
    const mismaVela = k === velaDelLlenado;
    const tocaStop = b.l <= orden.stop;
    const tocaObjetivo = !mismaVela && orden.objetivo !== null && b.h >= orden.objetivo;
    if (tocaStop) return { estado: 'cerrado', llenado, salida: { precio: mismaVela ? orden.stop : Math.min(orden.stop, b.o), motivo: 'stop', hora: b.hora } };
    if (tocaObjetivo) return { estado: 'cerrado', llenado, salida: { precio: Math.max(orden.objetivo, b.o), motivo: 'objetivo', hora: b.hora } };
    if (aMin(b.hora) + vela_min >= limiteTiempo) {
      const motivo = aMin(hora_salida) <= aMin(llenado.hora) + tiempo_max_min ? 'plano_a' : 'tiempo_max';
      return { estado: 'cerrado', llenado, salida: { precio: b.c, motivo, hora: aHora(aMin(b.hora) + vela_min) } };
    }
  }
  return { estado: 'lleno', llenado };
}

// R neto de costos: COSTO_BPS por lado sobre entrada y salida, contra el riesgo planeado (llenado − stop).
export function rNeto(entrada, salida, stop, bps = COSTO_BPS) {
  const e = entrada * (1 + bps / 10_000);
  const s = salida * (1 - bps / 10_000);
  const riesgo = entrada - stop;
  return { entrada_neta: e, salida_neta: s, r: riesgo > 0 ? redondear((s - e) / riesgo, 2) : null };
}

// ---------------------------------------------------------------------------------------------------------------
// Contexto común
// ---------------------------------------------------------------------------------------------------------------

function contexto(ops) {
  const proyecto = proyectoDe(ops);
  cargarEnv(proyecto);
  const ahora = ahoraNY(ops);
  const sesion = ops.sesion || ahora.fecha;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sesion)) throw new ErrorUso('--sesion va así: AAAA-MM-DD');
  const limites = cargarLimites(proyecto);
  if (!limites) throw new ErrorUso('no encuentro memoria/limites.json: sin límites no hay ticket. Arma tu agente con la skill empezar.');
  const dirSesion = carpetaSesion(proyecto, sesion);
  const dirEstado = carpetaEstado(proyecto);
  return { proyecto, ahora, sesion, limites, dirSesion, dirEstado, zona: limites.horario?.zona_persona || null };
}

const rutas = (c, sim) => ({
  simulacion: path.join(c.dirSesion, `simulacion-${sim}.json`),
  orden: path.join(c.dirSesion, `orden-${sim}.json`),
  riesgo: path.join(c.dirSesion, `riesgo-${sim}.json`),
  ticket: path.join(c.dirSesion, `ticket-${sim}.json`),
  plan: path.join(c.dirSesion, `plan-${sim}.json`),
  operaciones: path.join(c.dirEstado, 'operaciones.jsonl'),
  cartera: path.join(c.dirEstado, 'cartera.json'),
  sellos: path.join(c.dirEstado, 'aprobaciones.jsonl'),
});

// El plan de salida con el veredicto del simulador (vive en simulacion-<SIM>.json, no en el plan), para que
// evolucionar pueda comparar lo que dijo el simulador con lo que pasó.
function planConVeredicto(r) {
  const plan = leerJson(r.plan);
  const sim = leerJson(r.simulacion);
  if (!plan && !sim) return null;
  return { ...(plan || {}), veredicto_sim: sim?.veredicto ?? plan?.veredicto_sim ?? null };
}

function noPasa(ops, motivo, texto, extra = {}) {
  imprimir(ops, { ok: false, motivo, ...extra, aviso: NO_ASESORIA }, `NO SE MANDÓ NADA. ${texto}\n${NO_ASESORIA}`);
  return 1;
}

// Puerta 1: riesgo en PASA, vigente, con la misma huella de la orden actual y de los límites actuales.
function puertaRiesgo(c, r, sim) {
  const orden = leerJson(r.orden);
  if (!orden) return { motivo: 'sin-orden', texto: `[FALTA: orden de ${sim}] No hay orden-${sim}.json de la sesión ${c.sesion}. Arma la orden con la skill tamano.` };
  const riesgo = leerJson(r.riesgo);
  if (!riesgo) return { motivo: 'sin-riesgo', texto: `No hay revisión de riesgo de ${sim}. Pasa la orden por la skill riesgo.` };
  if (riesgo.veredicto !== 'PASA') return { motivo: 'riesgo-no-pasa', texto: `La revisión de riesgo de ${sim} dio ${riesgo.veredicto || 'algo que no entiendo'}. Sin PASA no hay ticket.` };
  if (riesgo.simulado !== false && !EN_PRUEBAS()) {
    return { motivo: 'riesgo-de-practica', texto: `La revisión de riesgo de ${sim} se hizo con reloj de prueba o datos de ejemplo: sirve para practicar, no para un ticket. Vuelve a correr riesgo con el reloj real (y --precio si no tienes llave).` };
  }
  const vence = Date.parse(riesgo.vence_el);
  if (!Number.isFinite(vence) || vence <= c.ahora.instante.getTime()) {
    return { motivo: 'riesgo-vencido', texto: `La revisión de riesgo de ${sim} venció (vale ${VIGENCIA_RIESGO_MIN} minutos). Vuelve a pasar la orden por riesgo.` };
  }
  const hashLim = hashLimites(c.limites);
  if (riesgo.limites_hash && riesgo.limites_hash !== hashLim) {
    return { motivo: 'limites-cambiaron', texto: 'Tus límites cambiaron después de la revisión de riesgo. Vuelve a pasar la orden por riesgo.' };
  }
  const huella = huellaOrden(orden, c.sesion, hashLim);
  if (riesgo.huella !== huella) {
    return { motivo: 'huella-distinta', texto: `La orden de ${sim} no es la misma que revisó riesgo (la huella no coincide). Vuelve a pasarla por riesgo.` };
  }
  return { orden, riesgo, huella };
}

// Sellos ya usados. Un sello con el mismo texto anotado a menos de 30 segundos de uno usado es su gemelo (el hook del
// plugin y el del proyecto corrieron a la vez sobre el mismo mensaje): también cuenta como usado.
const GEMELOS_MS = 30_000;
function usadosDe(c, r) {
  const usados = new Set();
  for (const o of leerJsonl(r.operaciones)) if (o.sello_id) usados.add(o.sello_id);
  const t = leerJson(r.ticket);
  for (const e of t?.eventos || []) if (e.sello_id) usados.add(e.sello_id);
  const sellos = leerJsonl(r.sellos);
  const usadosLista = sellos.filter((x) => usados.has(x.id));
  for (const x of sellos) {
    if (usadosLista.some((u) => u.texto === x.texto && Math.abs(Date.parse(u.ts) - Date.parse(x.ts)) < GEMELOS_MS)) usados.add(x.id);
  }
  return usados;
}

const MOTIVOS_SELLO = {
  'sin-sello': 'No hay frase de sello para esta orden.',
  'sello-viejo': `El sello tiene más de ${VIGENCIA_SELLO_MIN} minutos: ya no vale.`,
  'sello-usado': 'Ese sello ya se usó: cada sello vale para una sola orden.',
  'cantidad-distinta': 'El sello es para otra cantidad: no es esta orden.',
  'sello-sin-real': 'La orden es de dinero real y el sello no dice REAL.',
  'sello-real-en-papel': 'El sello dice REAL y la orden es de papel: no coinciden.',
};

// ARQ_PRUEBAS=1 solo lo pone el arnés de pruebas del plugin (la guardia niega cualquier comando que lo traiga).
const EN_PRUEBAS = () => process.env.ARQ_PRUEBAS === '1';

function revisarArqSi(ops) {
  if (process.env.ARQ_SI !== '1') {
    return noPasa(ops, 'sin-arq-si', 'Este paso solo corre con ARQ_SI=1, en primer plano, después de tu sello y con la aprobación de la guardia.');
  }
  return revisarSinTrucos(ops);
}

// La puerta del hook: enviar, cerrar y cancelar solo corren si puertas.mjs vio la forma canónica de ESTE comando y dejó
// su permiso. El permiso se borra al leerlo (vale una vez) y tiene que ser del mismo subcomando y símbolo. Así una
// invocación indirecta (una variable, una copia del script, otro programa que lo importa) nunca trae permiso.
function puertaPermiso(ops, sub) {
  const sim = simboloDe(ops);
  const ruta = path.join(carpetaEstado(proyectoDe(ops)), ARCHIVO_PERMISO);
  const permiso = leerJson(ruta);
  try { fs.unlinkSync(ruta); } catch { /* no había */ }
  const como = `ARQ_SI=1 node "<ruta>/skills/ticket/scripts/ticket.mjs" ${sub} --simbolo ${sim}`;
  if (!permiso) return noPasa(ops, 'sin-permiso-del-hook', `El hook de puertas no vio este comando en su forma exacta, así que no dejó permiso. Córrelo solo, en primer plano y tal cual: ${como}`);
  const edad = Date.now() - Date.parse(permiso.emitido_el);
  if (permiso.sub !== sub || String(permiso.simbolo || '').toUpperCase() !== sim || !Number.isFinite(edad) || edad < -60_000 || edad > PERMISO_SEG * 1000) {
    return noPasa(ops, 'permiso-no-coincide', `El permiso del hook no es de esta orden o ya venció (vale ${PERMISO_SEG / 60} minutos). Vuelve a correr: ${como}`);
  }
  return 0;
}

// En los pasos que mueven el cuaderno o el broker no hay reloj de prueba ni respuestas de ejemplo: --ahora revive un
// PASA o un sello vencido y --offline marcaría «enviado» algo que nunca salió.
function revisarSinTrucos(ops) {
  if (EN_PRUEBAS()) return 0;
  const trucos = ['ahora', 'offline'].filter((k) => ops[k] !== undefined);
  if (trucos.length) return noPasa(ops, 'opcion-de-prueba', `--${trucos.join(' y --')} es solo para las pruebas del plugin. Una orden corre con el reloj real y datos reales.`);
  return 0;
}

// ---------------------------------------------------------------------------------------------------------------
// Broker (Alpaca). Con --offline nada sale a la red: se lee o simula la respuesta.
// ---------------------------------------------------------------------------------------------------------------

function cabeceras() {
  const id = process.env.ALPACA_API_KEY, secreto = process.env.ALPACA_SECRET_KEY;
  if (!id || !secreto) throw new ErrorDatos('no hay llave de Alpaca en tu .env (ALPACA_API_KEY y ALPACA_SECRET_KEY). La pones tú; yo no la pido ni la veo.');
  return { 'APCA-API-KEY-ID': id, 'APCA-API-SECRET-KEY': secreto, 'content-type': 'application/json' };
}

async function broker(metodo, host, ruta, cuerpo) {
  let r;
  try {
    r = await fetch(host + ruta, { method: metodo, headers: cabeceras(), body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  } catch (e) {
    throw new ErrorDatos(`no pude conectar con ${new URL(host).host}: ${e.message}`);
  }
  const texto = await r.text();
  let datos = null;
  try { datos = texto ? JSON.parse(texto) : null; } catch { datos = null; }
  if (!r.ok) throw new ErrorDatos(`${new URL(host).host} respondió ${r.status}${datos?.message ? `: ${datos.message}` : ''}`);
  return datos;
}

function dirOff(ops) {
  return typeof ops.offline === 'string' ? path.resolve(ops.offline) : path.join(AQUI, 'fixtures');
}

// ---------------------------------------------------------------------------------------------------------------
// Subcomandos
// ---------------------------------------------------------------------------------------------------------------

async function mostrar(ops) {
  const sim = simboloDe(ops);
  const c = contexto(ops);
  const r = rutas(c, sim);
  const p = puertaRiesgo(c, r, sim);
  if (p.motivo) return noPasa(ops, p.motivo, p.texto);
  const previo = leerJson(r.ticket);
  if (previo && previo.huella === p.huella && YA_ENVIADA.has(previo.estado)) {
    return noPasa(ops, 'duplicada', `Esta orden ya está en estado «${previo.estado}». No se manda dos veces.`, { ticket: previo });
  }
  const { orden, huella } = p;
  const real = orden.modo === 'real';
  const frase = fraseDeSello('compra', sim, orden.cantidad, real);
  const capital = Number(c.limites.cuenta?.capital);
  const precio = Number(orden.precio_limite ?? orden.precio_referencia);
  const riesgoUsd = redondear(orden.cantidad * (precio - orden.stop), 2);
  const ticket = {
    v: 1, hecho_el: marcaDeTiempo(), sesion: c.sesion, simbolo: sim, huella, estado: 'listo', frase_de_sello: frase,
    destino: orden.destino || 'cuaderno', modo: real ? 'real' : 'papel', orden,
    precio_revisado: p.riesgo.precio_fresco || null,
    eventos: [{ ts: c.ahora.instante.toISOString(), que: 'mostrado' }], broker: null,
  };
  escribirJson(r.ticket, ticket);
  const modoTxt = real ? 'DINERO REAL' : 'MODO PAPEL';
  const texto = [
    `TICKET · ${modoTxt}`,
    `${sim} · compra ${orden.cantidad} acciones · ${orden.tipo === 'mercado' ? 'a mercado' : `límite ${precio.toFixed(2)}`} · vigencia: el día`,
    `Stop ${Number(orden.stop).toFixed(2)} · objetivo ${orden.objetivo === null ? '[FALTA: objetivo]' : Number(orden.objetivo).toFixed(2)}`,
    `Costo ${usd(orden.cantidad * precio)} · riesgo al stop ${usd(riesgoUsd)} (${pct(riesgoPctCuenta(orden, riesgoUsd, capital), 2)} de la cuenta)`,
    `Destino: ${ticket.destino} · riesgo PASA hasta ${partesEn(new Date(p.riesgo.vence_el)).hora} NY`,
    // De dónde salió el precio que revisó riesgo (Alpaca, precios.json de alertas o dictado a mano).
    `Precio revisado: ${p.riesgo.precio_fresco?.texto || (p.riesgo.precio_fresco ? `${p.riesgo.precio_fresco.precio} de ${p.riesgo.precio_fresco.de} a las ${p.riesgo.precio_fresco.hora_ny} NY` : '[FALTA: de dónde salió el precio]')}`,
    '',
    'Para mandarla, escribe solo esto, en un mensaje aparte:',
    frase,
    '',
    NO_ASESORIA,
  ].join('\n');
  imprimir(ops, { ok: true, ticket, riesgo_usd: riesgoUsd, aviso: NO_ASESORIA }, texto);
  return 0;
}

async function enviar(ops) {
  if (revisarArqSi(ops)) return 1;
  if (puertaPermiso(ops, 'enviar')) return 1;
  const sim = simboloDe(ops);
  const c = contexto(ops);
  const r = rutas(c, sim);
  const rotos = techosRotos(c.limites);
  if (rotos.length || c.limites.require_stop === false) {
    return noPasa(ops, 'limites-invalidos', `Tus límites no son válidos para mandar órdenes: ${[...rotos, ...(c.limites.require_stop === false ? ['require_stop está en false'] : [])].join('; ')}.`);
  }
  const p = puertaRiesgo(c, r, sim);
  if (p.motivo) return noPasa(ops, p.motivo, p.texto);
  const { orden, huella } = p;
  if (!Number.isFinite(Number(orden.stop)) || orden.lado !== 'compra' || !(orden.cantidad > 0) || !Number.isInteger(orden.cantidad)) {
    return noPasa(ops, 'orden-invalida', 'La orden no es una compra larga con stop y acciones enteras.');
  }
  const ticket = leerJson(r.ticket);
  if (ticket && ticket.huella === huella && YA_ENVIADA.has(ticket.estado)) {
    return noPasa(ops, 'duplicada', `Esta orden ya está en estado «${ticket.estado}». No se manda dos veces.`);
  }
  const operaciones = leerJsonl(r.operaciones);
  if (operaciones.some((o) => o.huella === huella && o.que === 'enviada')) {
    return noPasa(ops, 'duplicada', 'Esta orden ya se envió antes (misma huella). No se manda dos veces.');
  }
  if (!ticket || ticket.huella !== huella || ticket.estado !== 'listo') {
    return noPasa(ops, 'sin-ticket', 'Primero se muestra el ticket (mostrar) y la persona lo lee. No hay un ticket listo de esta orden.');
  }
  if (!mismaOrden(ticket.orden, orden)) {
    return noPasa(ops, 'orden-cambio', 'La orden cambió desde que se mostró el ticket. Vuelve a pasarla por riesgo y a mostrar el ticket.');
  }
  const real = orden.modo === 'real';
  const s = buscarSello(leerJsonl(r.sellos), { tipo: 'compra', simbolo: sim, cantidad: orden.cantidad, real }, c.ahora.instante.getTime(), usadosDe(c, r));
  if (!s.sello) return noPasa(ops, s.motivo, `${MOTIVOS_SELLO[s.motivo]} La frase exacta es: ${ticket.frase_de_sello}`);
  const destino = orden.destino || 'cuaderno';
  if (real) {
    const faltan = faltanParaReal({ limites: c.limites, env: process.env, operaciones, sello: s.sello, destino });
    if (faltan.length) return noPasa(ops, 'real-sin-interruptores', `Para dinero real falta: ${faltan.join('; ')}.`, { faltan });
  }
  const ts = c.ahora.instante.toISOString();
  const evento = { ts, que: 'enviada', sello_id: s.sello.id };
  const linea = {
    ts, que: 'enviada', sesion: c.sesion, simbolo: sim, cantidad: orden.cantidad, tipo: orden.tipo,
    entrada: orden.precio_limite ?? orden.precio_referencia, stop: orden.stop, objetivo: orden.objetivo,
    huella, sello_id: s.sello.id, destino, modo: real ? 'real' : 'papel',
  };

  if (destino === 'cuaderno') {
    anexarJsonl(r.operaciones, linea);
    escribirJson(r.ticket, { ...ticket, estado: 'enviado', eventos: [...ticket.eventos, evento] });
    imprimir(ops, { ok: true, estado: 'enviado', destino, huella, aviso: NO_ASESORIA },
      `Orden anotada en tu cuaderno de papel: ${sim} ${orden.cantidad} acciones. El llenado lo decide «resultado» con las velas.\n${NO_ASESORIA}`);
    return 0;
  }
  if (destino === 'alpaca') {
    const host = real ? HOST_REAL : HOST_PAPEL;
    const cuerpo = ordenAlpaca(orden, huella);
    const resp = ops.offline
      ? { id: `simulado-${huella}`, client_order_id: huella, status: 'accepted', simulado: true }
      : await broker('POST', host, '/v2/orders', cuerpo);
    anexarJsonl(r.operaciones, linea);
    const brokerInfo = { host: new URL(host).host, id: resp?.id || null, client_order_id: huella, estado: resp?.status || null, simulado: Boolean(ops.offline) };
    escribirJson(r.ticket, { ...ticket, estado: 'enviado', eventos: [...ticket.eventos, evento], broker: brokerInfo });
    imprimir(ops, { ok: true, estado: 'enviado', destino, huella, broker: brokerInfo, cuerpo, aviso: NO_ASESORIA },
      `Orden enviada a Alpaca (${real ? 'DINERO REAL' : 'cuenta de práctica'}${ops.offline ? ', simulado sin red' : ''}): ${sim} ${orden.cantidad} acciones, id de cliente ${huella}.\n${NO_ASESORIA}`);
    return 0;
  }
  if (destino === 'mcp') {
    const vence = new Date(c.ahora.instante.getTime() + VIGENCIA_SELLO_MIN * 60_000).toISOString();
    const autorizacion = { simbolo: sim, cantidad: orden.cantidad, lado: 'compra', tipo: orden.tipo, precio_limite: orden.precio_limite, stop: orden.stop, objetivo: orden.objetivo, vence_el: vence };
    // Se anota como enviada ya al sellar: así cuenta para operaciones por día, duplicadas y racha aunque el llenado lo
    // registres después con resultado --llenado. Peor caso: cuenta una orden que al final no mandaste (más prudente).
    anexarJsonl(r.operaciones, linea);
    escribirJson(r.ticket, { ...ticket, estado: 'sellado', autorizacion, eventos: [...ticket.eventos, { ...evento, que: 'sellado' }] });
    imprimir(ops, { ok: true, estado: 'sellado', destino, huella, autorizacion, aviso: NO_ASESORIA },
      `Ticket sellado para tu broker conectado y anotado como enviado en tu cuaderno. Llama a su herramienta de órdenes con exactamente: ${sim}, compra, ${orden.cantidad} acciones${orden.precio_limite ? `, límite ${orden.precio_limite}` : ''}, stop ${orden.stop}${orden.objetivo ? `, objetivo ${orden.objetivo}` : ''}. Vale hasta ${partesEn(new Date(vence)).hora} NY. Cuando se llene, regístralo con: resultado --simbolo ${sim} --llenado PRECIO.\n${NO_ASESORIA}`);
    return 0;
  }
  return noPasa(ops, 'destino-desconocido', `No conozco el destino «${destino}». Puede ser cuaderno, alpaca o mcp.`);
}

async function velasDeSesion(ops, c, sim, vela) {
  if (ops.csv) return leerCsvBarras(path.resolve(ops.csv)).filter((b) => b.fecha === c.sesion);
  const mapa = await barras({ simbolos: [sim], vela, desde: c.sesion, hasta: c.sesion, ops, aqui: AQUI });
  return (mapa[sim] || []).filter((b) => b.fecha === c.sesion);
}

function horaSalidaDe(c, plan) {
  if (plan?.plano_a && /^\d{2}:\d{2}$/.test(plan.plano_a)) return plan.plano_a;
  let cierre = '16:00';
  try { cierre = estadoMercado({ fecha: c.sesion, minutos: 600, dia: new Date(`${c.sesion}T12:00:00Z`).getUTCDay() }, cargarCalendario(AQUI)).cierra || cierre; } catch { /* sin calendario: 16:00 */ }
  const antes = Number(c.limites.horario?.minutos_antes_del_cierre ?? MIN_ANTES_DEL_CIERRE);
  return aHora(aMin(cierre) - antes);
}

function lineaBitacora(c, sim, cerrada, plan) {
  return `- ${c.sesion} · ${sim} · ${plan?.setup || '[FALTA: setup]'} · ${cerrada.cantidad} acc · entrada ${cerrada.entrada.toFixed(2)} · stop ${Number(cerrada.stop).toFixed(2)} · salida ${cerrada.salida.toFixed(2)} (${cerrada.motivo_salida}) · ${enR(cerrada.r)} · ${cerrada.modo} · trabajo/${c.sesion}-sesion/`;
}

function carteraDe(c, r) {
  return leerJson(r.cartera) || { v: 1, modo: c.limites.paper === false ? 'real' : 'papel', moneda: 'USD', efectivo: Number(c.limites.cuenta?.capital) || 0, posiciones: [] };
}

// Registra llenado y cierre en cartera, operaciones y ticket. Idempotente: no repite líneas ya escritas.
function registrar(c, r, sim, ticket, res, plan) {
  const ops0 = leerJsonl(r.operaciones);
  const ya = (que) => ops0.some((o) => o.huella === ticket.huella && o.que === que);
  const orden = ticket.orden;
  const base = { sesion: c.sesion, simbolo: sim, cantidad: orden.cantidad, stop: orden.stop, objetivo: orden.objetivo, huella: ticket.huella, destino: ticket.destino, modo: ticket.modo, setup: plan?.setup || null };
  const eventos = [...(ticket.eventos || [])];
  const cartera = carteraDe(c, r);
  let cerrada = null;
  if (res.llenado && !ya('llena')) {
    const e = res.llenado.precio * (1 + COSTO_BPS / 10_000);
    cartera.efectivo = redondear(cartera.efectivo - e * orden.cantidad, 2);
    cartera.posiciones = [...(cartera.posiciones || []).filter((x) => x.huella !== ticket.huella),
      { simbolo: sim, cantidad: orden.cantidad, entrada: res.llenado.precio, stop: orden.stop, objetivo: orden.objetivo, abierta_el: `${res.llenado.fecha} ${res.llenado.hora}`, huella: ticket.huella }];
    anexarJsonl(r.operaciones, { ts: marcaDeTiempo(), que: 'llena', ...base, entrada: res.llenado.precio });
    eventos.push({ ts: marcaDeTiempo(), que: 'llena', precio: res.llenado.precio, hora_ny: res.llenado.hora });
  }
  if (res.estado === 'cerrado' && !ya('cerrada')) {
    const { r: rr, salida_neta } = rNeto(res.llenado.precio, res.salida.precio, orden.stop);
    cartera.efectivo = redondear(cartera.efectivo + salida_neta * orden.cantidad, 2);
    cartera.posiciones = (cartera.posiciones || []).filter((x) => x.huella !== ticket.huella);
    const enviada = ops0.find((o) => o.huella === ticket.huella && o.que === 'enviada');
    cerrada = { ts: marcaDeTiempo(), que: 'cerrada', ...base, entrada: res.llenado.precio, salida: res.salida.precio, motivo_salida: res.salida.motivo, r: rr, pnl_usd: redondear((salida_neta - res.llenado.precio * (1 + COSTO_BPS / 10_000)) * orden.cantidad, 2), veredicto_sim: plan?.veredicto_sim || null, sello_id: enviada?.sello_id || null };
    anexarJsonl(r.operaciones, cerrada);
    eventos.push({ ts: marcaDeTiempo(), que: 'cerrada', precio: res.salida.precio, motivo: res.salida.motivo, hora_ny: res.salida.hora });
  }
  if (res.estado === 'vencido' && !ya('vencida')) {
    anexarJsonl(r.operaciones, { ts: marcaDeTiempo(), que: 'vencida', ...base });
    eventos.push({ ts: marcaDeTiempo(), que: 'vencida' });
  }
  escribirJson(r.cartera, cartera);
  const nuevo = { ...ticket, estado: res.estado, eventos, llenado: res.llenado || ticket.llenado || null };
  escribirJson(r.ticket, nuevo);
  return { ticket: nuevo, cerrada };
}

async function resultado(ops) {
  if (revisarSinTrucos(ops)) return 1;
  const sim = simboloDe(ops);
  const c = contexto(ops);
  const r = rutas(c, sim);
  const ticket = leerJson(r.ticket);
  if (!ticket) return noPasa(ops, 'sin-ticket', `No hay ticket de ${sim} en la sesión ${c.sesion}.`);
  const plan = planConVeredicto(r);
  if (['cerrado', 'vencido', 'cancelado', 'rechazado'].includes(ticket.estado)) {
    const cerrada = leerJsonl(r.operaciones).find((o) => o.huella === ticket.huella && o.que === 'cerrada') || null;
    imprimir(ops, { ok: true, estado: ticket.estado, cerrada, ya_registrado: true, bitacora: cerrada ? lineaBitacora(c, sim, cerrada, plan) : null, aviso: NO_ASESORIA },
      `${sim} ya está en estado «${ticket.estado}»; no registré nada nuevo.${cerrada ? `\n${lineaBitacora(c, sim, cerrada, plan)}` : ''}\n${NO_ASESORIA}`);
    return 0;
  }
  const abiertos = ticket.destino === 'mcp' ? ['sellado', 'enviado', 'lleno'] : ['enviado', 'lleno'];
  if (!abiertos.includes(ticket.estado)) return noPasa(ops, 'no-enviada', `El ticket de ${sim} está en «${ticket.estado}»: no hay orden enviada que registrar.`);
  if (ticket.destino !== 'mcp' && ['llenado', 'salida', 'motivo', 'vencida'].some((k) => ops[k] !== undefined)) {
    throw new ErrorUso('--llenado, --salida, --motivo y --vencida son solo para un broker conectado por MCP; con el cuaderno o Alpaca el resultado se lee solo');
  }

  let res;
  if (ticket.destino === 'cuaderno') {
    const vela = ops.vela === undefined ? 10 : Number(ops.vela);
    if (![5, 10, 15].includes(vela)) throw new ErrorUso('--vela puede ser 5, 10 o 15');
    const enviada = (ticket.eventos || []).find((e) => e.que === 'enviada');
    const desde = enviada ? partesEn(new Date(enviada.ts)).hora : '00:00';
    const velas = (await velasDeSesion(ops, c, sim, vela)).filter((b) => b.hora >= desde);
    const tiempoMax = Number(plan?.tiempo_max_min ?? c.limites.horario?.tiempo_max_min ?? TIEMPO_MAX_MIN);
    const orden = { ...ticket.orden, precio_limite: Number(ticket.orden.precio_limite ?? ticket.orden.precio_referencia), stop: Number(ticket.orden.stop), objetivo: ticket.orden.objetivo === null ? null : Number(ticket.orden.objetivo) };
    res = simularCuaderno({ velas, orden, vela_min: vela, hora_salida: horaSalidaDe(c, plan), tiempo_max_min: tiempoMax, llenado_previo: ticket.llenado || null });
  } else if (ticket.destino === 'alpaca') {
    let o;
    if (ops.offline) o = leerJson(path.join(dirOff(ops), 'alpaca-orden.json'));
    else o = await broker('GET', `https://${ticket.broker?.host || new URL(HOST_PAPEL).host}`, `/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(ticket.huella)}&nested=true`);
    if (!o) throw new ErrorDatos('no tengo el estado de la orden en el broker');
    res = deAlpaca(o);
    // Después de un cierre manual las patas quedan canceladas y la venta es otra orden: su precio cierra la operación.
    if (res.estado === 'lleno' && ticket.broker?.cierre_id) {
      const host = `https://${ticket.broker?.host || new URL(HOST_PAPEL).host}`;
      const cierre = ops.offline
        ? leerJson(path.join(dirOff(ops), 'alpaca-cierre.json'))
        : await broker('GET', host, `/v2/orders/${encodeURIComponent(ticket.broker.cierre_id)}`);
      const salida = salidaDeCierre(cierre);
      if (salida) res = { estado: 'cerrado', llenado: res.llenado, salida };
    }
  } else {
    res = resultadoMcp(ops, c, ticket);
    if (res.motivo) return noPasa(ops, res.motivo, res.texto);
  }
  if (res.estado === 'enviado') {
    imprimir(ops, { ok: true, estado: 'enviado', aviso: NO_ASESORIA }, `${sim}: todavía no hay velas suficientes para decidir el llenado. Vuelve a correr resultado más tarde.\n${NO_ASESORIA}`);
    return 0;
  }
  const { ticket: nuevo, cerrada } = registrar(c, r, sim, ticket, res, plan);
  const partes = [`${sim}: ${nuevo.estado}.`];
  if (res.llenado) partes.push(`Llenado a ${res.llenado.precio.toFixed(2)} (${res.llenado.hora} NY).`);
  if (cerrada) partes.push(`Salida a ${cerrada.salida.toFixed(2)} por ${cerrada.motivo_salida} · ${enR(cerrada.r)} neto de costos (${COSTO_BPS} pb por lado).`, lineaBitacora(c, sim, cerrada, plan));
  if (nuevo.estado === 'vencido') partes.push(`No se llenó en ${VELAS_PARA_LLENAR} velas: la orden venció.`);
  if (nuevo.estado === 'lleno') partes.push('La posición sigue abierta. Vuelve a correr resultado más tarde, o ciérrala con su sello.');
  imprimir(ops, { ok: true, estado: nuevo.estado, llenado: res.llenado || null, cerrada, bitacora: cerrada ? lineaBitacora(c, sim, cerrada, plan) : null, aviso: NO_ASESORIA }, `${partes.join('\n')}\n${NO_ASESORIA}`);
  return 0;
}

// Estado de una orden bracket de Alpaca → nuestro resultado.
export function deAlpaca(o) {
  const st = String(o.status || '');
  if (['canceled', 'expired'].includes(st) && !Number(o.filled_qty)) return { estado: st === 'expired' ? 'vencido' : 'cancelado' };
  if (st === 'rejected') return { estado: 'rechazado' };
  if (st !== 'filled') return { estado: 'enviado' };
  const fecha = o.filled_at ? partesEn(new Date(o.filled_at)).fecha : null;
  const llenado = { precio: Number(o.filled_avg_price), hora: o.filled_at ? partesEn(new Date(o.filled_at)).hora : null, fecha };
  const pata = (o.legs || []).find((l) => l.status === 'filled');
  if (!pata) return { estado: 'lleno', llenado };
  const motivo = pata.type === 'limit' ? 'objetivo' : 'stop';
  return { estado: 'cerrado', llenado, salida: { precio: Number(pata.filled_avg_price), motivo, hora: pata.filled_at ? partesEn(new Date(pata.filled_at)).hora : null } };
}

// La orden de venta que manda DELETE /v2/positions → la salida por cierre manual, si ya se llenó.
export function salidaDeCierre(o) {
  if (!o || String(o.status) !== 'filled' || !Number.isFinite(Number(o.filled_avg_price))) return null;
  return { precio: Number(o.filled_avg_price), motivo: 'cierre-manual', hora: o.filled_at ? partesEn(new Date(o.filled_at)).hora : null };
}

// Motivos de salida que se pueden registrar a mano para un broker por MCP (los mismos que usa el cuaderno).
const MOTIVOS_SALIDA = new Set(['stop', 'objetivo', 'plano_a', 'tiempo_max', 'cierre-manual']);

// Broker por MCP: el llenado y la salida los lees con su herramienta y me los pasas; el script los registra igual que
// el cuaderno (cartera, operaciones, ticket), así cuentan para la pérdida del día y la racha.
export function resultadoMcp(ops, c, ticket) {
  const como = `resultado --simbolo ${ticket.simbolo} --llenado PRECIO [--salida PRECIO --motivo stop|objetivo|plano_a|tiempo_max|cierre-manual], o --vencida si no se llenó`;
  const precioDe = (k) => {
    const n = Number(ops[k]);
    if (!Number.isFinite(n) || n <= 0) throw new ErrorUso(`--${k} es un precio mayor que 0`);
    return n;
  };
  if (ops.vencida) {
    if (ticket.llenado || ops.llenado !== undefined || ops.salida !== undefined) throw new ErrorUso('--vencida es para una orden que no se llenó: no va con --llenado ni --salida');
    return { estado: 'vencido' };
  }
  let llenado = ticket.llenado || null;
  if (ops.llenado !== undefined) {
    const precio = precioDe('llenado');
    if (llenado && Math.abs(llenado.precio - precio) > 0.0001) throw new ErrorUso(`el llenado de ${ticket.simbolo} ya está registrado a ${llenado.precio}; no se cambia`);
    llenado = llenado || { precio, hora: c.ahora.hora, fecha: c.sesion };
  }
  if (!llenado) return { motivo: 'falta-llenado', texto: `Con un broker por MCP, lee el llenado con su herramienta y regístralo: ${como}.` };
  if (ops.salida === undefined) {
    if (ops.motivo !== undefined) throw new ErrorUso('--motivo va con --salida');
    return { estado: 'lleno', llenado };
  }
  const motivo = ops.motivo === undefined ? 'cierre-manual' : String(ops.motivo);
  if (!MOTIVOS_SALIDA.has(motivo)) throw new ErrorUso(`--motivo puede ser ${[...MOTIVOS_SALIDA].join(', ')}`);
  return { estado: 'cerrado', llenado, salida: { precio: precioDe('salida'), motivo, hora: c.ahora.hora } };
}

async function cerrar(ops) {
  if (revisarArqSi(ops)) return 1;
  if (puertaPermiso(ops, 'cerrar')) return 1;
  const sim = simboloDe(ops);
  const c = contexto(ops);
  const r = rutas(c, sim);
  const ticket = leerJson(r.ticket);
  // Con un broker MCP el estado del llenado vive en el broker: un ticket sellado puede tener posición.
  const conPosicion = ticket && (ticket.estado === 'lleno' || (ticket.destino === 'mcp' && ticket.estado === 'sellado'));
  if (!conPosicion) return noPasa(ops, 'sin-posicion', `No hay una posición abierta de ${sim} en la sesión ${c.sesion}.`);
  const s = buscarSello(leerJsonl(r.sellos), { tipo: 'cierra', simbolo: sim }, c.ahora.instante.getTime(), usadosDe(c, r));
  if (!s.sello) return noPasa(ops, s.motivo, `${MOTIVOS_SELLO[s.motivo]} La frase exacta es: ${fraseDeSello('cierra', sim)}`);
  const ts = c.ahora.instante.toISOString();
  const plan = planConVeredicto(r);
  const canceladas = [];
  if (ticket.destino === 'cuaderno') {
    for (const pata of ['objetivo', 'stop']) canceladas.push({ pata, id: `${ticket.huella}-${pata}` });
    let precio = Number(ops.precio);
    if (!Number.isFinite(precio) || precio <= 0) {
      const inst = await instantaneas({ simbolos: [sim], ops, aqui: AQUI }).catch(() => ({}));
      precio = Number(inst[sim]?.precio);
    }
    if (!Number.isFinite(precio) || precio <= 0) return noPasa(ops, 'sin-precio', `[FALTA: precio de ${sim}] Pásame el precio con --precio o conecta tu llave de Alpaca.`);
    const t1 = { ...ticket, eventos: [...ticket.eventos, ...canceladas.map((x) => ({ ts, que: 'pata-cancelada', pata: x.pata })), { ts, que: 'cierre-sellado', sello_id: s.sello.id }] };
    const res = { estado: 'cerrado', llenado: ticket.llenado, salida: { precio, motivo: 'cierre-manual', hora: c.ahora.hora } };
    const { cerrada } = registrar(c, r, sim, t1, res, plan);
    imprimir(ops, { ok: true, estado: 'cerrado', canceladas, cerrada, bitacora: cerrada ? lineaBitacora(c, sim, cerrada, plan) : null, aviso: NO_ASESORIA },
      `Patas canceladas una por una: ${canceladas.map((x) => x.pata).join(', ')}. Posición de ${sim} cerrada en el cuaderno a ${precio.toFixed(2)}.${cerrada ? `\n${lineaBitacora(c, sim, cerrada, plan)}` : ''}\n${NO_ASESORIA}`);
    return 0;
  }
  if (ticket.destino === 'alpaca') {
    const host = `https://${ticket.broker?.host || new URL(HOST_PAPEL).host}`;
    const abiertas = ops.offline
      ? (leerJson(path.join(dirOff(ops), 'alpaca-abiertas.json')) || [])
      : await broker('GET', host, `/v2/orders?status=open&nested=true&symbols=${encodeURIComponent(sim)}`);
    const ids = [];
    for (const o of abiertas || []) {
      if (String(o.symbol).toUpperCase() !== sim) continue;
      for (const pata of [o, ...(o.legs || [])]) if (pata.id && ['new', 'accepted', 'held', 'pending_new', 'partially_filled'].includes(pata.status)) ids.push(pata.id);
    }
    for (const id of ids) {
      if (!ops.offline) await broker('DELETE', host, `/v2/orders/${encodeURIComponent(id)}`);
      canceladas.push({ id });
    }
    const resp = ops.offline ? { id: `simulado-cierre-${ticket.huella}`, simulado: true } : await broker('DELETE', host, `/v2/positions/${encodeURIComponent(sim)}`);
    // DELETE /v2/positions devuelve la orden de venta: su id es lo que resultado lee para registrar el cierre.
    const brokerConCierre = { ...(ticket.broker || {}), cierre_id: resp?.id || null };
    escribirJson(r.ticket, { ...ticket, estado: 'lleno', broker: brokerConCierre, eventos: [...ticket.eventos, ...canceladas.map((x) => ({ ts, que: 'pata-cancelada', id: x.id })), { ts, que: 'cierre-enviado', sello_id: s.sello.id }] });
    anexarJsonl(r.operaciones, { ts, que: 'cierre-enviado', sesion: c.sesion, simbolo: sim, huella: ticket.huella, sello_id: s.sello.id, destino: 'alpaca', modo: ticket.modo });
    imprimir(ops, { ok: true, estado: 'cierre-enviado', canceladas, broker: resp, aviso: NO_ASESORIA },
      `Cancelé ${canceladas.length} orden(es) pendiente(s) de ${sim}, una por una, y mandé la venta a mercado de esa posición. Corre resultado para registrar el precio.\n${NO_ASESORIA}`);
    return 0;
  }
  const vence = new Date(c.ahora.instante.getTime() + VIGENCIA_SELLO_MIN * 60_000).toISOString();
  escribirJson(r.ticket, { ...ticket, autorizacion: { simbolo: sim, cantidad: ticket.orden.cantidad, lado: 'venta', vence_el: vence }, eventos: [...ticket.eventos, { ts, que: 'cierre-sellado', sello_id: s.sello.id }] });
  imprimir(ops, { ok: true, estado: 'cierre-sellado', aviso: NO_ASESORIA }, `Cierre sellado. Cancela con la herramienta de tu broker cada orden pendiente de ${sim}, una por una, y luego cierra solo esa posición.\n${NO_ASESORIA}`);
  return 0;
}

async function cancelar(ops) {
  if (revisarArqSi(ops)) return 1;
  if (puertaPermiso(ops, 'cancelar')) return 1;
  const sim = simboloDe(ops);
  const c = contexto(ops);
  const r = rutas(c, sim);
  const ticket = leerJson(r.ticket);
  if (!ticket || !['enviado', 'sellado'].includes(ticket.estado)) return noPasa(ops, 'nada-que-cancelar', `No hay una orden abierta sin llenar de ${sim}. Si ya se llenó, se cierra (sí cierra ${sim}).`);
  const s = buscarSello(leerJsonl(r.sellos), { tipo: 'cancela', simbolo: sim }, c.ahora.instante.getTime(), usadosDe(c, r));
  if (!s.sello) return noPasa(ops, s.motivo, `${MOTIVOS_SELLO[s.motivo]} La frase exacta es: ${fraseDeSello('cancela', sim)}`);
  const ts = c.ahora.instante.toISOString();
  if (ticket.destino === 'alpaca' && ticket.broker?.id && !ops.offline) {
    await broker('DELETE', `https://${ticket.broker.host}`, `/v2/orders/${encodeURIComponent(ticket.broker.id)}`);
  }
  // Con un broker MCP, el hook de puertas solo deja pasar una cancelación con esta autorización vigente.
  const autorizacion = ticket.destino === 'mcp'
    ? { simbolo: sim, cantidad: ticket.orden.cantidad, lado: 'cancela', vence_el: new Date(c.ahora.instante.getTime() + VIGENCIA_SELLO_MIN * 60_000).toISOString() }
    : null;
  escribirJson(r.ticket, { ...ticket, estado: 'cancelado', autorizacion, eventos: [...ticket.eventos, { ts, que: 'cancelada', sello_id: s.sello.id }] });
  anexarJsonl(r.operaciones, { ts, que: 'cancelada', sesion: c.sesion, simbolo: sim, cantidad: ticket.orden.cantidad, huella: ticket.huella, sello_id: s.sello.id, destino: ticket.destino, modo: ticket.modo });
  imprimir(ops, { ok: true, estado: 'cancelado', aviso: NO_ASESORIA }, `Orden de ${sim} cancelada${ticket.destino === 'mcp' ? ' en el ticket; cancélala también con la herramienta de tu broker, solo esa' : ''}.\n${NO_ASESORIA}`);
  return 0;
}

async function bitacora(ops) {
  const proyecto = proyectoDe(ops);
  const n = ops.n === undefined ? 10 : Number(ops.n);
  if (!Number.isInteger(n) || n < 1 || n > 500) throw new ErrorUso('--n va de 1 a 500');
  const lineas = leerJsonl(path.join(carpetaEstado(proyecto), 'operaciones.jsonl')).slice(-n);
  const texto = lineas.length
    ? lineas.map((o) => `${o.ts} · ${o.que} · ${o.simbolo} · ${o.cantidad ?? ''} · ${o.modo || ''}${o.r !== undefined && o.r !== null ? ` · ${enR(o.r)}` : ''}`).join('\n')
    : 'Tu cuaderno todavía no tiene operaciones.';
  imprimir(ops, { ok: true, lineas }, texto);
  return 0;
}

const SUBCOMANDOS = { mostrar, enviar, resultado, cerrar, cancelar, bitacora };

async function main() {
  const argv = process.argv.slice(2);
  const { ops, pos } = leerArgs(argv, { str: ['simbolo', 'csv', 'motivo'], num: ['vela', 'precio', 'n', 'llenado', 'salida'], bool: ['vencida'] });
  if (ops.help || !pos.length) { process.stdout.write(AYUDA + '\n'); return ops.help ? 0 : 2; }
  // El subcomando va primero: así la guardia lo reconoce siempre, sin importar el orden de las opciones.
  if (argv[0] !== pos[0]) throw new ErrorUso(`el subcomando va primero: node ticket.mjs ${pos[0]} --simbolo …`);
  const fn = SUBCOMANDOS[pos[0]];
  if (!fn || pos.length > 1) throw new ErrorUso(`subcomando desconocido: «${pos.join(' ')}». Usa mostrar, enviar, resultado, cerrar, cancelar o bitacora`);
  return fn(ops);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal(main);
