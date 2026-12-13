#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// puertas.mjs: el hook del dominio trading. Hace lo que una regex de la guardia no puede ver. Dos eventos:
//
//   UserPromptSubmit · Lee el mensaje que la persona tecleó (no lo que Claude transcribe). Si es una frase de sello
//     exacta («sí ZZAA 30», «sí REAL ZZAA 30», «sí cierra ZZAA», «sí cancela ZZAA»), la anota en
//     trabajo/estado/aprobaciones.jsonl y le dice a Claude «Sello registrado». Es la puerta 2.
//   PreToolUse · Dentro de la carpeta de un agente (con memoria/limites.json) niega:
//     - una orden (ticket enviar/cerrar/cancelar o una herramienta de órdenes de un broker MCP) desde un subagente
//       (agent_id) o en segundo plano (run_in_background);
//     - cualquier comando que nombre ticket.mjs y no sea, letra por letra, una de sus formas canónicas (mostrar,
//       resultado, bitacora, o `ARQ_SI=1 node "<ruta>/skills/ticket/scripts/ticket.mjs" enviar|cerrar|cancelar
//       --simbolo SIM`). Solo ante la forma canónica de una orden deja un permiso de un solo uso
//       (trabajo/estado/permiso-orden.json) que ticket.mjs exige y borra: una invocación indirecta nunca lo trae;
//       cualquier otra llamada de herramienta lo revoca;
//     - escribir, mover o borrar por la terminal lo que guarda la evidencia de las puertas (memoria/, trabajo/, los
//       sellos, la cartera, las operaciones, el permiso, .mcp.json, .claude/), también con `cd` o con comodines;
//     - un Edit/Write de .mcp.json que cambie ALPACA_PAPER_TRADE o ALPACA_TOOLSETS, y tocar .claude/hooks o
//       .claude/settings (son las puertas mismas);
//     - una herramienta de órdenes de un broker MCP sin la autorización vigente que deja `ticket enviar|cerrar|cancelar`
//       después de comprobar el riesgo PASA (puerta 1) y el sello (puerta 2), o con otro símbolo, lado o cantidad;
//       una venta sin cierre sellado (sería un corto) o por más acciones de las que hay. Cuenta como herramienta de
//       órdenes toda la que no empiece por un verbo de lectura y nombre órdenes, operaciones o posiciones (o reciba
//       símbolo con cantidad o lado);
//     - un Edit sobre memoria/limites.json (no se puede comparar un pedazo) y un Write que afloje algún límite.
//     Si todo cuadra no dice nada: la guardia (puerta 3) pide la aprobación de la persona.
//   Fuera de la carpeta de un agente solo niega una orden a un broker conocido (o con símbolo y cantidad/lado) que no
//   tiene ticket que comprobar; lo demás lo deja a la guardia, que pregunta.
//
// Es una red contra accidentes, no una caja fuerte: Claude corre con tus permisos y un camino muy rebuscado (escribir
// y correr su propio programa) no lo ve ninguna regex. Por eso las puertas se cuentan en voz alta y la persona aprueba.
// Corre junto a guardia.mjs (dos hooks distintos; cuando uno niega, gana el «no»). Si no entiende la entrada, no hace
// nada. Node >= 20, solo librería estándar.
// Uso: node puertas.mjs (por stdin, como hook) · node puertas.mjs --help
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Un «sí» vale 5 minutos (igual que VIGENCIA_SELLO_MIN de ticket.mjs).
export const VIGENCIA_SELLO_MIN = 5;
// Si el mismo texto llega dos veces en 30 segundos (el hook del plugin y el del proyecto corren a la vez) es un solo
// sello: no se anota dos veces.
const GEMELOS_SEG = 30;
// Un límite se compara con un centavo de tolerancia: menos que eso es redondeo.
const TOLERANCIA_PRECIO = 0.005;

const ZONA_NY = 'America/New_York';
const fechaNY = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_NY, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// El permiso que deja la forma canónica de una orden vale 3 minutos: lo que tarda la persona en leer la tarjeta de
// aprobación de la guardia y decir que sí. Más largo sería una ventana abierta; más corto, un «vuelve a intentarlo».
export const PERMISO_SEG = 180;
// Dónde vive el permiso (ticket.mjs usa el mismo nombre; una prueba lo comprueba).
export const ARCHIVO_PERMISO = 'permiso-orden.json';

