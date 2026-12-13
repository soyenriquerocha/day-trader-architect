#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// revisar-limites.mjs — comprueba que memoria/limites.json del agente instalado sea JSON válido y seguro: modo papel,
// stop obligatorio, permisos apagados, números dentro de los techos y dinero de CLAUDE.md que cuadra. Solo lee.
// Salida: 0 pasa · 1 no pasa · 2 error de uso.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Techos de cordura (los mismos que dicen la entrevista y .claude/rules/limites.md). Por encima, no pasa salvo que la
// persona escriba a mano "acepto_techos": true.
export const TECHOS = {
  // 2 %: con diez pérdidas seguidas a 2 % se va casi un quinto de la cuenta; más que eso ya no es práctica.
  por_operacion_pct: 2,
  // 6 %: tres pérdidas completas al tope por operación; después de eso el día ya no se recupera con cabeza fría.
  por_dia_pct: 6,
  // 50 %: con más de media cuenta en una sola acción, un hueco de apertura decide la semana.
  posicion_max_pct: 50,
  // 6 operaciones: más que eso en una ventana de mañana es perseguir el precio, no seguir un plan.
  operaciones_por_dia: 6,
};
const PERMISOS = ["cortos", "margen", "opciones", "cripto", "fraccionarias"];
const DESTINOS = new Set(["cuaderno", "alpaca", "mcp"]);
// Horario regular de NYSE en hora de Nueva York (un hecho, no una elección): las entradas tienen que caber adentro.
const APERTURA = "09:30";
const CIERRE = "16:00";
// Tolerancia al comparar el dinero de CLAUDE.md con el calculado: un centavo, por el redondeo a dos decimales.
const TOLERANCIA_USD = 0.01;

const AYUDA = `revisar-limites.mjs — revisa memoria/limites.json de tu agente de trading

Uso:
  node revisar-limites.mjs [--proyecto <carpeta>] [--json]
  Por defecto revisa la carpeta actual.

Qué revisa: JSON válido · "paper": true · "require_stop": true · los cinco permisos (cortos, margen, opciones, cripto,
fraccionarias) en false · capital y porcentajes positivos · techos (riesgo por operación ≤ 2 %, pérdida del día ≤ 6 %,
posición ≤ 50 %, operaciones por día ≤ 6, salvo "acepto_techos": true) · R mínimo ≥ 1 · ventana de entradas dentro
de 09:30-16:00 NY · zona horaria válida · destino conocido · y que el dinero de «Límites duros» en CLAUDE.md sea
capital × porcentaje ÷ 100.
Salida: 0 pasa · 1 no pasa · 2 error de uso.
`;

const esNumero = (x) => typeof x === "number" && Number.isFinite(x);
const hhmm = (x) => typeof x === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
const zonaValida = (z) => {
  if (typeof z !== "string" || !z) return false;
  try {
    new Intl.DateTimeFormat("es", { timeZone: z });
    return true;
  } catch {
    return false;
  }
};
const centavos = (x) => Math.round(x * 100) / 100;
const numeroDeTexto = (t) => Number(String(t).replace(/,/g, ""));

