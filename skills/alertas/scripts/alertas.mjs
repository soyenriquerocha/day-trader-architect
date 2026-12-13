#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// alertas.mjs: reglas de aviso sobre precio y hora. Guarda, lista, quita, revisa una vez o vigila en un bucle de
// solo lectura. Nunca manda, cambia ni cancela una orden: avisa y la persona decide. Node >= 20, solo librería
// estándar. No imprime llaves ni cabeceras.

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ErrorUso, ErrorDatos, leerArgs, principal, imprimir, proyectoDe, cargarEnv, leerJson, escribirJson,
  carpetaSesion, carpetaEstado, ahoraNY, aMin, aHora, enZona, cargarCalendario, estadoMercado, avisosCalendario,
  instantaneas, redondear, simboloDe, marcaDeTiempo, cargarLimites, AVISO_EJEMPLO, NO_ASESORIA,
} from './apoyo.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

export const TIPOS = ['cruza-arriba', 'cruza-abajo', 'se-mueve', 'hora', 'campana'];
// Rearmado al alejarse 0.3 % del nivel: más que el diferencial típico de una acción líquida (un rebote de un centavo
// no la rearma) y lo bastante chico para que vuelva a servir en la misma mañana.
export const REARME_PCT = 0.3;
// vigilar consulta cada 30 s: con pocas reglas son 2 peticiones por minuto, lejos del límite del plan gratuito.
export const CADA_SEG = 30;
// Menos de 15 s no agrega información útil para alguien que decide a mano y sí gasta peticiones.
export const CADA_MIN_SEG = 15;
// Máximo de minutos para «antes del cierre»: una sesión completa dura 390 minutos (09:30 a 16:00, hecho de NYSE).
const MAX_ANTES_DEL_CIERRE = 390;

const AYUDA = `alertas.mjs: avisos de precio y hora. Solo avisa; nunca manda una orden.

Uso:
  node alertas.mjs agregar --simbolo SIM --tipo cruza-arriba|cruza-abajo --nivel N [--rearmar] [--etiqueta texto]
  node alertas.mjs agregar --simbolo SIM --tipo se-mueve (--pct N | --atr N --atr-valor N) [--referencia N] [--rearmar]
  node alertas.mjs agregar --tipo hora (--a HH:MM | --antes-del-cierre N)
  node alertas.mjs agregar --tipo campana --campana apertura|cierre
  node alertas.mjs desde-plan --simbolo SIM      4 reglas del plan: stop, objetivo, a medio camino (+1R) y hora de salida
  node alertas.mjs listar
  node alertas.mjs quitar --id ID
  node alertas.mjs revisar [--precios SIM=N,SIM=N]
  node alertas.mjs vigilar [--cada ${CADA_SEG}] [--precios …] [--secuencia archivo.json]

Las reglas viven en trabajo/estado/alertas.json. revisar y vigilar dejan precios.json en la carpeta de la sesión.
vigilar imprime una línea JSON por aviso y termina cuando suenan todas o cierra el mercado. Solo lee.

Opciones comunes:
  --sesion AAAA-MM-DD  --ahora "AAAA-MM-DD HH:MM" (hora NY)  --proyecto <carpeta>  --offline [carpeta]
  --json  --help

Precios: los que pegas con --precios, o Alpaca Market Data con la llave de papel de tu .env, o --offline (ejemplo).
Salida: 0 = ok · 1 = sin resultado (por ejemplo, no hay plan) · 2 = error de uso.
${NO_ASESORIA}`;

// ---------------------------------------------------------------------------------------------------------------
// Reglas: estado y evaluación (puras, las usan las pruebas)
// ---------------------------------------------------------------------------------------------------------------

export function estadoVacio() { return { v: 1, siguiente: 1, reglas: [] }; }

export function nuevaRegla(estado, datos, ahoraIso) {
  const regla = { id: `a${estado.siguiente}`, armada: true, sono_el: null, precio: null, rearmar: false, origen: 'manual', creada_el: ahoraIso, ...datos };
  estado.siguiente += 1;
  estado.reglas.push(regla);
  return regla;
}

