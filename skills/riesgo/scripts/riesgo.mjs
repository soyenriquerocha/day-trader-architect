#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// riesgo.mjs: primera de las tres puertas de una orden. Pasa una orden por tus límites (15 revisiones en cuatro
// familias) y deja una huella que vence. No manda nada a ningún lado.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AQUI, AVISO_EJEMPLO, NO_ASESORIA, VIGENCIA_RIESGO_MIN, FRESCURA_PRECIO_MIN, ErrorUso,
  leerArgs, principal, imprimir, proyectoDe, cargarEnv, leerJson, escribirJson, leerJsonl, carpetaSesion, carpetaEstado,
  ahoraNY, cargarCalendario, estadoMercado, avisosCalendario, aMin, aHora, partesEn, dosHoras,
  redondear, usd, sha256, instantaneas, cargarLimites, techosRotos, hashLimites, horarioDe, simboloDe, marcaDeTiempo, RE_SIMBOLO,
} from './apoyo.mjs';

const AYUDA = `riesgo.mjs: revisa una orden contra tus límites antes de que exista un ticket.

Uso:
  node riesgo.mjs revisar --simbolo ZZAA [--precio X] [--orden <archivo>]
  node riesgo.mjs limites

Lee de tu proyecto: memoria/limites.json, trabajo/<fecha>-sesion/orden-<SIM>.json (de la skill tamano),
plan-<SIM>.json, precios.json, trabajo/estado/cartera.json y operaciones.jsonl.
Opciones:
  --precio X        Precio actual si no hay uno fresco en precios.json (se toma como de este minuto).
  --orden <archivo> Otra ruta para la orden.
  --offline [dir]   Precio de ejemplo. Sin red.
  --ahora "AAAA-MM-DD HH:MM"  --proyecto <dir>  --sesion AAAA-MM-DD  --no-escribir  --json

Salida: 0 = PASA · 1 = NO PASA (o límites sobre los techos) · 2 = error de uso o falta limites.json.
${NO_ASESORIA} Aplica tus reglas; no decide por ti.`;

// Frescura: además de tener menos de 3 minutos, el precio no puede estar más de 0.3R arriba de la entrada del plan
// (más lejos ya sería perseguir).
const PERSEGUIR_R = 0.3;
// Racha: tras 2 pérdidas seguidas hoy, pausa de 30 minutos (valores por defecto si limites.json no los trae).
const RACHA_PERDIDAS = 2;
const RACHA_MINUTOS = 30;

const FAMILIAS = {
  forma: ['forma', 'activo'],
  permisos: ['solo-largos', 'sin-margen', 'lista-negra'],
  tamano: ['stop', 'riesgo-por-operacion', 'posicion-max', 'relacion'],
  dia: ['perdida-del-dia', 'operaciones-del-dia', 'ventana', 'racha', 'duplicada', 'frescura'],
};
const FAMILIA_DE = Object.fromEntries(Object.entries(FAMILIAS).flatMap(([f, ids]) => ids.map((id) => [id, f])));

// Huella de la orden exacta: cambia si cambia cualquier campo o los límites.
export function huellaOrden(orden, fecha, limitesHash) {
  const campos = ['v1', fecha, orden.simbolo, orden.lado, orden.cantidad, orden.precio_limite ?? '', orden.stop ?? '', orden.objetivo ?? '', orden.modo, limitesHash];
  return sha256(campos.map((x) => String(x)).join('|')).slice(0, 20);
}

// La sesión de una línea del cuaderno: la que trae escrita; si es una línea vieja sin sesión, la fecha NY de su ts.
// (ts es cuándo se corrió el script: una pérdida registrada a la mañana siguiente es de la sesión anterior.)
export function sesionDe(o) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(o?.sesion || ''))) return o.sesion;
  const t = Date.parse(o?.ts);
  return Number.isFinite(t) ? partesEn(new Date(t)).fecha : null;
}