// La ruta de ticket.mjs en la forma canónica: absoluta, sin `..`, sin `$`, comillas invertidas ni barras invertidas,
// entre comillas dobles o sin espacios. Termina siempre en /skills/ticket/scripts/ticket.mjs.
const RUTA_TICKET = '(?:"(?:/(?!\\.\\.?(?:/|"))[^"/$`\\\\\\n]+)+/skills/ticket/scripts/ticket\\.mjs"|(?:/(?!\\.\\.?/)[A-Za-z0-9._@+-]+)+/skills/ticket/scripts/ticket\\.mjs)';
const SIM_CANON = '[A-Z][A-Z.]{0,5}';
/** La única forma en que sale una orden: ARQ_SI=1 node "<ruta>" enviar|cerrar|cancelar --simbolo SIM [--precio N] [--json]. */
export const RE_ORDEN_CANONICA = new RegExp(`^ARQ_SI=1 node ${RUTA_TICKET} (enviar|cerrar|cancelar) --simbolo (${SIM_CANON})(?: --precio \\d+(?:\\.\\d+)?)?(?: --json)?$`);
/** Los pasos que no mueven dinero, con sus opciones conocidas y nada más. */
export const RE_LECTURA_CANONICA = new RegExp(`^(?:ARQ_SI=1 )?node ${RUTA_TICKET} (?:mostrar|resultado|bitacora)(?: --(?:simbolo ${SIM_CANON}|json|help|vencida|vela \\d+|n \\d+|sesion \\d{4}-\\d{2}-\\d{2}|llenado \\d+(?:\\.\\d+)?|salida \\d+(?:\\.\\d+)?|motivo [a-z_-]+|csv (?:"[^"$\`\\\\\\n]*"|[A-Za-z0-9._/@+-]+)))*$`);
/** Mirar ticket.mjs sin correrlo (cat, grep, wc…): sin variables, subcomandos ni redirecciones. */
const RE_SOLO_LEE = /^(?:cat|head|tail|grep|egrep|fgrep|rg|wc|ls|less|diff|stat|file|nl|sed\s+-n)\s/;

// ---------------------------------------------------------------------------------------------------------------
// Sellos (UserPromptSubmit)
// ---------------------------------------------------------------------------------------------------------------

const SIM = '([A-Za-z][A-Za-z.]{0,5})';
// La frase va completa y sola. «sí» o «si», con o sin mayúscula; REAL solo en mayúsculas (es a propósito).
const FRASES = [
  { tipo: 'compra', re: new RegExp(`^[sS][iíIÍ] (?:(REAL) )?${SIM} ([1-9]\\d{0,6})$`, 'u') },
  { tipo: 'cierra', re: new RegExp(`^[sS][iíIÍ] [cC]ierra ${SIM}$`, 'u') },
  { tipo: 'cancela', re: new RegExp(`^[sS][iíIÍ] [cC]ancela ${SIM}$`, 'u') },
];

/** La frase de sello de un mensaje, o null. Devuelve {tipo, simbolo, cantidad, real, texto}. */
export function leerSello(mensaje) {
  const texto = String(mensaje ?? '').trim().replace(/\s+/g, ' ');
  for (const { tipo, re } of FRASES) {
    const m = texto.match(re);
    if (!m) continue;
    if (tipo === 'compra') return { tipo, simbolo: m[2].toUpperCase(), cantidad: Number(m[3]), real: m[1] === 'REAL', texto };
    return { tipo, simbolo: m[1].toUpperCase(), cantidad: null, real: false, texto };
  }
  return null;
}

/** ¿Parece un intento de sello que no lo es? («sí», «dale», «sí a todas», «sí pero…»). */
export function pareceSello(mensaje) {
  const t = String(mensaje ?? '').trim();
  return t.length <= 60 && /^(?:s[ií]|dale|ok|okay|va|hazlo|adelante|manda(?:la|las)?|confirmo)(?![\p{L}\p{N}])/iu.test(t);
}

function leerJsonl(ruta) {
  let texto;
  try { texto = fs.readFileSync(ruta, 'utf8'); } catch { return []; }
  return texto.split('\n').filter((l) => l.trim()).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}
const leerJson = (ruta) => { try { return JSON.parse(fs.readFileSync(ruta, 'utf8')); } catch { return null; } };

function tamanoDe(ruta) { try { return fs.statSync(ruta).size; } catch { return 0; } }

/** Anota el sello. Devuelve {sello, nuevo}. */
export function anotarSello(proyecto, s, { sesionClaude = '', transcript = '', ahora = new Date() } = {}) {
  const ruta = path.join(proyecto, 'trabajo', 'estado', 'aprobaciones.jsonl');
  // Mismo id para el mismo mensaje en la misma sesión: si los dos hooks corren a la vez, escriben el mismo id y
  // ticket.mjs lo da por usado una sola vez.
  const id = crypto.createHash('sha256').update([sesionClaude, transcript, tamanoDe(transcript), s.texto].join('|')).digest('hex').slice(0, 16);
  const previos = leerJsonl(ruta);
  const gemelo = previos.find((x) => x.id === id || (x.texto === s.texto && (x.sesion_claude || '') === sesionClaude && Math.abs(ahora - Date.parse(x.ts)) < GEMELOS_SEG * 1000));
  if (gemelo) return { sello: gemelo, nuevo: false };
  const sello = { id, ts: ahora.toISOString(), texto: s.texto, tipo: s.tipo, simbolo: s.simbolo, cantidad: s.cantidad, real: s.real, sesion: fechaNY(ahora), sesion_claude: sesionClaude, de: 'puertas.mjs' };
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.appendFileSync(ruta, JSON.stringify(sello) + '\n');
  return { sello, nuevo: true };
}

function ticketsDeHoy(proyecto, ahora = new Date()) {
  const dir = path.join(proyecto, 'trabajo', `${fechaNY(ahora)}-sesion`);
  let nombres = [];
  try { nombres = fs.readdirSync(dir).filter((n) => /^ticket-[A-Z.]+\.json$/.test(n)); } catch { return []; }
  return nombres.map((n) => ({ ruta: path.join(dir, n), dir, t: leerJson(path.join(dir, n)) })).filter((x) => x.t);
}