// Hora objetivo (HH:MM NY) de una regla de hora o campana para el día de «mercado». null si no aplica hoy.
export function horaObjetivo(regla, mercado) {
  if (!mercado.habil) return null;
  if (regla.tipo === 'campana') return regla.campana === 'apertura' ? mercado.abre : mercado.cierra;
  if (regla.a) return regla.a;
  if (Number.isFinite(regla.antes_del_cierre)) return aHora(aMin(mercado.cierra) - regla.antes_del_cierre);
  return null;
}

// Evalúa una regla. dato = {precio, cierre_previo} del símbolo (o undefined). Devuelve
// {suena, rearma, sin_precio, referencia} sin modificar la regla.
export function evaluar(regla, dato, ahora, mercado) {
  const out = { suena: false, rearma: false, sin_precio: false };
  if (regla.sesion && regla.sesion !== ahora.fecha) return out;
  if (regla.tipo === 'hora' || regla.tipo === 'campana') {
    if (!regla.armada) return out;
    const h = horaObjetivo(regla, mercado);
    if (!h) return out;
    const yaCerro = ahora.minutos >= aMin(mercado.cierra);
    if (regla.tipo === 'campana' && regla.campana === 'cierre') out.suena = yaCerro;
    else out.suena = ahora.minutos >= aMin(h) && !yaCerro;
    return out;
  }
  const precio = Number(dato?.precio);
  if (!Number.isFinite(precio)) { out.sin_precio = true; return out; }
  const margen = REARME_PCT / 100;
  if (regla.tipo === 'cruza-arriba') {
    if (regla.armada) out.suena = precio >= regla.nivel;
    else out.rearma = regla.rearmar && precio <= regla.nivel * (1 - margen);
    return out;
  }
  if (regla.tipo === 'cruza-abajo') {
    if (regla.armada) out.suena = precio <= regla.nivel;
    else out.rearma = regla.rearmar && precio >= regla.nivel * (1 + margen);
    return out;
  }
  if (regla.tipo === 'se-mueve') {
    const ref = Number.isFinite(regla.referencia) ? regla.referencia : Number(dato?.cierre_previo);
    if (!Number.isFinite(ref) || ref <= 0) { out.referencia = precio; return out; }
    out.referencia = ref;
    const umbral = Number.isFinite(regla.pct) ? ref * regla.pct / 100 : regla.atr * regla.atr_valor;
    const distancia = Math.abs(precio - ref);
    // 1e-9: que 20.40 − 20.00 = 0.3999… cuente como 2 % exacto.
    if (regla.armada) out.suena = distancia >= umbral - 1e-9;
    else out.rearma = regla.rearmar && distancia <= umbral - ref * margen;
  }
  return out;
}

// Aplica una pasada sobre todas las reglas: marca las que suenan, rearma, fija referencias. Devuelve los avisos.
export function pasada(estado, datos, ahora, mercado, zona) {
  const avisos = [];
  const sinPrecio = new Set();
  for (const regla of estado.reglas) {
    const e = evaluar(regla, datos[regla.simbolo], ahora, mercado);
    if (e.sin_precio) sinPrecio.add(regla.simbolo);
    if (regla.tipo === 'se-mueve' && !Number.isFinite(regla.referencia) && Number.isFinite(e.referencia)) regla.referencia = e.referencia;
    if (e.rearma) { regla.armada = true; regla.sono_el = null; }
    if (e.suena) {
      regla.armada = false;
      regla.sono_el = `${ahora.fecha} ${ahora.hora}`;
      regla.precio = Number.isFinite(Number(datos[regla.simbolo]?.precio)) ? Number(datos[regla.simbolo].precio) : null;
      avisos.push({
        id: regla.id, simbolo: regla.simbolo || null, tipo: regla.tipo, etiqueta: regla.etiqueta || null,
        nivel: regla.nivel ?? null, precio: regla.precio, hora_ny: ahora.hora,
        hora_local: zona ? enZona(ahora.fecha, ahora.hora, zona) : ahora.hora,
      });
    }
  }
  return { avisos, sin_precio: [...sinPrecio] };
}