function cerradasDeHoy(operaciones, fecha) {
  return operaciones.filter((o) => o.que === 'cerrada' && sesionDe(o) === fecha);
}

function pnl(op) {
  if (Number.isFinite(op.salida) && Number.isFinite(op.entrada) && Number.isFinite(op.cantidad)) return (op.salida - op.entrada) * op.cantidad;
  return 0;
}

// ctx: {orden, plan, limites, cartera, operaciones, precio:{precio, minutos_de_antiguedad}, ahora, est, horario}
export function revisarOrden(ctx) {
  const { orden, plan, limites, cartera, operaciones, precio, ahora, est, horario } = ctx;
  const d = limites.derivados;
  const r = limites.riesgo || {};
  const out = [];
  const add = (id, pasa, motivo, valor = null, limite = null) => out.push({ id, familia: FAMILIA_DE[id] || 'forma', pasa, motivo, valor, limite });
  const posicion = (cartera.posiciones || []).find((p) => p.simbolo === orden.simbolo);
  const cierre = orden.lado === 'venta' && posicion;
  const ref = Number.isFinite(orden.precio_limite) ? orden.precio_limite : precio?.precio;

  // Forma
  const formaErr = [];
  if (!['limite', 'mercado'].includes(orden.tipo)) formaErr.push('tipo debe ser limite o mercado');
  if (!Number.isInteger(orden.cantidad) || orden.cantidad <= 0) formaErr.push('cantidad entera mayor que cero');
  if (orden.vigencia !== 'dia') formaErr.push('vigencia de día');
  if (orden.tipo === 'limite' && !Number.isFinite(orden.precio_limite)) formaErr.push('falta precio_limite');
  if (!cierre && (!Number.isFinite(orden.stop) || !Number.isFinite(orden.objetivo))) formaErr.push('bracket incompleto (stop y objetivo)');
  if (!['papel', 'real'].includes(orden.modo)) formaErr.push('modo papel o real');
  add('forma', !formaErr.length, formaErr.length ? formaErr.join('; ') : 'bracket completo, acciones enteras, vigencia de día');
  const esAccion = RE_SIMBOLO.test(orden.simbolo || '') && !/\//.test(orden.simbolo || '') && (!orden.clase || ['accion', 'etf'].includes(orden.clase));
  add('activo', esAccion, esAccion ? 'acción o ETF de EE.UU.' : 'solo acciones o ETF de EE.UU. (sin opciones, cripto ni futuros)', orden.simbolo);

  if (cierre || orden.lado === 'venta') {
    const ok = Boolean(posicion) && orden.cantidad <= posicion.cantidad;
    add('solo-largos', ok, ok ? `cierra ${orden.cantidad} de ${posicion.cantidad} acciones en cartera` : 'una venta solo puede cerrar acciones que ya tienes (sin cortos)',
      orden.cantidad, posicion ? posicion.cantidad : 0);
    return out;
  }

  // Permisos
  const largo = orden.lado === 'compra';
  add('solo-largos', largo, largo ? 'compra (largo)' : 'aquí solo hay largos', orden.lado);
  const costo = orden.cantidad * ref;
  const efectivo = Number(cartera.efectivo ?? limites.cuenta?.capital);
  const disponible = efectivo - d.colchon_usd;
  add('sin-margen', costo <= disponible + 1e-9, costo <= disponible + 1e-9 ? `cuesta ${usd(costo)} y tienes ${usd(disponible)} libres (después del colchón)` : `cuesta ${usd(costo)} y solo tienes ${usd(disponible)} libres: sería margen`,
    redondear(costo), redondear(disponible));
  const bloqueado = (limites.bloqueados || []).map((s) => String(s).toUpperCase()).includes(orden.simbolo);
  add('lista-negra', !bloqueado, bloqueado ? `${orden.simbolo} está en tu lista de bloqueados` : 'no está bloqueado');

  // Tamaño
  const stopOk = Number.isFinite(orden.stop) && orden.stop < ref;
  add('stop', limites.require_stop === false ? true : stopOk, stopOk ? `stop en ${orden.stop}, debajo de ${ref}` : 'falta el stop o no está debajo del precio', orden.stop, ref);
  const riesgoUsd = stopOk ? orden.cantidad * (ref - orden.stop) : Infinity;
  add('riesgo-por-operacion', riesgoUsd <= d.riesgo_usd + 1e-9, `arriesgas ${usd(riesgoUsd)} con el peor llenado (tu máximo: ${usd(d.riesgo_usd)})`, redondear(riesgoUsd), redondear(d.riesgo_usd));
  const yaTengo = posicion ? posicion.cantidad * posicion.entrada : 0;
  add('posicion-max', costo + yaTengo <= d.posicion_max_usd + 1e-9, `posición de ${usd(costo + yaTengo)} (tu tope: ${usd(d.posicion_max_usd)})`, redondear(costo + yaTengo), redondear(d.posicion_max_usd));
  const rel = stopOk && Number.isFinite(orden.objetivo) ? (orden.objetivo - ref) / (ref - orden.stop) : NaN;
  const rMin = Number(r.r_minimo ?? 1.3);
  add('relacion', rel + 1e-9 >= rMin, `objetivo a ${Number.isFinite(rel) ? redondear(rel, 2) : '[FALTA]'}R con el peor llenado (tu mínimo: ${rMin}R)`, Number.isFinite(rel) ? redondear(rel, 2) : null, rMin);

  // Día
  const cerradas = cerradasDeHoy(operaciones, ahora.fecha);
  const perdidas = cerradas.map(pnl).filter((x) => x < 0).reduce((a, b) => a + b, 0);
  const abierto = (cartera.posiciones || []).reduce((a, p) => a + Math.max(0, p.cantidad * (p.entrada - p.stop)), 0);
  const usoDia = -perdidas + abierto + (Number.isFinite(riesgoUsd) ? riesgoUsd : 0);
  add('perdida-del-dia', usoDia <= d.perdida_dia_usd + 1e-9, `pérdidas de hoy ${usd(-perdidas)} + riesgo abierto ${usd(abierto)} + esta ${usd(riesgoUsd)} = ${usd(usoDia)} (tu máximo del día: ${usd(d.perdida_dia_usd)})`,
    redondear(usoDia), redondear(d.perdida_dia_usd));
  const hechasHoy = operaciones.filter((o) => o.que === 'enviada' && sesionDe(o) === ahora.fecha).length;
  const maxOps = Number(r.operaciones_por_dia ?? 2);
  add('operaciones-del-dia', hechasHoy < maxOps, `${hechasHoy} de ${maxOps} operaciones hoy`, hechasHoy, maxOps);
  let motivoVentana = null;
  if (est.calendario === 'caducado') motivoVentana = 'el calendario de mercado venció: actualiza el plugin antes de entradas nuevas';
  else if (!est.habil) motivoVentana = `hoy no hay mercado (${est.motivo})`;
  else if (ahora.minutos < aMin(horario.desde) || ahora.minutos > aMin(horario.hasta)) motivoVentana = `fuera de tu ventana (${horario.desde} a ${horario.hasta} NY)`;
  else if (ahora.minutos >= aMin(est.cierra) - horario.antes_del_cierre) motivoVentana = 'demasiado cerca del cierre';
  add('ventana', !motivoVentana, motivoVentana || `dentro de tu ventana (${horario.desde} a ${horario.hasta} NY)`, ahora.hora, `${horario.desde}-${horario.hasta}`);
  const pausa = limites.riesgo?.pausa_tras_racha || {};
  const nRacha = Number(pausa.perdidas_seguidas ?? RACHA_PERDIDAS), minRacha = Number(pausa.minutos ?? RACHA_MINUTOS);
  const ultimas = cerradas.slice(-nRacha);
  let racha = { pasa: true, motivo: 'sin racha de pérdidas hoy' };
  if (ultimas.length === nRacha && ultimas.every((o) => pnl(o) < 0 || o.r < 0)) {
    const desde = (ahora.instante.getTime() - new Date(ultimas.at(-1).ts).getTime()) / 60000;
    if (desde < minRacha) racha = { pasa: false, motivo: `${nRacha} pérdidas seguidas: pausa hasta ${aHora(ahora.minutos + Math.ceil(minRacha - desde))} NY` };
    else racha = { pasa: true, motivo: `${nRacha} pérdidas seguidas, pero ya pasaron ${Math.floor(desde)} minutos` };
  }
  add('racha', racha.pasa, racha.motivo);
  const huella = ctx.huella;
  const repetida = operaciones.some((o) => o.que === 'enviada' && o.huella === huella);
  add('duplicada', !repetida, repetida ? 'esta misma orden ya se envió hoy' : 'no se ha enviado antes');
  let fresca;
  if (!precio || !Number.isFinite(precio.precio)) fresca = { pasa: false, motivo: 'no tengo precio actual: pásalo con --precio o actualiza precios.json' };
  else if (!Number.isFinite(precio.antiguedad_min)) fresca = { pasa: false, motivo: `el precio guardado no es de hoy a una hora conocida (${precio.fecha_ny || 'sin fecha'} ${precio.hora_ny || ''}): actualízalo con alertas o pásalo con --precio` };
  else if (precio.antiguedad_min > FRESCURA_PRECIO_MIN) fresca = { pasa: false, motivo: `el precio tiene ${precio.antiguedad_min} minutos (máximo ${FRESCURA_PRECIO_MIN})` };
  else if (!(precio.precio > 0)) fresca = { pasa: false, motivo: `el precio ${precio.precio} no es un precio válido (tiene que ser mayor que cero)` };
  else if (Number.isFinite(orden.stop) && precio.precio <= orden.stop) fresca = { pasa: false, motivo: `el precio ${precio.precio} ya tocó tu stop (${orden.stop}): el plan ya no vale` };
  else {
    const entradaPlan = plan?.entrada ?? orden.porque?.plan?.entrada ?? ref;
    const riesgoAccion = plan?.riesgo_por_accion ?? (ref - orden.stop);
    const tope = entradaPlan + PERSEGUIR_R * riesgoAccion;
    fresca = precio.precio <= tope + 1e-9
      ? { pasa: true, motivo: `precio ${precio.precio} de hace ${precio.antiguedad_min} min, dentro de 0.3R de la entrada (${redondear(tope)})` }
      : { pasa: false, motivo: `precio ${precio.precio} ya está más de 0.3R arriba de la entrada del plan (tope ${redondear(tope)}): sería perseguir` };
  }
  add('frescura', fresca.pasa, fresca.motivo, precio?.precio ?? null);
  return out;
}