export function alEnviarMensaje(entrada, proyecto, ahora = new Date()) {
  const s = leerSello(entrada.prompt);
  if (s) {
    const { sello } = anotarSello(proyecto, s, { sesionClaude: String(entrada.session_id ?? ''), transcript: String(entrada.transcript_path ?? ''), ahora });
    const que = s.tipo === 'compra' ? `compra ${s.real ? 'con DINERO REAL' : 'en papel'} de ${s.cantidad} ${s.simbolo}` : s.tipo === 'cierra' ? `cierre de ${s.simbolo}` : `cancelación de ${s.simbolo}`;
    return `Sello registrado por el hook de puertas: «${sello.texto}» (${que}). Vale ${VIGENCIA_SELLO_MIN} minutos y una sola orden. Sigue con la skill ticket para esa orden y solo esa; si los números no coinciden, ticket no la manda.`;
  }
  if (!pareceSello(entrada.prompt)) return null;
  const listos = ticketsDeHoy(proyecto, ahora).filter((x) => x.t.estado === 'listo' && x.t.frase_de_sello);
  if (!listos.length) return null;
  return `Ese mensaje no selló ninguna orden (hook de puertas). La frase exacta, sola en su mensaje, es: ${listos.map((x) => `«${x.t.frase_de_sello}»`).join(' o ')}. No interpretes un «sí» suelto como sello.`;
}

// ---------------------------------------------------------------------------------------------------------------
// Órdenes por un broker MCP (PreToolUse)
// ---------------------------------------------------------------------------------------------------------------

const primero = (o, llaves) => { for (const k of llaves) if (o?.[k] !== undefined && o?.[k] !== null && o?.[k] !== '') return o[k]; return undefined; };

/** Las palabras de un nombre de herramienta: parte por «_», «-» y mayúsculas internas (placeOrder → place, order). */
export function palabrasDe(corto) {
  return String(corto).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_-]+/).filter(Boolean).map((w) => w.toLowerCase());
}
// Primera palabra que solo mira: get_orders, listPositions, search_trades… no mandan nada.
const VERBO_LECTURA = /^(?:get|list|search|read|show|fetch|describe|count|query|validate|preview|estimate|lookup|find|view|stream)$/;
// Palabras completas que delatan una orden. «sell» y «buy» como palabra entera: «reseller» no es una venta.
const PALABRA_ORDEN = /^(?:orders?|trades?|trading|positions?|liquidat\w*|buy|buys|sell|sells|bracket|oco|oto)$/;
const LLAVES_SIMBOLO = ['symbol', 'ticker', 'sym', 'symbol_or_asset_id', 'asset', 'stock', 'simbolo'];
const LLAVES_CANTIDAD = ['qty', 'quantity', 'shares', 'totalQuantity', 'total_quantity', 'cantidad', 'notional', 'amount'];
const LLAVES_LADO = ['side', 'action', 'order_side', 'orderSide', 'lado'];
const hayLlave = (o, llaves) => primero(o, llaves) !== undefined;
/** ¿Los argumentos describen una orden (símbolo con cantidad o lado)? */
export const argumentosDeOrden = (args = {}) => hayLlave(args, LLAVES_SIMBOLO) && (hayLlave(args, LLAVES_CANTIDAD) || hayLlave(args, LLAVES_LADO));
// Servidores MCP que son de un broker aunque la herramienta tenga un nombre raro.
const SERVIDOR_BROKER = /alpaca|ibkr|interactive.?brokers|tradier|schwab|tasty|webull|robinhood|e.?trade|tradestation|questrade|degiro|xtb|broker/i;

/**
 * ¿Esta herramienta MCP puede mandar, cambiar, cancelar o cerrar una orden? No empieza por un verbo de lectura y
 * (su nombre trae una palabra de órdenes como palabra entera, alguna llave de sus argumentos nombra órdenes,
 * operaciones o posiciones, o sus argumentos traen símbolo con cantidad o lado).
 */
export function esHerramientaOrden(nombre, args = {}) {
  const n = String(nombre ?? '');
  if (!n.startsWith('mcp__')) return false;
  const corto = n.split('__').slice(2).join('__') || n.split('__').pop();
  const palabras = palabrasDe(corto);
  if (!palabras.length || VERBO_LECTURA.test(palabras[0])) return false;
  if (palabras.some((w) => PALABRA_ORDEN.test(w))) return true;
  const llaves = args && typeof args === 'object' ? Object.keys(args) : [];
  if (llaves.some((k) => /order|trade|position/i.test(k))) return true;
  return argumentosDeOrden(args);
}