export function activas(estado, fecha) {
  return estado.reglas.filter((r) => r.armada && (!r.sesion || r.sesion === fecha));
}

export function describir(r) {
  const base = r.simbolo ? `${r.simbolo} ` : '';
  const que = {
    'cruza-arriba': () => `cruza arriba de ${r.nivel}`,
    'cruza-abajo': () => `cruza abajo de ${r.nivel}`,
    'se-mueve': () => (Number.isFinite(r.pct) ? `se mueve ${r.pct} %` : `se mueve ${r.atr} ATR (${r.atr_valor})`) + (Number.isFinite(r.referencia) ? ` desde ${r.referencia}` : ''),
    hora: () => (r.a ? `a las ${r.a} NY` : `${r.antes_del_cierre} min antes del cierre`),
    campana: () => `campana de ${r.campana}`,
  }[r.tipo]();
  return `${r.id} · ${base}${que}${r.etiqueta ? ` (${r.etiqueta})` : ''}${r.rearmar ? ' · se rearma' : ''} · ${r.armada ? 'armada' : `sonó ${r.sono_el}`}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Programa
// ---------------------------------------------------------------------------------------------------------------

function ctx(ops) {
  const proyecto = proyectoDe(ops);
  cargarEnv(proyecto);
  const rutaEstado = path.join(carpetaEstado(proyecto), 'alertas.json');
  const estado = leerJson(rutaEstado) || estadoVacio();
  const limites = cargarLimites(proyecto);
  return { proyecto, rutaEstado, estado, zona: limites?.horario?.zona_persona || null };
}

function guardar(c, ops) { if (!ops['no-escribir']) escribirJson(c.rutaEstado, c.estado); }

const num = (v, nombre, { min = 0, minIncl = false } = {}) => {
  const n = Number(v);
  if (!Number.isFinite(n) || (minIncl ? n < min : n <= min)) throw new ErrorUso(`--${nombre} debe ser un número mayor que ${min}`);
  return n;
};

function agregar(ops) {
  const c = ctx(ops);
  const tipo = ops.tipo;
  if (!TIPOS.includes(tipo)) throw new ErrorUso(`--tipo puede ser ${TIPOS.join(', ')}`);
  const datos = { tipo, rearmar: Boolean(ops.rearmar) };
  if (tipo === 'cruza-arriba' || tipo === 'cruza-abajo') {
    datos.simbolo = simboloDe(ops);
    datos.nivel = num(ops.nivel, 'nivel');
  } else if (tipo === 'se-mueve') {
    datos.simbolo = simboloDe(ops);
    if (ops.pct !== undefined) datos.pct = num(ops.pct, 'pct');
    else if (ops.atr !== undefined) {
      datos.atr = num(ops.atr, 'atr');
      if (ops['atr-valor'] === undefined) throw new ErrorUso('con --atr pasa también --atr-valor (el ATR del símbolo en dólares)');
      datos.atr_valor = num(ops['atr-valor'], 'atr-valor');
    } else throw new ErrorUso('se-mueve necesita --pct o --atr con --atr-valor');
    if (ops.referencia !== undefined) datos.referencia = num(ops.referencia, 'referencia');
  } else if (tipo === 'hora') {
    if (ops.a) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(ops.a)) throw new ErrorUso('--a va así: HH:MM (hora de Nueva York)');
      datos.a = ops.a;
    } else if (ops['antes-del-cierre'] !== undefined) {
      const n = Number(ops['antes-del-cierre']);
      if (!Number.isInteger(n) || n < 1 || n > MAX_ANTES_DEL_CIERRE) throw new ErrorUso(`--antes-del-cierre va de 1 a ${MAX_ANTES_DEL_CIERRE} minutos`);
      datos.antes_del_cierre = n;
    } else throw new ErrorUso('hora necesita --a HH:MM o --antes-del-cierre N');
    datos.rearmar = false;
  } else if (tipo === 'campana') {
    if (!['apertura', 'cierre'].includes(ops.campana)) throw new ErrorUso('--campana puede ser apertura o cierre');
    datos.campana = ops.campana;
    datos.rearmar = false;
  }
  if (ops.etiqueta) datos.etiqueta = String(ops.etiqueta).slice(0, 40);
  const regla = nuevaRegla(c.estado, datos, marcaDeTiempo());
  guardar(c, ops);
  imprimir(ops, { ok: true, regla, aviso: NO_ASESORIA }, `Alerta guardada: ${describir(regla)}. Solo avisa; no manda órdenes.`);
  return 0;
}

function desdePlan(ops) {
  const c = ctx(ops);
  const sim = simboloDe(ops);
  const ahora = ahoraNY(ops);
  const sesion = ops.sesion || ahora.fecha;
  const dirEj = ops.offline ? (typeof ops.offline === 'string' ? path.resolve(ops.offline) : path.join(AQUI, 'fixtures')) : null;
  let plan = leerJson(path.join(carpetaSesion(c.proyecto, sesion), `plan-${sim}.json`));
  let deEjemplo = false;
  if (!plan && dirEj) { plan = leerJson(path.join(dirEj, `plan-${sim}.json`)); deEjemplo = Boolean(plan); }
  if (!plan) {
    imprimir(ops, { ok: false, motivo: 'sin-plan', aviso: NO_ASESORIA }, `[FALTA: plan de ${sim}] No hay plan-${sim}.json de la sesión ${sesion}. Ármalo con la skill salida.`);
    return 1;
  }
  const entrada = Number(plan.entrada), stop = Number(plan.stop), objetivo = Number(plan.objetivo);
  if (![entrada, stop].every((x) => Number.isFinite(x) && x > 0) || stop >= entrada) throw new ErrorDatos(`el plan de ${sim} no trae entrada y stop válidos`);
  const r1 = redondear(entrada + (entrada - stop), 2);
  const propuestas = [
    { etiqueta: 'stop', tipo: 'cruza-abajo', nivel: stop },
    ...(Number.isFinite(objetivo) && objetivo > entrada ? [{ etiqueta: 'objetivo', tipo: 'cruza-arriba', nivel: objetivo }] : []),
    { etiqueta: 'a medio camino (+1R)', tipo: 'cruza-arriba', nivel: r1 },
    ...(plan.plano_a && /^\d{2}:\d{2}$/.test(plan.plano_a) ? [{ etiqueta: 'hora de salida', tipo: 'hora', a: plan.plano_a }] : []),
  ];
  const creadas = [], repetidas = [];
  for (const p of propuestas) {
    const ya = c.estado.reglas.find((r) => r.origen === 'plan' && r.sesion === sesion && r.etiqueta === p.etiqueta && (r.simbolo === sim || (p.tipo === 'hora' && r.simbolo === sim)));
    if (ya) { repetidas.push(ya); continue; }
    creadas.push(nuevaRegla(c.estado, { ...p, simbolo: sim, origen: 'plan', sesion, rearmar: false }, marcaDeTiempo()));
  }
  guardar(c, ops);
  const texto = [
    ...(deEjemplo ? [`${AVISO_EJEMPLO} Plan de ejemplo.`] : []),
    creadas.length ? `Creé ${creadas.length} alertas del plan de ${sim}:` : `Las alertas del plan de ${sim} ya existían.`,
    ...creadas.map((r) => `- ${describir(r)}`),
    ...(Number.isFinite(objetivo) ? [] : ['[FALTA: objetivo] El plan no trae objetivo: no creé esa alerta.']),
    'Solo avisan; si suena el stop de una posición del cuaderno, regístralo con ticket resultado.',
    NO_ASESORIA,
  ].join('\n');
  imprimir(ops, { ok: true, creadas, repetidas, aviso: NO_ASESORIA }, texto);
  return 0;
}

function listar(ops) {
  const c = ctx(ops);
  const texto = c.estado.reglas.length ? c.estado.reglas.map(describir).join('\n') : 'No hay alertas guardadas.';
  imprimir(ops, { ok: true, reglas: c.estado.reglas }, texto);
  return 0;
}

function quitar(ops) {
  const c = ctx(ops);
  if (!ops.id) throw new ErrorUso('falta --id (lo ves con listar)');
  const antes = c.estado.reglas.length;
  c.estado.reglas = c.estado.reglas.filter((r) => r.id !== ops.id);
  if (c.estado.reglas.length === antes) {
    imprimir(ops, { ok: false, motivo: 'no-existe' }, `No hay alerta con id ${ops.id}.`);
    return 1;
  }
  guardar(c, ops);
  imprimir(ops, { ok: true, quitada: ops.id }, `Alerta ${ops.id} quitada.`);
  return 0;
}

export function leerPrecios(texto) {
  const out = {};
  for (const par of String(texto).split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = par.match(/^([A-Za-z][A-Za-z.]{0,5})\s*=\s*(\d+(?:\.\d+)?)$/);
    if (!m) throw new ErrorUso(`--precios va así: ZZAA=41.20,ZZAB=18.05 (no entiendo «${par}»)`);
    out[m[1].toUpperCase()] = { precio: Number(m[2]) };
  }
  return out;
}

async function obtenerPrecios(ops, simbolos, ahora) {
  if (!simbolos.length) return { datos: {}, fuente: null };
  if (ops.precios) return { datos: leerPrecios(ops.precios), fuente: 'pegado' };
  if (!ops.offline && !(process.env.ALPACA_API_KEY && process.env.ALPACA_SECRET_KEY)) {
    throw new ErrorUso('no tengo precios: pega los precios con --precios ZZAA=41.20, pon tu llave de papel de Alpaca (ALPACA_API_KEY y ALPACA_SECRET_KEY) en tu .env, o usa --offline para ver datos de ejemplo.');
  }
  const datos = await instantaneas({ simbolos, ops, aqui: AQUI });
  const fuente = ops.offline ? 'ejemplo' : `alpaca-${(process.env.ALPACA_FEED || 'iex').toLowerCase() === 'sip' ? 'sip' : 'iex'}`;
  return { datos, fuente, ahora };
}

function guardarPrecios(c, ops, sesion, datos, fuente, ahora) {
  if (ops['no-escribir'] || !Object.keys(datos).length) return;
  // Fecha y hora del último trade: riesgo exige que sea de hoy (un trade de ayer no es un precio fresco).
  const precios = Object.fromEntries(Object.entries(datos).map(([s, d]) => [s, { precio: Number(d.precio),
    hora_ny: d.hora_ny || ahora.hora, fecha_ny: d.fecha_ny || (d.hora_ny ? null : ahora.fecha) }]));
  escribirJson(path.join(carpetaSesion(c.proyecto, sesion), 'precios.json'), { v: 1, hecho_el: marcaDeTiempo(), fuente, precios });
}

function mercadoDe(ahora) {
  const cal = cargarCalendario(AQUI);
  const m = estadoMercado(ahora, cal);
  return { ...m, abre: m.abre || cal.apertura, cierra: m.cierra || cal.cierre };
}

async function revisar(ops) {
  const c = ctx(ops);
  const ahora = ahoraNY(ops);
  const sesion = ops.sesion || ahora.fecha;
  const mercado = mercadoDe(ahora);
  const simbolos = [...new Set(activas(c.estado, ahora.fecha).filter((r) => r.simbolo && !['hora', 'campana'].includes(r.tipo)).map((r) => r.simbolo))];
  const { datos, fuente } = await obtenerPrecios(ops, simbolos, ahora);
  guardarPrecios(c, ops, sesion, datos, fuente, ahora);
  const { avisos, sin_precio } = pasada(c.estado, datos, ahora, mercado, c.zona);
  guardar(c, ops);
  const texto = [
    ...(fuente === 'ejemplo' ? [AVISO_EJEMPLO] : []),
    ...avisosCalendario(mercado),
    avisos.length ? `Sonaron ${avisos.length}:` : 'No sonó ninguna alerta.',
    ...avisos.map((a) => `- ${a.simbolo ? `${a.simbolo} ` : ''}${a.tipo}${a.etiqueta ? ` (${a.etiqueta})` : ''}${a.precio !== null ? ` a ${a.precio}` : ''} · ${a.hora_ny} NY${c.zona ? ` (${a.hora_local} en tu zona)` : ''}`),
    ...(sin_precio.length ? [`[FALTA: precio de ${sin_precio.join(', ')}]`] : []),
    `Activas: ${activas(c.estado, ahora.fecha).length}. Mercado: ${mercado.motivo}.`,
    'Una alerta solo avisa: la decisión es tuya.',
  ].join('\n');
  imprimir(ops, { ok: true, avisos, sin_precio, activas: activas(c.estado, ahora.fecha).length, fuente, mercado: mercado.motivo, aviso: NO_ASESORIA }, texto);
  return 0;
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function vigilar(ops) {
  const c = ctx(ops);
  const cada = ops.cada === undefined ? CADA_SEG : Number(ops.cada);
  if (!Number.isFinite(cada) || cada < CADA_MIN_SEG) throw new ErrorUso(`--cada es en segundos, mínimo ${CADA_MIN_SEG}`);
  let pasos = null;
  if (ops.secuencia) {
    try { pasos = JSON.parse(fs.readFileSync(path.resolve(ops.secuencia), 'utf8')); } catch { throw new ErrorUso('no pude leer --secuencia (un JSON con [{ahora, precios}])'); }
    if (!Array.isArray(pasos)) throw new ErrorUso('--secuencia debe ser una lista de pasos');
  }
  const linea = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  let fin = null;
  for (let i = 0; ; i++) {
    let ahora, datos, fuente;
    if (pasos) {
      if (i >= pasos.length) { fin = 'secuencia-terminada'; break; }
      ahora = ahoraNY({ ahora: pasos[i].ahora });
      datos = Object.fromEntries(Object.entries(pasos[i].precios || {}).map(([s, p]) => [s.toUpperCase(), { precio: Number(p) }]));
      fuente = 'secuencia';
    } else {
      ahora = ahoraNY(ops);
      const simbolos = [...new Set(activas(c.estado, ahora.fecha).filter((r) => r.simbolo && !['hora', 'campana'].includes(r.tipo)).map((r) => r.simbolo))];
      try { ({ datos, fuente } = await obtenerPrecios(ops, simbolos, ahora)); } catch (e) {
        if (e instanceof ErrorUso) throw e;
        linea({ error: e.message, hora_ny: ahora.hora });
        datos = {};
      }
      guardarPrecios(c, ops, ops.sesion || ahora.fecha, datos, fuente, ahora);
    }
    const mercado = mercadoDe(ahora);
    const { avisos } = pasada(c.estado, datos, ahora, mercado, c.zona);
    for (const a of avisos) linea(a);
    guardar(c, ops);
    if (!activas(c.estado, ahora.fecha).length) { fin = 'sonaron-todas'; break; }
    if (!mercado.habil || ahora.minutos >= aMin(mercado.cierra)) { fin = `mercado: ${mercado.motivo}`; break; }
    if (!pasos && ops.ahora) { fin = 'una-pasada (--ahora fijo)'; break; }
    if (!pasos) await dormir(cada * 1000);
  }
  linea({ fin: true, motivo: fin, activas: activas(c.estado, ahoraNY(pasos ? { ahora: pasos.at(-1)?.ahora || ops.ahora } : ops).fecha).length });
  return 0;
}

const SUBCOMANDOS = { agregar, 'desde-plan': desdePlan, listar, quitar, revisar, vigilar };

async function main() {
  const { ops, pos } = leerArgs(process.argv.slice(2), {
    bool: ['rearmar'],
    str: ['simbolo', 'tipo', 'a', 'campana', 'id', 'precios', 'secuencia', 'etiqueta'],
    num: ['nivel', 'pct', 'atr', 'atr-valor', 'referencia', 'antes-del-cierre', 'cada'],
  });
  if (ops.help) { process.stdout.write(AYUDA + '\n'); return 0; }
  const fn = SUBCOMANDOS[pos[0]];
  if (!fn || pos.length > 1) throw new ErrorUso(`subcomando desconocido: «${pos.join(' ') || '(ninguno)'}». Usa agregar, desde-plan, listar, quitar, revisar o vigilar`);
  return fn(ops);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) principal(main);