// Antigüedad en minutos de un precio de precios.json. Sin fecha, de otra fecha o «del futuro» (hora posterior a la de
// ahora) no se puede saber qué tan viejo es: cuenta como viejo (Infinity). Un último trade de ayer a las 15:59 no es
// un precio de hace cero minutos.
export function antiguedadMin(p, ahora) {
  if (!p?.hora_ny || !/^\d{2}:\d{2}$/.test(p.hora_ny) || p.fecha_ny !== ahora.fecha) return Infinity;
  const dif = ahora.minutos - aMin(p.hora_ny);
  return dif < 0 ? Infinity : dif;
}

function precioActual(ops, proyecto, simbolo, ahora, sesion) {
  // Un precio dictado no es un precio de mercado: se anota como «a mano» para que riesgo y el ticket digan de dónde salió.
  if (Number.isFinite(ops.precio)) return { precio: ops.precio, hora_ny: ahora.hora, fecha_ny: ahora.fecha, antiguedad_min: 0, de: 'a-mano' };
  const precios = leerJson(path.join(sesion, 'precios.json'));
  const p = precios?.precios?.[simbolo];
  if (p && Number.isFinite(p.precio) && p.hora_ny) {
    return { precio: p.precio, hora_ny: p.hora_ny, fecha_ny: p.fecha_ny ?? null, antiguedad_min: antiguedadMin(p, ahora), de: 'precios.json' };
  }
  return null;
}