/** Qué pide la herramienta: {accion: compra|venta|cierre|cancela|cambio, simbolo, cantidad, limite, nocional}. */
export function leerPedido(nombre, args = {}) {
  const corto = String(nombre).split('__').pop().toLowerCase();
  const palabras = palabrasDe(String(nombre).split('__').pop());
  const simbolo = primero(args, LLAVES_SIMBOLO);
  const cantidad = primero(args, ['qty', 'quantity', 'shares', 'totalQuantity', 'total_quantity', 'cantidad']);
  const lado = String(primero(args, LLAVES_LADO) ?? '').toLowerCase();
  const limite = primero(args, ['limit_price', 'limitPrice', 'lmtPrice', 'price', 'precio_limite']);
  const nocional = primero(args, ['notional', 'amount', 'cashAmount', 'cash_amount']);
  const tiene = (re) => palabras.some((w) => re.test(w));
  let accion;
  if (/cancel/.test(corto)) accion = 'cancela';
  else if (/replace|modify|amend|update|edit|change/.test(corto)) accion = 'cambio';
  else if (/close|liquidat|exit|flatten/.test(corto)) accion = 'cierre';
  else if (tiene(/^sells?$/) || /^(?:sell|s)$/.test(lado)) accion = 'venta';
  else if (tiene(/^buys?$/) || /^(?:buy|b|long)$/.test(lado)) accion = 'compra';
  else accion = lado ? 'desconocido' : 'sin-lado';
  return { accion, simbolo: simbolo === undefined ? null : String(simbolo).toUpperCase(), cantidad: cantidad === undefined ? null : Number(cantidad),
    limite: limite === undefined ? null : Number(limite), nocional: nocional === undefined ? null : nocional };
}

const vigente = (a, ahora) => a && Number.isFinite(Date.parse(a.vence_el)) && Date.parse(a.vence_el) > ahora.getTime();

/** Revisa una herramienta de órdenes contra las autorizaciones de los tickets de hoy. Devuelve {ok, motivo, usar}. */
export function revisarHerramienta(entrada, proyecto, ahora = new Date()) {
  const nombre = String(entrada.tool_name ?? '');
  const args = entrada.tool_input ?? {};
  const p = leerPedido(nombre, args);
  if (p.accion === 'cambio') return { ok: false, motivo: 'Cambiar una orden abierta no se hace desde el agente: cancélala con su sello («sí cancela SÍMBOLO») y vuelve a pasar la nueva por riesgo.' };
  if (p.nocional !== null) return { ok: false, motivo: 'Órdenes por monto (notional) no: el ticket se sella por número de acciones enteras.' };
  if (['desconocido', 'sin-lado'].includes(p.accion)) return { ok: false, motivo: 'No puedo saber si esta herramienta compra o vende: sin eso no se comprueba el ticket sellado, y una orden sin comprobar no sale.' };
  const llamada = String(entrada.tool_use_id ?? crypto.createHash('sha256').update(`${entrada.session_id}|${nombre}|${JSON.stringify(args)}`).digest('hex').slice(0, 16));
  const tickets = ticketsDeHoy(proyecto, ahora);
  // Una autorización ya usada solo vale para la misma llamada (el hook del plugin y el del proyecto corren a la vez).
  const libres = tickets.filter((x) => vigente(x.t.autorizacion, ahora) && (!x.t.autorizacion.usada_el || x.t.autorizacion.usada_por === llamada));
  const lado = { compra: 'compra', venta: 'venta', cierre: 'venta', cancela: 'cancela' }[p.accion];
  const candidatos = libres.filter((x) => x.t.autorizacion.lado === lado && (!p.simbolo || x.t.autorizacion.simbolo === p.simbolo));
  if (!candidatos.length) {
    const que = { compra: 'compra', venta: 'venta (sin un cierre sellado sería vender en corto)', cierre: 'cierre', cancela: 'cancelación' }[p.accion];
    return { ok: false, motivo: `No hay un ticket sellado y vigente para esta ${que}${p.simbolo ? ` de ${p.simbolo}` : ''}. Primero riesgo PASA, luego ticket, luego la frase de sello de la persona; la autorización vale ${VIGENCIA_SELLO_MIN} minutos y una sola llamada.` };
  }
  const x = candidatos[0];
  const a = x.t.autorizacion;
  if (p.accion === 'compra') {
    if (!p.simbolo || p.cantidad === null) return { ok: false, motivo: 'La orden no dice símbolo y cantidad: no se puede comparar con el ticket sellado.' };
    if (p.cantidad !== Number(a.cantidad)) return { ok: false, motivo: `El ticket sellado es por ${a.cantidad} acciones de ${a.simbolo}, no ${p.cantidad}.` };
    if (a.precio_limite !== null && a.precio_limite !== undefined && p.limite !== null && Math.abs(p.limite - Number(a.precio_limite)) > TOLERANCIA_PRECIO) {
      return { ok: false, motivo: `El ticket sellado es con límite ${a.precio_limite}, no ${p.limite}.` };
    }
    // Puerta 1 otra vez: el riesgo de esa orden sigue en PASA y es de la misma huella.
    const riesgo = leerJson(path.join(x.dir, `riesgo-${a.simbolo}.json`));
    if (!riesgo || riesgo.veredicto !== 'PASA' || (x.t.huella && riesgo.huella !== x.t.huella)) {
      return { ok: false, motivo: `La revisión de riesgo de ${a.simbolo} ya no está en PASA para esta orden. Vuelve a pasarla por riesgo.` };
    }
  }
  if (p.accion === 'venta' || p.accion === 'cierre') {
    if (p.cantidad !== null && p.cantidad > Number(a.cantidad)) return { ok: false, motivo: `El cierre sellado es por ${a.cantidad} acciones de ${a.simbolo}; vender ${p.cantidad} abriría un corto.` };
    const cartera = leerJson(path.join(proyecto, 'trabajo', 'estado', 'cartera.json'));
    const pos = (cartera?.posiciones || []).find((q) => String(q.simbolo).toUpperCase() === a.simbolo);
    if (pos && p.cantidad !== null && p.cantidad > Number(pos.cantidad)) return { ok: false, motivo: `Tu cartera tiene ${pos.cantidad} acciones de ${a.simbolo}; vender ${p.cantidad} abriría un corto.` };
  }
  return { ok: true, usar: { ruta: x.ruta, llamada } };
}