/** Revisa un objeto de límites (y opcionalmente el texto de CLAUDE.md). Devuelve { pasa, revisiones, derivados }. */
export function revisar(lim, claude = null) {
  const r = [];
  const add = (id, pasa, motivo) => r.push({ id, pasa: Boolean(pasa), motivo });
  const o = lim && typeof lim === "object" ? lim : {};
  const cuenta = o.cuenta || {};
  const riesgo = o.riesgo || {};
  const horario = o.horario || {};
  const permisos = o.permisos || {};
  const acepta = o.acepto_techos === true;

  add("version", o.v === 1, 'debe decir "v": 1');
  add("papel", o.paper === true, 'el agente se instala en modo papel: "paper": true (dinero real lo pones tú a mano, después)');
  add("stop", o.require_stop === true, 'el stop es obligatorio: "require_stop": true');
  for (const p of PERMISOS) add(`permiso-${p}`, permisos[p] === false, `"permisos.${p}" debe ser false`);
  add("moneda", cuenta.moneda === "USD", 'la cuenta va en USD: "cuenta.moneda": "USD"');
  add("capital", esNumero(cuenta.capital) && cuenta.capital > 0, '"cuenta.capital" debe ser un número mayor que 0, sin comillas ni comas (10000, no "10,000")');
  add("destino", DESTINOS.has(cuenta.destino), '"cuenta.destino" debe ser cuaderno, alpaca o mcp');
  for (const k of Object.keys(TECHOS)) {
    const v = riesgo[k];
    const ok = esNumero(v) && v > 0;
    add(`numero-${k}`, ok, `"riesgo.${k}" debe ser un número mayor que 0`);
    if (ok) add(`techo-${k}`, acepta || v <= TECHOS[k], `"riesgo.${k}" = ${v} pasa el techo de ${TECHOS[k]} (solo tú puedes saltarlo con "acepto_techos": true)`);
  }
  if (esNumero(riesgo.por_dia_pct) && esNumero(riesgo.por_operacion_pct)) {
    add("dia-vs-operacion", riesgo.por_dia_pct >= riesgo.por_operacion_pct, "la pérdida máxima del día no puede ser menor que el riesgo de una operación");
  }
  add("operaciones-enteras", Number.isInteger(riesgo.operaciones_por_dia), '"riesgo.operaciones_por_dia" debe ser un número entero');
  add("r-minimo", esNumero(riesgo.r_minimo) && riesgo.r_minimo >= 1, '"riesgo.r_minimo" debe ser 1 o más (con menos, cada acierto gana menos de lo que cuesta un error)');
  const desde = horario.entradas_desde;
  const hasta = horario.entradas_hasta;
  add("ventana", hhmm(desde) && hhmm(hasta) && desde < hasta && desde >= APERTURA && hasta <= CIERRE, `la ventana de entradas debe ser HH:MM, de menor a mayor, dentro de ${APERTURA}-${CIERRE} NY`);
  add("zona", zonaValida(horario.zona_persona), '"horario.zona_persona" debe ser una zona IANA válida, como America/Bogota');
  if (o.paper === true) {
    add("real-apagado", !o.real || o.real.confirmado_por_la_persona_el == null, 'en papel, "real.confirmado_por_la_persona_el" va en null');
  }

  const derivados = {};
  if (esNumero(cuenta.capital) && esNumero(riesgo.por_operacion_pct)) derivados.riesgo_usd = centavos((cuenta.capital * riesgo.por_operacion_pct) / 100);
  if (esNumero(cuenta.capital) && esNumero(riesgo.por_dia_pct)) derivados.perdida_dia_usd = centavos((cuenta.capital * riesgo.por_dia_pct) / 100);
  if (esNumero(cuenta.capital) && esNumero(riesgo.posicion_max_pct)) derivados.posicion_max_usd = centavos((cuenta.capital * riesgo.posicion_max_pct) / 100);

  if (claude !== null) {
    const pares = [
      ["claude-riesgo", /Riesgo por operación:\s*([\d.,]+)\s*%\s*=\s*([\d.,]+)\s*USD/i, riesgo.por_operacion_pct, derivados.riesgo_usd],
      ["claude-perdida-dia", /Pérdida máxima del día:\s*([\d.,]+)\s*%\s*=\s*([\d.,]+)\s*USD/i, riesgo.por_dia_pct, derivados.perdida_dia_usd],
    ];
    for (const [id, re, pct, usd] of pares) {
      const m = claude.match(re);
      if (!m) {
        add(id, false, "CLAUDE.md no trae la línea de «Límites duros» con porcentaje y dinero");
        continue;
      }
      const ok = numeroDeTexto(m[1]) === pct && usd !== undefined && Math.abs(numeroDeTexto(m[2]) - usd) <= TOLERANCIA_USD;
      add(id, ok, `CLAUDE.md dice ${m[1]} % = ${m[2]} USD; con limites.json debe ser ${pct} % = ${usd?.toFixed(2)} USD`);
    }
  }
  return { pasa: r.every((x) => x.pasa), revisiones: r, derivados };
}

function main(argv) {
  const ops = { proyecto: process.cwd(), json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      process.stdout.write(AYUDA);
      return 0;
    } else if (a === "--json") ops.json = true;
    else if (a === "--proyecto") {
      if (!argv[i + 1]) return usoMal("--proyecto necesita una carpeta");
      ops.proyecto = argv[++i];
    } else return usoMal(`no conozco la opción «${a}»`);
  }
  const ruta = path.join(ops.proyecto, "memoria", "limites.json");
  if (!fs.existsSync(ruta)) return usoMal(`no encuentro ${ruta}. ¿Ya instalaste tu agente con empezar?`);
  let lim;
  try {
    lim = JSON.parse(fs.readFileSync(ruta, "utf8"));
  } catch (e) {
    const res = { pasa: false, revisiones: [{ id: "json", pasa: false, motivo: `memoria/limites.json no es JSON válido: ${e.message}` }], derivados: {} };
    return reportar(res, ops);
  }
  const rutaClaude = path.join(ops.proyecto, "CLAUDE.md");
  const claude = fs.existsSync(rutaClaude) ? fs.readFileSync(rutaClaude, "utf8") : null;
  return reportar(revisar(lim, claude), ops);
}

function reportar(res, ops) {
  if (ops.json) process.stdout.write(JSON.stringify(res, null, 2) + "\n");
  else {
    const fallan = res.revisiones.filter((x) => !x.pasa);
    process.stdout.write(res.pasa ? `PASA · ${res.revisiones.length} revisiones de memoria/limites.json\n` : `NO PASA · ${fallan.length} de ${res.revisiones.length}\n`);
    for (const f of fallan) process.stdout.write(`  - ${f.id}: ${f.motivo}\n`);
    const d = res.derivados;
    if (d.riesgo_usd !== undefined) process.stdout.write(`Arriesgas ${d.riesgo_usd.toFixed(2)} USD por operación; paras el día al perder ${d.perdida_dia_usd?.toFixed(2) ?? "s/d"} USD; posición máxima ${d.posicion_max_usd?.toFixed(2) ?? "s/d"} USD.\n`);
  }
  return res.pasa ? 0 : 1;
}

function usoMal(msg) {
  process.stderr.write(`Error de uso: ${msg}\nAyuda: node revisar-limites.mjs --help\n`);
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
