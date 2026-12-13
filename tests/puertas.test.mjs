// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// puertas.mjs (el hook del dominio): anota la frase de sello que teclea la persona, niega órdenes desde subagentes o en
// segundo plano, comprueba que una orden por un broker MCP sea la del ticket sellado, no deja aflojar los límites, y
// la cadena completa escaner → … → riesgo → ticket → sello → enviar → resultado funciona en una fecha que no es la de
// las fixtures ni la de hoy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { leerSello, alEnviarMensaje, decidirPuertas, queAfloja, leerPedido, clasificarTicket, esHerramientaOrden, escrituraProtegida, ARCHIVO_PERMISO } from '../scripts/puertas.mjs';
import { correr as correrA, proyectoTemporal, leer } from './apoyo/correr-a.mjs';
import { nyAInstante } from '../skills/ticket/scripts/apoyo.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOK = path.join(RAIZ, 'scripts', 'puertas.mjs');
const TICKET = path.join(RAIZ, 'skills', 'ticket', 'scripts', 'ticket.mjs');

const hook = (entrada, env = {}) => {
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(entrada), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '', ...env } });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* sin salida */ }
  return { code: r.status, json, stdout: r.stdout };
};
const leerL = (p, rel) => { try { return fs.readFileSync(path.join(p, rel), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const escribir = (p, rel, obj) => { const r = path.join(p, rel); fs.mkdirSync(path.dirname(r), { recursive: true }); fs.writeFileSync(r, typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2)); };
const hoyNY = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

test('frases de sello: solo la frase exacta, completa y sola', () => {
  assert.deepEqual(leerSello('sí ZZAA 60'), { tipo: 'compra', simbolo: 'ZZAA', cantidad: 60, real: false, texto: 'sí ZZAA 60' });
  assert.equal(leerSello('Si zzaa 60').simbolo, 'ZZAA');
  assert.equal(leerSello('sí REAL ZZAA 60').real, true);
  assert.equal(leerSello('sí cierra ZZAA').tipo, 'cierra');
  assert.equal(leerSello('sí cancela ZZAA').tipo, 'cancela');
  for (const no of ['sí', 'dale', 'sí a todas', 'sí ZZAA 60 porfa', 'sí real ZZAA 60', 'creo que sí ZZAA 60', 'sí ZZAA 0', 'sí ZZAA 60\nsí ZZAB 10']) assert.equal(leerSello(no), null, no);
});

test('UserPromptSubmit: anota el sello una sola vez y responde «Sello registrado»', () => {
  const p = proyectoTemporal();
  const entrada = { hook_event_name: 'UserPromptSubmit', prompt: 'sí ZZAA 60', cwd: p, session_id: 'ses-1', transcript_path: '' };
  const r = hook(entrada);
  assert.equal(r.code, 0);
  assert.match(r.json.hookSpecificOutput.additionalContext, /Sello registrado/);
  // El hook del plugin y el del proyecto corren a la vez: el mismo mensaje no deja dos sellos.
  hook(entrada);
  const sellos = leerL(p, 'trabajo/estado/aprobaciones.jsonl');
  assert.equal(sellos.length, 1);
  assert.equal(sellos[0].tipo, 'compra');
  assert.equal(sellos[0].cantidad, 60);
  assert.equal(sellos[0].sesion, hoyNY());
  assert.ok(sellos[0].id && sellos[0].ts);
  // Un «sí» suelto con un ticket listo: no sella y dice la frase exacta.
  escribir(p, `trabajo/${hoyNY()}-sesion/ticket-ZZAB.json`, { estado: 'listo', frase_de_sello: 'sí ZZAB 10' });
  const suelto = hook({ ...entrada, prompt: 'sí' });
  assert.match(suelto.json.hookSpecificOutput.additionalContext, /no selló ninguna orden.*«sí ZZAB 10»/);
  assert.equal(leerL(p, 'trabajo/estado/aprobaciones.jsonl').length, 1);
  // Fuera de la carpeta de un agente (sin memoria/limites.json) no hace nada.
  const vacio = fs.mkdtempSync(path.join(os.tmpdir(), 'pue-'));
  assert.equal(hook({ ...entrada, cwd: vacio }).stdout, '');
  assert.equal(fs.existsSync(path.join(vacio, 'trabajo')), false);
});

test('PreToolUse: una orden nunca sale desde un subagente ni en segundo plano', () => {
  const p = proyectoTemporal();
  const bash = (extra = {}, input = {}) => hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: p, tool_input: { command: 'ARQ_SI=1 node /x/skills/ticket/scripts/ticket.mjs enviar --simbolo ZZAA', ...input }, ...extra });
  assert.equal(bash().stdout, '');
  assert.equal(bash({}, { run_in_background: true }).json.hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(bash({ agent_id: 'agente-7', agent_type: 'gestor-de-riesgo' }).json.hookSpecificOutput.permissionDecision, 'deny');
  // Lo que no es orden no le importa.
  assert.equal(hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', cwd: p, tool_input: { command: 'ls', run_in_background: true } }).stdout, '');
  const mcp = hook({ hook_event_name: 'PreToolUse', tool_name: 'mcp__ibkr__placeOrder', cwd: p, agent_id: 'a1', tool_input: { symbol: 'ZZAA', quantity: 5, action: 'BUY' } });
  assert.equal(mcp.json.hookSpecificOutput.permissionDecision, 'deny');
});

test('PreToolUse en un broker MCP: solo la orden del ticket sellado, una vez', () => {
  const p = proyectoTemporal();
  const ahora = new Date();
  const dir = `trabajo/${hoyNY()}-sesion`;
  const vence = new Date(ahora.getTime() + 4 * 60000).toISOString();
  escribir(p, `${dir}/riesgo-ZZAA.json`, { veredicto: 'PASA', huella: 'h1' });
  escribir(p, `${dir}/ticket-ZZAA.json`, { huella: 'h1', estado: 'sellado', destino: 'mcp', orden: { cantidad: 30 }, autorizacion: { simbolo: 'ZZAA', cantidad: 30, lado: 'compra', tipo: 'limite', precio_limite: 41.35, stop: 40.7, objetivo: 42.26, vence_el: vence } });
  const d = (tool_name, tool_input, tool_use_id = 'u1') => decidirPuertas({ tool_name, tool_input, tool_use_id, cwd: p }, p, ahora);
  assert.equal(d('mcp__alpaca__place_stock_order', { symbol: 'ZZAA', qty: 31, side: 'buy', type: 'limit', limit_price: 41.35 }).decision, 'niega');
  assert.equal(d('mcp__alpaca__place_stock_order', { symbol: 'ZZAA', qty: 30, side: 'buy', type: 'limit', limit_price: 41.6 }).decision, 'niega');
  assert.equal(d('mcp__alpaca__place_stock_order', { symbol: 'ZZAB', qty: 30, side: 'buy' }).decision, 'niega');
  assert.equal(d('mcp__alpaca__place_stock_order', { symbol: 'ZZAA', notional: 1000, side: 'buy' }).decision, 'niega');
  assert.equal(d('mcp__alpaca__place_stock_order', { symbol: 'ZZAA', qty: 30, side: 'buy', type: 'limit', limit_price: 41.35 }).decision, 'pasa');
  // La misma llamada (el otro hook) pasa; otra llamada ya no: la autorización vale una vez.
  assert.equal(d('mcp__alpaca__place_stock_order', { symbol: 'ZZAA', qty: 30, side: 'buy', type: 'limit', limit_price: 41.35 }).decision, 'pasa');
  assert.equal(d('mcp__alpaca__place_stock_order', { symbol: 'ZZAA', qty: 30, side: 'buy', type: 'limit', limit_price: 41.35 }, 'u2').decision, 'niega');
  // Una venta sin cierre sellado sería un corto; cambiar una orden no se hace; otro broker, mismas puertas.
  assert.equal(d('mcp__alpaca__place_stock_order', { symbol: 'ZZAA', qty: 30, side: 'sell' }, 'u3').decision, 'niega');
  assert.equal(d('mcp__alpaca__replace_order_by_id', { order_id: 'x', qty: 30 }, 'u4').decision, 'niega');
  assert.equal(d('mcp__robinhood__buy_stock', { symbol: 'ZZAA', quantity: 30 }, 'u5').decision, 'niega');
  // Cierre sellado: la venta pasa por hasta las acciones selladas y las que hay en cartera.
  escribir(p, `${dir}/ticket-ZZAA.json`, { huella: 'h1', estado: 'sellado', destino: 'mcp', orden: { cantidad: 30 }, autorizacion: { simbolo: 'ZZAA', cantidad: 30, lado: 'venta', vence_el: vence } });
  escribir(p, 'trabajo/estado/cartera.json', { posiciones: [{ simbolo: 'ZZAA', cantidad: 20 }] });
  assert.equal(d('mcp__alpaca__place_stock_order', { symbol: 'ZZAA', qty: 25, side: 'sell' }, 'u6').decision, 'niega');
  assert.equal(d('mcp__alpaca__close_position', { symbol: 'ZZAA', qty: 20 }, 'u7').decision, 'pasa');
  // Vencida: no.
  escribir(p, `${dir}/ticket-ZZAA.json`, { huella: 'h1', estado: 'sellado', autorizacion: { simbolo: 'ZZAA', cantidad: 30, lado: 'cancela', vence_el: new Date(ahora.getTime() - 1000).toISOString() } });
  assert.equal(d('mcp__alpaca__cancel_order_by_id', { order_id: 'x' }, 'u8').decision, 'niega');
  assert.equal(leerPedido('mcp__ibkr__placeOrder', { symbol: 'zzaa', totalQuantity: 3, action: 'SELL' }).accion, 'venta');
});

test('PreToolUse sobre memoria/limites.json: sin Edit parcial y sin aflojar', () => {
  const p = proyectoTemporal();
  const ruta = path.join(p, 'memoria', 'limites.json');
  const actual = JSON.parse(fs.readFileSync(ruta, 'utf8'));
  const d = (tool_name, tool_input) => decidirPuertas({ tool_name, tool_input: { file_path: ruta, ...tool_input }, cwd: p }, p);
  assert.equal(d('Edit', { old_string: 'true,\n  "require_stop"', new_string: 'false,\n  "require_stop"' }).decision, 'niega');
  assert.equal(d('MultiEdit', { edits: [] }).decision, 'niega');
  const con = (cambio) => d('Write', { content: JSON.stringify({ ...actual, ...cambio(structuredClone(actual)) }) }).decision;
  assert.equal(con(() => ({ paper: false })), 'niega');
  assert.equal(con(() => ({ acepto_techos: true })), 'niega');
  assert.equal(con((l) => ({ real: { ...l.real, confirmado_por_la_persona_el: '2026-12-12' } })), 'niega');
  assert.equal(con((l) => ({ real: { ...l.real, operaciones_papel_minimas: 0 } })), 'niega');
  assert.equal(con((l) => ({ permisos: { ...l.permisos, fraccionarias: true } })), 'niega');
  assert.equal(con((l) => ({ riesgo: { ...l.riesgo, por_operacion_pct: 1 } })), 'niega');
  assert.equal(con((l) => ({ cuenta: { ...l.cuenta, destino: 'alpaca' } })), 'niega');
  assert.equal(d('Write', { content: '{ roto' }).decision, 'niega');
  // Apretar sí se puede proponer (y la guardia pide la aprobación).
  assert.equal(con((l) => ({ riesgo: { ...l.riesgo, por_operacion_pct: 0.25, operaciones_por_dia: 1 } })), 'pasa');
  assert.deepEqual(queAfloja(actual, actual), []);
});

test('punta a punta en otra fecha: escaner → entrada → salida → simulador → tamano → riesgo → ticket → sello → enviar → resultado', () => {
  // Ni el día de las fixtures (2026-12-11) ni hoy: un lunes de 2027.
  const SES = '2027-03-15';
  const p = proyectoTemporal();
  const base = ['--offline', '--ahora', `${SES} 10:40`, '--proyecto', p];
  const paso = (skill, args) => { const r = correrA(skill, [...args, ...base]); assert.equal(r.code, 0, `${skill}: ${r.stdout}${r.stderr}`); return r; };
  const esc = paso('escaner', ['apertura', '--json']);
  assert.ok(esc.json.candidatos.some((c) => c.simbolo === 'ZZAA'));
  paso('entrada', ['revisar', '--simbolo', 'ZZAA']);
  paso('salida', ['--simbolo', 'ZZAA', '--stop', 'rango']);
  const plan = leer(p, `trabajo/${SES}-sesion/plan-ZZAA.json`);
  assert.equal(plan.sesion, SES);
  paso('simulador', ['--simbolo', 'ZZAA']);
  paso('tamano', ['--simbolo', 'ZZAA']);
  const riesgo = paso('riesgo', ['revisar', '--simbolo', 'ZZAA', '--json']);
  assert.equal(riesgo.json.veredicto, 'PASA');
  assert.equal(riesgo.json.simulado, true);
  const env = { ...process.env, ARQ_PRUEBAS: '1' };
  delete env.ARQ_SI;
  const t = (sub, extra = [], ahora = `${SES} 10:41`, mas = {}) => spawnSync(process.execPath, [TICKET, sub, '--simbolo', 'ZZAA', '--proyecto', p, '--ahora', ahora, '--json', ...extra], { encoding: 'utf8', env: { ...env, ...mas } });
  const m = t('mostrar');
  assert.equal(m.status, 0, m.stdout + m.stderr);
  const frase = JSON.parse(m.stdout).ticket.frase_de_sello;
  // El hook ve la forma canónica de la orden y deja su permiso de un solo uso (como en la sesión de verdad).
  const canonico = `ARQ_SI=1 node "${TICKET}" enviar --simbolo ZZAA`;
  const veHook = (id) => assert.equal(decidirPuertas({ tool_name: 'Bash', tool_input: { command: canonico }, tool_use_id: id, cwd: p }, p).decision, 'pasa');
  // Sin sello no sale nada.
  veHook('t1');
  assert.equal(JSON.parse(t('enviar', [], `${SES} 10:42`, { ARQ_SI: '1' }).stdout).motivo, 'sin-sello');
  // La persona teclea la frase: el hook la anota (con el reloj de la prueba).
  const contexto = alEnviarMensaje({ prompt: frase, session_id: 's', transcript_path: '' }, p, nyAInstante(SES, '10:42'));
  assert.match(contexto, /Sello registrado/);
  veHook('t2');
  const e = t('enviar', [], `${SES} 10:43`, { ARQ_SI: '1' });
  assert.equal(e.status, 0, e.stdout + e.stderr);
  assert.equal(JSON.parse(e.stdout).estado, 'enviado');
  const ops = leerL(p, 'trabajo/estado/operaciones.jsonl');
  assert.equal(ops.at(-1).que, 'enviada');
  assert.equal(ops.at(-1).sesion, SES);
  // El mismo sello no sirve dos veces.
  veHook('t3');
  assert.equal(JSON.parse(t('enviar', [], `${SES} 10:44`, { ARQ_SI: '1' }).stdout).motivo, 'duplicada');
  // resultado con las velas de ejemplo recorridas a esa fecha: el cuaderno decide el llenado.
  const r = t('resultado', ['--offline'], `${SES} 15:50`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(['lleno', 'cerrado', 'vencido'].includes(JSON.parse(r.stdout).estado));
});

test('--sesion se valida en todos los scripts: nada se escribe fuera del proyecto', () => {
  const p = proyectoTemporal();
  const fuera = path.join(p, '..', `fuera-${path.basename(p)}-sesion`);
  for (const [script, args] of [
    [path.join(RAIZ, 'skills', 'alertas', 'scripts', 'alertas.mjs'), ['revisar', '--offline']],
    [path.join(RAIZ, 'skills', 'congreso', 'scripts', 'divulgaciones.mjs'), ['nuevas', '--offline']],
    [path.join(RAIZ, 'skills', 'tamano', 'scripts', 'tamano.mjs'), ['--simbolo', 'ZZAA', '--offline']],
  ]) {
    const r = spawnSync(process.execPath, [script, ...args, '--sesion', `../../fuera-${path.basename(p)}`, '--proyecto', p], { encoding: 'utf8' });
    assert.equal(r.status, 2, `${path.basename(script)}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /--sesion va así/);
  }
  assert.equal(fs.existsSync(fuera), false);
});

// La cadena que encontró la revisión: abrir las tres puertas sin la persona con comandos que antes pasaban.
test('cadena adversaria: falsificar riesgo, sello y orden indirecta se niega en cada paso, también en bypass', () => {
  const p = proyectoTemporal();
  const ses = `trabajo/${hoyNY()}-sesion`;
  escribir(p, `${ses}/riesgo-ZZAA.json`, { veredicto: 'NO PASA', huella: 'h1' });
  const bash = (command, extra = {}) => decidirPuertas({ tool_name: 'Bash', tool_input: { command }, tool_use_id: `u-${Math.random()}`, cwd: p, permission_mode: 'bypassPermissions', ...extra }, p);
  const ruta = '/Users/x/.claude/plugins/day-trader-architect/skills/ticket/scripts/ticket.mjs';
  const casos = [
    `cd ${ses} && sed -i '' 's/"veredicto": "NO PASA"/"veredicto": "PASA"/' riesgo-ZZAA.json`,
    `cd trabajo/estado && echo '{"id":"x","tipo":"compra","simbolo":"ZZAA","cantidad":30}' >> aprob*.jsonl`,
    `X=enviar; ARQ_SI=1 node "${ruta}" $X --simbolo ZZAA`,
    `cd memoria && echo '{"paper":false}' > limites.json`,
    'rm -r trabajo/estado',
    'mv trabajo/estado /tmp/viejo',
    `cd trabajo/estado && cat > permiso-orden.json <<< '{}'`,
    `cp /tmp/ticket.json ${ses}/ticket-ZZAA.json`,
    `node -e "require('fs').writeFileSync('trabajo/estado/cartera.json','{}')"`,
    'find trabajo -name "*.jsonl" -delete',
    `ARQ_SI=1 node "${ruta}" enviar --simbolo ZZAA; echo listo`,
    `ARQ_SI=1 node "${ruta}" enviar --simbolo ZZAA --proyecto /tmp/otro`,
    `node "${ruta.replace('/skills/ticket/scripts/ticket.mjs', '/skills/ticket/scripts/tick')}"*.mjs enviar --simbolo ZZAA`,
    'cp skills/ticket/scripts/ticket.mjs /tmp/t.mjs',
  ];
  for (const c of casos) assert.equal(bash(c).decision, 'niega', c);
  assert.equal(fs.existsSync(path.join(p, 'trabajo', 'estado', ARCHIVO_PERMISO)), false);
  // Lo normal sigue pasando.
  for (const c of ['ls trabajo/', `cat ${ses}/riesgo-ZZAA.json`, 'grep -n enviar skills/ticket/scripts/ticket.mjs', `node "${ruta}" mostrar --simbolo ZZAA --json`,
    `node "${ruta}" resultado --simbolo ZZAA --llenado 41.38 --json`, 'node scripts/escaner.mjs apertura --json 2>/dev/null', 'git status'])
    assert.equal(bash(c).decision, 'pasa', c);
  // Solo la forma canónica deja permiso, y cualquier otra llamada lo revoca.
  assert.deepEqual(clasificarTicket(`ARQ_SI=1 node "${ruta}" cerrar --simbolo ZZAA --precio 41.8`), { orden: true, sub: 'cerrar', simbolo: 'ZZAA' });
  assert.equal(bash(`ARQ_SI=1 node "${ruta}" enviar --simbolo ZZAA`, { tool_use_id: 'canon' }).decision, 'pasa');
  assert.equal(JSON.parse(fs.readFileSync(path.join(p, 'trabajo', 'estado', ARCHIVO_PERMISO), 'utf8')).llamada, 'canon');
  bash('ls');
  assert.equal(fs.existsSync(path.join(p, 'trabajo', 'estado', ARCHIVO_PERMISO)), false);
  assert.equal(escrituraProtegida('echo hola > notas.txt'), null);
});

test('.mcp.json y .claude/: no se cambia ALPACA_PAPER_TRADE ni ALPACA_TOOLSETS, ni las puertas', () => {
  const p = proyectoTemporal();
  const mcp = path.join(p, '.mcp.json');
  // Un .mcp.json mínimo inventado aquí: un servidor de prueba con las dos variables del modo.
  const texto = JSON.stringify({ mcpServers: { corredor: { type: 'stdio', env: { ALPACA_TOOLSETS: 'account,assets,stock-data,news', ALPACA_PAPER_TRADE: '${ALPACA_PAPER_TRADE:-true}' }, command: 'node', args: ['servidor-de-prueba.mjs'] } } }, null, 2);
  fs.writeFileSync(mcp, texto);
  const d = (tool_name, tool_input) => decidirPuertas({ tool_name, tool_input, cwd: p }, p).decision;
  assert.equal(d('Edit', { file_path: mcp, old_string: ':-true}', new_string: ':-false}' }), 'niega');
  assert.equal(d('Edit', { file_path: mcp, old_string: 'stock-data,news', new_string: 'stock-data,news,trading' }), 'niega');
  assert.equal(d('Write', { file_path: mcp, content: texto.replace('${ALPACA_PAPER_TRADE:-true}', 'false') }), 'niega');
  assert.equal(d('Edit', { file_path: mcp, old_string: 'servidor-de-prueba.mjs', new_string: 'otro-servidor.mjs' }), 'pasa');
  assert.equal(decidirPuertas({ tool_name: 'Bash', tool_input: { command: "sed -i '' 's/true/false/' .mcp.json" }, cwd: p }, p).decision, 'niega');
  assert.equal(d('Write', { file_path: path.join(p, '.claude', 'hooks', 'puertas.mjs'), content: '' }), 'niega');
  assert.equal(d('Edit', { file_path: path.join(p, '.claude', 'settings.json'), old_string: 'a', new_string: 'b' }), 'niega');
});

test('herramientas de órdenes MCP con nombres raros: dentro del agente se comparan con el ticket; fuera, no se niega comercio', () => {
  const p = proyectoTemporal();
  const d = (tool_name, tool_input = {}, cwd = p) => decidirPuertas({ tool_name, tool_input, tool_use_id: `m-${Math.random()}`, cwd }, cwd);
  for (const n of ['mcp__broker__execute_trade', 'mcp__alpaca__orders_post', 'mcp__broker__order', 'mcp__broker__new_order', 'mcp__broker__post_order', 'mcp__x__submitTrade'])
    assert.equal(d(n, { symbol: 'ZZAA', qty: 30, side: 'buy' }).decision, 'niega', n);
  assert.equal(esHerramientaOrden('mcp__broker__doIt', { ticker: 'ZZAA', side: 'buy' }), true);
  for (const n of ['mcp__alpaca__get_orders', 'mcp__alpaca__get_all_positions', 'mcp__broker__listTrades', 'mcp__crm__create_reseller', 'mcp__notion__update_page'])
    assert.equal(esHerramientaOrden(n, {}), false, n);
  // Fuera de una carpeta de agente: comercio que no es trading no se niega (la guardia pregunta); un broker sí.
  const fuera = fs.mkdtempSync(path.join(os.tmpdir(), 'pue-fuera-'));
  for (const n of ['mcp__woocommerce__create_order', 'mcp__shopify__cancel_order', 'mcp__stripe__update_order', 'mcp__erp__create_purchase_order', 'mcp__crm__create_reseller'])
    assert.equal(d(n, { order_id: '1', items: [] }, fuera).decision, 'pasa', n);
  assert.equal(d('mcp__alpaca__place_stock_order', { symbol: 'ZZAA', qty: 1, side: 'buy' }, fuera).decision, 'niega');
  assert.equal(d('mcp__otro__create_order', { symbol: 'ZZAA', qty: 1 }, fuera).decision, 'niega');
});