function marcarUsada(ruta, llamada, ahora) {
  const t = leerJson(ruta);
  if (!t?.autorizacion) return;
  t.autorizacion = { ...t.autorizacion, usada_el: t.autorizacion.usada_el || ahora.toISOString(), usada_por: t.autorizacion.usada_por || llamada };
  fs.writeFileSync(ruta, JSON.stringify(t, null, 2) + '\n');
}

// ---------------------------------------------------------------------------------------------------------------
// Límites (PreToolUse sobre memoria/limites.json)
// ---------------------------------------------------------------------------------------------------------------

const ORDEN_TAMANO = { nada: 0, mitad: 1, completo: 2 };
const num = (x) => (x === null || x === undefined || x === '' ? NaN : Number(x));

/** Lista de cosas que el nuevo limites.json afloja respecto del actual (vacía = no afloja nada). */
export function queAfloja(antes, despues) {
  const out = [];
  const g = (o, ruta) => ruta.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
  const sube = (ruta) => { const a = num(g(antes, ruta)), b = num(g(despues, ruta)); if (Number.isFinite(a) && !(b <= a)) out.push(`${ruta} sube (${a} → ${g(despues, ruta)})`); };
  const baja = (ruta) => { const a = num(g(antes, ruta)), b = num(g(despues, ruta)); if (Number.isFinite(a) && !(b >= a)) out.push(`${ruta} baja (${a} → ${g(despues, ruta)})`); };
  const fijo = (ruta, valor) => { if (g(antes, ruta) === valor && g(despues, ruta) !== valor) out.push(`${ruta} deja de ser ${valor}`); };
  fijo('paper', true);
  fijo('require_stop', true);
  for (const k of ['cortos', 'margen', 'opciones', 'cripto', 'fraccionarias']) fijo(`permisos.${k}`, false);
  if (g(antes, 'acepto_techos') !== true && g(despues, 'acepto_techos') === true) out.push('acepto_techos pasa a true');
  for (const r of ['riesgo.por_operacion_pct', 'riesgo.por_dia_pct', 'riesgo.posicion_max_pct', 'riesgo.operaciones_por_dia', 'riesgo.pausa_tras_racha.perdidas_seguidas', 'cuenta.capital', 'horario.tiempo_max_min']) sube(r);
  for (const r of ['riesgo.r_minimo', 'riesgo.pausa_tras_racha.minutos', 'cuenta.colchon_efectivo_pct', 'horario.minutos_antes_del_cierre', 'real.operaciones_papel_minimas']) baja(r);
  if (JSON.stringify(g(antes, 'real.confirmado_por_la_persona_el') ?? null) !== JSON.stringify(g(despues, 'real.confirmado_por_la_persona_el') ?? null)) out.push('real.confirmado_por_la_persona_el cambia (eso lo pone la persona, a mano)');
  if ((g(antes, 'cuenta.destino') ?? null) !== (g(despues, 'cuenta.destino') ?? null)) out.push('cuenta.destino cambia (conectar un broker lo decide la persona)');
  const hora = (x) => (/^\d{2}:\d{2}$/.test(String(x)) ? x : null);
  const desdeA = hora(g(antes, 'horario.entradas_desde')), desdeB = hora(g(despues, 'horario.entradas_desde'));
  if (desdeA && !(desdeB && desdeB >= desdeA)) out.push('horario.entradas_desde empieza antes');
  const hastaA = hora(g(antes, 'horario.entradas_hasta')), hastaB = hora(g(despues, 'horario.entradas_hasta'));
  if (hastaA && !(hastaB && hastaB <= hastaA)) out.push('horario.entradas_hasta termina después');
  for (const k of ['si_sin_ventaja', 'si_en_contra', 'tras_mala_racha']) {
    const a = ORDEN_TAMANO[g(antes, `tamano.${k}`)], b = ORDEN_TAMANO[g(despues, `tamano.${k}`)];
    if (a !== undefined && !(b <= a)) out.push(`tamano.${k} da más acciones`);
  }
  const quitados = (g(antes, 'bloqueados') || []).map((s) => String(s).toUpperCase()).filter((s) => !(g(despues, 'bloqueados') || []).map((x) => String(x).toUpperCase()).includes(s));
  if (quitados.length) out.push(`se quitan de bloqueados: ${quitados.join(', ')}`);
  return out;
}