// De dónde salió el precio, en palabras: «41.44 de Alpaca (último trade) a las 10:41 NY (09:41 en tu zona)».
export const FUENTES_PRECIO = { 'a-mano': 'dictado a mano (--precio)', 'precios.json': 'precios.json (lo dejó alertas)', alpaca: 'Alpaca (último trade)', ejemplo: 'datos de ejemplo' };
export function textoPrecio(p, zona) {
  const fuente = FUENTES_PRECIO[p.de] || p.de || 'fuente desconocida';
  const hora = p.hora_ny ? (p.fecha_ny && zona ? dosHoras(p.fecha_ny, p.hora_ny, zona) : `${p.hora_ny} NY`) : 'hora desconocida';
  return `${p.precio} de ${fuente} a las ${hora}`;
}

function cargarContexto(ops, proyecto, ahora) {
  const limites = cargarLimites(proyecto);
  if (!limites) throw new ErrorUso('no encuentro memoria/limites.json: sin tus límites no reviso nada. Arma tu agente con la skill empezar');
  const cartera = leerJson(path.join(carpetaEstado(proyecto), 'cartera.json')) || { modo: limites.paper === false ? 'real' : 'papel', efectivo: limites.cuenta?.capital, posiciones: [] };
  const operaciones = leerJsonl(path.join(carpetaEstado(proyecto), 'operaciones.jsonl'));
  return { limites, cartera, operaciones };
}