export function revisarLimites(entrada) {
  const nombre = String(entrada.tool_name ?? '');
  const args = entrada.tool_input ?? {};
  const ruta = String(args.file_path ?? args.notebook_path ?? '');
  if (!/(?:^|[\\/])memoria[\\/]limites\.json$/.test(ruta)) return null;
  if (nombre !== 'Write') return 'memoria/limites.json no se edita por pedazos: un cambio parcial no se puede comparar completo. Propón el archivo entero (Write) para que se vea que solo aprieta.';
  let despues;
  try { despues = JSON.parse(String(args.content ?? '')); } catch { return 'El nuevo memoria/limites.json no es JSON válido: no se escribe.'; }
  const absoluta = path.isAbsolute(ruta) ? ruta : path.resolve(String(entrada.cwd ?? process.cwd()), ruta);
  const antes = leerJson(absoluta);
  if (!antes) return null;
  const afloja = queAfloja(antes, despues);
  return afloja.length ? `El agente no afloja tus límites: ${afloja.join('; ')}. Si lo decides tú, edita memoria/limites.json a mano.` : null;
}

// ---------------------------------------------------------------------------------------------------------------
// La evidencia de las puertas por la terminal (PreToolUse sobre Bash)
// ---------------------------------------------------------------------------------------------------------------