function textoTabla(revisiones) {
  const filas = revisiones.map((x) => `| ${x.familia} | ${x.id} | ${x.pasa ? 'pasa' : 'NO PASA'} | ${x.motivo} |`);
  return ['| Familia | Revisión | Resultado | Detalle |', '|---|---|---|---|', ...filas].join('\n');
}

const DIRECTO = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (DIRECTO) await principal(async () => {
  const { ops, pos } = leerArgs(process.argv.slice(2), { str: ['simbolo', 'orden'], num: ['precio'] });
  if (ops.help || !pos.length) { process.stdout.write(AYUDA + '\n'); return ops.help ? 0 : 2; }
  const sub = pos[0];
  if (ops.precio !== undefined && !(Number.isFinite(ops.precio) && ops.precio > 0)) throw new ErrorUso('--precio tiene que ser un número mayor que cero');
  if (!['revisar', 'limites'].includes(sub)) throw new ErrorUso(`no conozco «${sub}» (revisar o limites)`);
  const proyecto = proyectoDe(ops);
  cargarEnv(proyecto);
  const ahora = ahoraNY(ops);
  if (ops.sesion && ops.sesion !== ahora.fecha) throw new ErrorUso('riesgo solo revisa órdenes de hoy (usa --ahora para pruebas)');
  const est = estadoMercado(ahora, cargarCalendario(AQUI));
  const { limites, cartera, operaciones } = cargarContexto(ops, proyecto, ahora);
  const horario = horarioDe(limites);
  const techos = techosRotos(limites);
  if (techos.length) {
    const s = { v: 1, veredicto: 'NO PASA', techos };
    imprimir(ops, s, `Tus límites pasan los techos de cordura:\n- ${techos.join('\n- ')}\nNo reviso órdenes así. Solo tú puedes cambiarlos a mano en memoria/limites.json.`);
    return 1;
  }

  if (sub === 'limites') {
    const cerradas = cerradasDeHoy(operaciones, ahora.fecha);
    const perdidas = -cerradas.map(pnl).filter((x) => x < 0).reduce((a, b) => a + b, 0);
    const abierto = (cartera.posiciones || []).reduce((a, p) => a + Math.max(0, p.cantidad * (p.entrada - p.stop)), 0);
    const hechas = operaciones.filter((o) => o.que === 'enviada' && sesionDe(o) === ahora.fecha).length;
    const d = limites.derivados;
    const mercado = { abierto: est.abierto, habil: est.habil, motivo: est.motivo, cierra: est.cierra, corto: est.corto, calendario: est.calendario, avisos: avisosCalendario(est) };
    const s = { v: 1, modo: limites.paper === false ? 'real' : 'papel', limites_hash: hashLimites(limites), derivados: d, mercado,
      hoy: { perdidas_usd: redondear(perdidas), riesgo_abierto_usd: redondear(abierto), operaciones: hechas, queda_del_dia_usd: redondear(d.perdida_dia_usd - perdidas - abierto) } };
    const txt = [
      `Modo: ${s.modo === 'papel' ? 'PAPEL (práctica)' : 'DINERO REAL'} · capital ${usd(limites.cuenta?.capital)}`,
      `Por operación: ${usd(d.riesgo_usd)} · por día: ${usd(d.perdida_dia_usd)} · posición máxima: ${usd(d.posicion_max_usd)} · colchón: ${usd(d.colchon_usd)}`,
      `Hoy: ${hechas} de ${limites.riesgo?.operaciones_por_dia} operaciones · pérdidas ${usd(perdidas)} · riesgo abierto ${usd(abierto)} · te quedan ${usd(s.hoy.queda_del_dia_usd)} del día`,
      `Ventana: ${horario.desde} a ${horario.hasta} NY · ahora ${dosHoras(ahora.fecha, ahora.hora, horario.zona)}`,
      `Mercado: ${est.habil ? (est.abierto ? 'ABIERTO' : 'CERRADO') : 'SIN SESIÓN HOY'}${est.motivo === 'abierto' ? '' : ` (${est.motivo.replace(/^abierto \((.*)\)$/, '$1')})`}${est.habil ? ` · cierra a las ${dosHoras(ahora.fecha, est.cierra, horario.zona)}` : ''}`,
      ...mercado.avisos.map((x) => `Aviso: ${x}`),
      NO_ASESORIA,
    ].join('\n');
    imprimir(ops, s, txt);
    return 0;
  }

  const simbolo = simboloDe(ops);
  const sesion = carpetaSesion(proyecto, ahora.fecha);
  const rutaOrden = ops.orden ? path.resolve(ops.orden) : path.join(sesion, `orden-${simbolo}.json`);
  const orden = leerJson(rutaOrden);
  if (!orden) throw new ErrorUso(`no encuentro la orden (${rutaOrden}): primero calcula el tamaño con la skill tamano`);
  if (String(orden.simbolo).toUpperCase() !== simbolo) throw new ErrorUso(`la orden es de ${orden.simbolo}, no de ${simbolo}`);
  const plan = leerJson(path.join(sesion, `plan-${simbolo}.json`));
  let precio = precioActual(ops, proyecto, simbolo, ahora, sesion);
  if (!precio && ops.offline) {
    const inst = await instantaneas({ simbolos: [simbolo], ops, aqui: AQUI });
    if (inst[simbolo]) precio = { precio: inst[simbolo].precio, hora_ny: ahora.hora, antiguedad_min: 0, de: 'ejemplo' };
  } else if (!precio && process.env.ALPACA_API_KEY && process.env.ALPACA_SECRET_KEY) {
    // Con la llave de papel de la persona, el precio se pide en el momento (último trade de Alpaca) en vez de esperar
    // a que alertas lo deje en precios.json. Si Alpaca falla, seguimos sin precio y «frescura» lo dice.
    try {
      const inst = await instantaneas({ simbolos: [simbolo], ops, aqui: AQUI });
      const x = inst[simbolo];
      if (x && Number.isFinite(x.precio)) precio = { precio: x.precio, hora_ny: x.hora_ny, fecha_ny: x.fecha_ny, antiguedad_min: antiguedadMin(x, ahora), de: 'alpaca' };
    } catch (e) {
      process.stderr.write(`Aviso: no pude pedir el precio a Alpaca (${e.message}).\n`);
    }
  }
  const limitesHash = hashLimites(limites);
  const huella = huellaOrden(orden, ahora.fecha, limitesHash);
  const revisiones = revisarOrden({ orden, plan, limites, cartera, operaciones, precio, ahora, est, horario, huella });
  const pasa = revisiones.every((x) => x.pasa);
  const avisos = [...avisosCalendario(est)];
  if (limites.pdt?.cuenta_de_margen_eeuu) avisos.push('pdt: la regla de pattern day trader de EE.UU. (FINRA) aplica a cuentas de margen y limita las operaciones de día si tu saldo queda bajo el mínimo que fija. Revisa la versión vigente en finra.org y con tu broker.');
  const venceMin = ahora.minutos + VIGENCIA_RIESGO_MIN;
  // Con reloj de prueba (--ahora) o precio de ejemplo (--offline) la revisión sirve para practicar, no para un
  // ticket: ticket.mjs rechaza una revisión simulada.
  const simulado = Boolean(ops.ahora || ops.offline);
  if (precio?.de === 'a-mano') avisos.push('el precio lo dictaste tú (--precio): confírmalo en tu plataforma antes de sellar; el ticket dirá que salió a mano.');
  if (simulado) avisos.push('revisión de práctica (reloj de prueba o datos de ejemplo): no sirve para mandar un ticket.');
  const salida = {
    v: 1, hecho_el: marcaDeTiempo(), simbolo, fecha: ahora.fecha, huella, veredicto: pasa ? 'PASA' : 'NO PASA', simulado, revisiones, avisos,
    vence_el: new Date(ahora.instante.getTime() + VIGENCIA_RIESGO_MIN * 60000).toISOString(), vence_ny: aHora(venceMin),
    limites_hash: limitesHash, precio_fresco: precio ? { precio: precio.precio, hora_ny: precio.hora_ny, fecha_ny: precio.fecha_ny ?? null, de: precio.de, texto: textoPrecio(precio, horario.zona) } : null,
    orden: { simbolo: orden.simbolo, lado: orden.lado, cantidad: orden.cantidad, tipo: orden.tipo, precio_limite: orden.precio_limite ?? null, stop: orden.stop ?? null, objetivo: orden.objetivo ?? null, modo: orden.modo },
  };
  if (!ops['no-escribir']) escribirJson(path.join(sesion, `riesgo-${simbolo}.json`), salida);
  const noPasan = revisiones.filter((x) => !x.pasa);
  const txt = [
    precio?.de === 'ejemplo' ? AVISO_EJEMPLO : null,
    `${simbolo} · ${orden.lado} ${orden.cantidad} · ${orden.tipo}${orden.precio_limite ? ` ${orden.precio_limite}` : ''} · stop ${orden.stop ?? '—'} · objetivo ${orden.objetivo ?? '—'} · modo ${orden.modo}`,
    `Veredicto: ${salida.veredicto}${pasa ? ` · huella ${huella} · vale hasta las ${salida.vence_ny} NY (${VIGENCIA_RIESGO_MIN} minutos) o hasta que cambie la orden o tus límites` : ` · ${noPasan.length} de ${revisiones.length} revisiones no pasan`}`,
    precio ? `Precio usado: ${textoPrecio(precio, horario.zona)}.` : 'Precio usado: [FALTA: precio actual].',
    ...avisos.map((a) => `Aviso: ${a}`), '', textoTabla(revisiones), '',
    pasa ? 'Puerta 1 de 3 lista. Las otras dos son tu frase de sello y la aprobación de la guardia.' : 'No hay ticket con NO PASA. Cambia lo que falla (menos acciones, otro stop, esperar la pausa) y vuelve a revisar.',
    NO_ASESORIA,
  ].filter((x) => x !== null).join('\n');
  imprimir(ops, salida, txt);
  return pasa ? 0 : 1;
});