// Lo que escribe, mueve o borra. `>` y `>>` cuentan salvo `>&1`, `>&2` y `/dev/null` (eso solo tira la salida).
const RE_ESCRIBE = /\bsed\s+(?:-\S+\s+)*-i|\bperl\s+-\S*i|\btee\b|\bmv\b|\bcp\b|\brm\b|\brmdir\b|\bunlink\b|\bshred\b|\btruncate\b|\bdd\b|\bln\b|\binstall\b|\brsync\b|\btouch\b|\bchmod\b|\bnode\s+(?:-e|--eval|-p|--print)\b|\bpython3?\s+-c\b|\bruby\s+-e\b|\bperl\s+-e\b|\bdeno\s+eval\b|\bbun\s+-e\b|\bjq\b[^\n;&|]*>|\s-delete\b|>>?(?!\s*&\d)(?!\s*\/dev\/null\b)/;
// Lo que guarda la evidencia: las carpetas por nombre (también tras un `cd`) y los archivos por su nombre de pila o
// por un comodín que los alcanza (`aprob*`, `riesgo-*`).
const RE_PROTEGIDO = /(?:^|[\s"'=/(:])\.?\/?(?:memoria|trabajo)(?=$|[\s/"';&|)])|limites\.json|aprob|riesgo-|orden-|ticket-|permiso|cartera|operaciones|\.mcp\.json|(?:^|[\s"'=/(])\.claude\/(?:hooks|settings)|guardia(?:-reglas)?\.(?:mjs|json)|puertas\.mjs/i;

/** ¿El comando escribe, mueve o borra algo de la evidencia? Devuelve el motivo o null. */
export function escrituraProtegida(comando) {
  const c = String(comando ?? '');
  // Sin comillas ni barras invertidas: `apr"ob"*` y `trab\ajo` cuentan igual que escritos de corrido.
  const plano = c.replace(/["'\\]/g, '');
  if (!RE_PROTEGIDO.test(plano) || !RE_ESCRIBE.test(plano)) return null;
  return 'memoria/, trabajo/ (riesgo, órdenes, tickets, sellos, permiso, cartera, operaciones), .mcp.json y .claude/ no se escriben, mueven ni borran por la terminal, tampoco con cd o comodines: solo los escriben los scripts de las skills y tú, a mano.';
}

/** Qué hace un comando con ticket.mjs: null (no lo nombra), 'lee', 'lectura', {orden, sub, simbolo} o 'indirecta'. */
export function clasificarTicket(comando) {
  const c = String(comando ?? '').trim();
  const plano = c.replace(/["'\\]/g, '');
  // Nombrarlo con comodines también cuenta (`tick*.mjs`, `ticket.m?s`, `t*/ticket*`).
  if (!/ticket\.mjs|tick\w*[*?[]|ticket[^\s/]*\.m[*?[]|ticket\.\*/i.test(plano)) return null;
  const m = c.match(RE_ORDEN_CANONICA);
  if (m) return { orden: true, sub: m[1], simbolo: m[2] };
  if (RE_LECTURA_CANONICA.test(c)) return 'lectura';
  // Mirar el archivo (cat, grep, wc…), un solo comando o una tubería de lectores, sin variables ni redirecciones.
  if (!/[$`><]|\bnode\b|\bdeno\b|\bbun\b|\bsh\b|\bbash\b|\bzsh\b|\bexec\b|\beval\b|\bxargs\b|\bsource\b/.test(c)
    && c.split(/\|\||&&|[|;\n]/).every((parte) => RE_SOLO_LEE.test(parte.trim() + ' ') && !/\bsed\s+(?:-\S+\s+)*-i/.test(parte))) return 'lee';
  return 'indirecta';
}

// ---------------------------------------------------------------------------------------------------------------
// El permiso de un solo uso para ticket.mjs
// ---------------------------------------------------------------------------------------------------------------

const rutaPermiso = (proyecto) => path.join(proyecto, 'trabajo', 'estado', ARCHIVO_PERMISO);
const llamadaDe = (entrada) => String(entrada.tool_use_id ?? crypto.createHash('sha256').update(`${entrada.session_id}|${entrada.tool_name}|${JSON.stringify(entrada.tool_input ?? {})}`).digest('hex').slice(0, 16));

/** Deja el permiso para esta llamada exacta. Si los dos hooks corren a la vez sobre la misma llamada, queda uno. */
export function emitirPermiso(proyecto, { sub, simbolo, llamada }, ahora = new Date()) {
  const ruta = rutaPermiso(proyecto);
  const previo = leerJson(ruta);
  if (previo && previo.llamada === llamada) return previo;
  const permiso = { v: 1, sub, simbolo, llamada, emitido_el: ahora.toISOString(), vence_el: new Date(ahora.getTime() + PERMISO_SEG * 1000).toISOString(), de: 'puertas.mjs' };
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, JSON.stringify(permiso, null, 2) + '\n');
  return permiso;
}

/** Cualquier otra llamada de herramienta revoca un permiso pendiente: entre la tarjeta y la orden no se cuela nada. */
export function revocarPermiso(proyecto, llamada) {
  const ruta = rutaPermiso(proyecto);
  if (!fs.existsSync(ruta)) return false;
  const p = leerJson(ruta);
  if (p && p.llamada === llamada) return false;
  try { fs.unlinkSync(ruta); } catch { /* ya no estaba */ }
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// .mcp.json y .claude/ (PreToolUse sobre Write/Edit)
// ---------------------------------------------------------------------------------------------------------------

const VARIABLES_MODO = ['ALPACA_PAPER_TRADE', 'ALPACA_TOOLSETS'];
/** Los valores que .mcp.json da a las variables del modo, en cualquier servidor. */
export function valoresModo(texto) {
  let j;
  try { j = JSON.parse(String(texto ?? '')); } catch { return null; }
  const out = {};
  for (const [nombre, srv] of Object.entries(j?.mcpServers || {})) for (const v of VARIABLES_MODO) out[`${nombre}.${v}`] = srv?.env?.[v] ?? null;
  return out;
}

/** El texto que quedaría tras un Edit/MultiEdit (null si no se puede saber). */
function textoTrasEditar(actual, args) {
  let t = actual;
  const edits = Array.isArray(args.edits) ? args.edits : [{ old_string: args.old_string, new_string: args.new_string, replace_all: args.replace_all }];
  for (const e of edits) {
    if (typeof e?.old_string !== 'string' || typeof e?.new_string !== 'string' || !t.includes(e.old_string)) return null;
    t = e.replace_all ? t.split(e.old_string).join(e.new_string) : t.replace(e.old_string, () => e.new_string);
  }
  return t;
}

export function revisarConfiguracion(entrada) {
  const nombre = String(entrada.tool_name ?? '');
  if (!['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(nombre)) return null;
  const args = entrada.tool_input ?? {};
  const ruta = String(args.file_path ?? args.notebook_path ?? '');
  if (/(?:^|[\\/])\.claude[\\/](?:hooks[\\/]|settings(?:\.local)?\.json$)/.test(ruta)) {
    return '.claude/hooks y .claude/settings son las puertas de tu agente: Claude no las edita. Si quieres cambiarlas, hazlo tú, a mano.';
  }
  if (!/(?:^|[\\/])\.mcp\.json$/.test(ruta)) return null;
  const absoluta = path.isAbsolute(ruta) ? ruta : path.resolve(String(entrada.cwd ?? process.cwd()), ruta);
  let actual = null;
  try { actual = fs.readFileSync(absoluta, 'utf8'); } catch { actual = null; }
  const despues = nombre === 'Write' ? String(args.content ?? '') : actual === null ? null : textoTrasEditar(actual, args);
  const motivo = 'El agente no toca ALPACA_PAPER_TRADE ni ALPACA_TOOLSETS en .mcp.json: pasar a dinero real o darle órdenes al conector lo decides tú, a mano.';
  if (despues === null) return `${motivo} (No puedo ver cómo quedaría el archivo, así que no se escribe.)`;
  const b = valoresModo(despues);
  if (!b) return 'El nuevo .mcp.json no es JSON válido: no se escribe.';
  const a = actual === null ? {} : valoresModo(actual) || {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const va = a[k] ?? null, vb = b[k] ?? null;
    if (va === vb) continue;
    // Un .mcp.json nuevo puede traer el modo papel y la lista de solo lectura; nada más.
    if (va === null && actual === null && (k.endsWith('ALPACA_PAPER_TRADE') ? /^(?:true|\$\{ALPACA_PAPER_TRADE:-true\})$/.test(String(vb)) : !/trading/i.test(String(vb)))) continue;
    return motivo;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------------------------------------------

const esSubagente = (e) => typeof e.agent_id === 'string' && e.agent_id.length > 0;
const niega = (etiqueta, motivo) => ({ decision: 'niega', motivo: `puertas [${etiqueta}]: ${motivo}` });

/** Decide en PreToolUse. Devuelve {decision: 'pasa'|'niega', motivo}. */
export function decidirPuertas(entrada, proyecto, ahora = new Date()) {
  const nombre = String(entrada.tool_name ?? '');
  const args = entrada.tool_input ?? {};
  const enAgente = fs.existsSync(path.join(proyecto, 'memoria', 'limites.json'));
  const llamada = llamadaDe(entrada);
  const comando = nombre === 'Bash' ? String(args.command ?? '') : '';
  const ticket = nombre === 'Bash' ? clasificarTicket(comando) : null;
  const ordenMcp = esHerramientaOrden(nombre, args);
  if (!enAgente) {
    // Fuera de un agente no hay ticket que comprobar: solo se niega una orden clara a un broker; lo demás, a la guardia.
    const servidor = nombre.split('__')[1] || '';
    if (ordenMcp && (SERVIDOR_BROKER.test(servidor) || argumentosDeOrden(args))) {
      return niega('sin-limites', 'no encuentro memoria/limites.json en este proyecto, así que no hay ticket sellado que comprobar. Las órdenes salen solo desde la carpeta de tu agente, por la skill ticket.');
    }
    return { decision: 'pasa', motivo: null };
  }
  const esLaOrden = ticket && typeof ticket === 'object';
  if (!esLaOrden) revocarPermiso(proyecto, llamada);
  const limites = revisarLimites(entrada);
  if (limites) return niega('limites', limites);
  const config = revisarConfiguracion(entrada);
  if (config) return niega('configuracion', config);
  if (comando) {
    const protegida = escrituraProtegida(comando);
    if (protegida) return niega('evidencia', protegida);
  }
  if (ticket === 'indirecta') {
    return niega('ticket-canonico', 'ticket.mjs solo se corre en su forma exacta, sola, sin variables ni nada antes o después: `ARQ_SI=1 node "<ruta>/skills/ticket/scripts/ticket.mjs" enviar --simbolo SIM` (o cerrar/cancelar), y mostrar/resultado/bitacora con sus opciones. Cualquier otra forma cuenta como una orden sin puertas.');
  }
  if (!esLaOrden && !ordenMcp) return { decision: 'pasa', motivo: null };
  if (esSubagente(entrada)) return niega('subagente', 'una orden nunca sale desde un subagente. Solo en la conversación principal, contigo delante.');
  if (args.run_in_background === true) return niega('segundo-plano', 'una orden nunca sale en segundo plano. Solo en primer plano, una a la vez, contigo delante.');
  if (esLaOrden) {
    emitirPermiso(proyecto, { sub: ticket.sub, simbolo: ticket.simbolo, llamada }, ahora);
    return { decision: 'pasa', motivo: null };
  }
  const r = revisarHerramienta(entrada, proyecto, ahora);
  if (!r.ok) return niega('ticket-sellado', r.motivo);
  marcarUsada(r.usar.ruta, r.usar.llamada, ahora);
  return { decision: 'pasa', motivo: null };
}

const proyectoDe = (e) => path.resolve(process.env.CLAUDE_PROJECT_DIR || String(e.cwd ?? '') || process.cwd());

const AYUDA = `puertas.mjs: hook del dominio trading (sellos, segundo plano, subagentes, broker MCP y límites).

Uso: node puertas.mjs   lee la entrada del hook por stdin (UserPromptSubmit o PreToolUse)
     node puertas.mjs --help

UserPromptSubmit: con una frase de sello exacta la anota en trabajo/estado/aprobaciones.jsonl y responde «Sello registrado».
PreToolUse: JSON con permissionDecision "deny" cuando niega; sin salida cuando todo cuadra (la guardia pide tu aprobación).
Salida: siempre 0 (si no entiende la entrada, no hace nada).
`;

async function principal() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) { process.stdout.write(AYUDA); return; }
  let entrada;
  try {
    const trozos = [];
    for await (const t of process.stdin) trozos.push(t);
    entrada = JSON.parse(Buffer.concat(trozos).toString('utf8'));
  } catch { return; }
  if (!entrada || typeof entrada !== 'object') return;
  const proyecto = proyectoDe(entrada);
  const evento = String(entrada.hook_event_name ?? (entrada.prompt !== undefined ? 'UserPromptSubmit' : 'PreToolUse'));
  try {
    if (evento === 'UserPromptSubmit') {
      if (!fs.existsSync(path.join(proyecto, 'memoria', 'limites.json'))) return;
      const contexto = alEnviarMensaje(entrada, proyecto);
      if (contexto) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: contexto } }));
      return;
    }
    if (evento !== 'PreToolUse') return;
    const { decision, motivo } = decidirPuertas(entrada, proyecto);
    if (decision === 'niega') process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: motivo } }));
  } catch (e) {
    // Ante un error propio, una orden de broker MCP se niega (falla cerrado); lo demás sigue.
    if (evento === 'PreToolUse' && (esHerramientaOrden(String(entrada.tool_name ?? ''), entrada.tool_input ?? {}) || /ticket\.mjs/i.test(String(entrada.tool_input?.command ?? '')))) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `puertas: no pude comprobar el ticket sellado (${e.message}); la orden no sale.` } }));
    }
  }
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) principal();
