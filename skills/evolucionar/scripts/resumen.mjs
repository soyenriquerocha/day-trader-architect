#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// resumen.mjs — resume tus operaciones cerradas para la skill evolucionar: R por setup, tramo horario, día de la
// semana y veredicto del simulador; peor racha; desviaciones del plan; y qué patrones se sostienen con la evidencia.
// Solo lee. No manda órdenes ni llama a ningún broker. Esto no es asesoría financiera: describe el pasado.
// Salida: 0 hay resumen · 1 no hay operaciones cerradas · 2 error de uso.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Menos de 10 operaciones cerradas: no hay patrón, solo qué medir. Una operación suelta lleva mucho azar de un día;
// con menos de 10, una sola racha decide todo.
export const MIN_OPERACIONES = 10;
// Bandas de confianza: 10-24 baja, 25-59 media, 60 o más alta. 25 es cuando el promedio deja de moverse más de un
// cuarto de R al sumar una operación típica; 60 son unas seis semanas de práctica a dos operaciones por día.
export const BANDAS = [
  { desde: 60, confianza: "alta" },
  { desde: 25, confianza: "media" },
  { desde: MIN_OPERACIONES, confianza: "baja" },
];
// Un patrón cuenta si el R promedio de un grupo se separa del resto en 0.25R o más: con objetivos típicos de 1.3R a
// 2R, un cuarto de R por operación separa un plan que se paga sus costos de uno que no.
export const DIFERENCIA_R = 0.25;
// Y cada lado de la comparación necesita al menos 5 operaciones: con menos, una sola mueve el promedio más que 0.25R.
export const MIN_GRUPO = 5;
// Cortes de la hora de entrada (Nueva York): la primera hora tras el rango inicial, la segunda, y el resto del día.
const CORTES_HORA = ["10:30", "11:30"];
// Minutos de pausa tras dos pérdidas seguidas, si limites.json no dice otra cosa (el mismo valor por defecto de la
// plantilla: corta la revancha).
const PAUSA_POR_DEFECTO = { perdidas_seguidas: 2, minutos: 30 };
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const AYUDA = `resumen.mjs — resume tus operaciones cerradas (skill evolucionar)

Uso:
  node resumen.mjs [--proyecto <carpeta>] [--csv <archivo>] [--desde AAAA-MM-DD] [--json]

De dónde lee:
  - <proyecto>/trabajo/estado/operaciones.jsonl (lo escribe la skill ticket), y
  - --csv <archivo>: un historial que exportaste de tu broker, con columnas
    fecha,simbolo,cantidad,entrada,salida,stop (opcionales: setup,hora). R = (salida − entrada) ÷ (entrada − stop).

Qué da: por setup, tramo horario, día de la semana y veredicto del simulador: operaciones, % de aciertos, R promedio,
R total y peor racha; desviaciones del plan; y patrones (diferencia ≥ ${DIFERENCIA_R}R con ${MIN_GRUPO}+ operaciones por lado).
Con menos de ${MIN_OPERACIONES} operaciones cerradas no saca patrones.
Salida: 0 hay resumen · 1 no hay operaciones cerradas · 2 error de uso.
`;

const redondear = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

/** Hora y día de la semana en Nueva York de un instante ISO. */
export function enNY(ts) {
  const f = new Date(ts);
  if (Number.isNaN(f.getTime())) return null;
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" })
      .formatToParts(f)
      .map((p) => [p.type, p.value]),
  );
  const hora = `${partes.hour === "24" ? "00" : partes.hour}:${partes.minute}`;
  const fecha = `${partes.year}-${partes.month}-${partes.day}`;
  const dia = DIAS[new Date(`${fecha}T12:00:00Z`).getUTCDay()];
  return { fecha, hora, dia };
}

export function tramo(hora) {
  if (!hora) return "s/d";
  if (hora < CORTES_HORA[0]) return `antes de ${CORTES_HORA[0]}`;
  if (hora < CORTES_HORA[1]) return `${CORTES_HORA[0]}-${CORTES_HORA[1]}`;
  return `después de ${CORTES_HORA[1]}`;
}

export function confianza(n) {
  const b = BANDAS.find((x) => n >= x.desde);
  return b ? b.confianza : "sin patrón";
}

/** Peor racha de pérdidas seguidas (en orden de tiempo). */
export function peorRacha(rs) {
  let peor = 0;
  let actual = 0;
  for (const r of rs) {
    actual = r < 0 ? actual + 1 : 0;
    peor = Math.max(peor, actual);
  }
  return peor;
}

export function estadisticas(ops) {
  const rs = ops.map((o) => o.r);
  const n = rs.length;
  const ganadas = rs.filter((r) => r > 0).length;
  const total = rs.reduce((a, b) => a + b, 0);
  return {
    operaciones: n,
    aciertos_pct: n ? redondear((ganadas / n) * 100, 1) : 0,
    r_promedio: n ? redondear(total / n) : 0,
    r_total: redondear(total),
    peor_racha: peorRacha(rs),
  };
}

/** Une los eventos de operaciones.jsonl en operaciones cerradas con lo que hace falta para comparar. */
export function desdeJsonl(lineas) {
  const enviadas = new Map();
  const cerradas = [];
  for (const l of lineas) {
    if (!l || typeof l !== "object") continue;
    if (l.que === "enviada" || l.que === "llena") {
      if (!enviadas.has(l.huella) || l.que === "enviada") enviadas.set(l.huella, l);
    } else if (l.que === "cerrada" && typeof l.r === "number" && Number.isFinite(l.r)) {
      const ini = enviadas.get(l.huella) || {};
      cerradas.push({
        ts_entrada: ini.ts || l.ts,
        ts: l.ts,
        simbolo: l.simbolo,
        setup: l.setup || ini.setup || "s/d",
        veredicto_sim: l.veredicto_sim || ini.veredicto_sim || "s/d",
        r: l.r,
        stop_inicial: ini.stop,
        stop_final: l.stop,
        cantidad_inicial: ini.cantidad,
        cantidad_final: l.cantidad,
        modo: l.modo || ini.modo || "papel",
        fuente: "operaciones.jsonl",
      });
    }
  }
  return cerradas;
}

/**
 * Lee un CSV exportado (separado por comas, primera fila con encabezados). Devuelve las operaciones; las filas que no
 * se pudieron usar quedan en `.ignoradas` del arreglo ({ fila, motivo }), con la fila contada como en el archivo.
 */
export function desdeCsv(texto) {
  const filas = texto.split(/\r?\n/).map((l, k) => ({ l, n: k + 1 })).filter((x) => x.l.trim());
  const ops = [];
  ops.ignoradas = [];
  if (!filas.length) return ops;
  const cab = filas[0].l.split(",").map((c) => c.trim().toLowerCase());
  const i = (n) => cab.indexOf(n);
  for (const n of ["fecha", "simbolo", "entrada", "salida", "stop"]) if (i(n) < 0) throw Object.assign(new Error(`al CSV le falta la columna «${n}»`), { codigo: 2 });
  for (const { l: f, n: fila } of filas.slice(1)) {
    const c = f.split(",").map((x) => x.trim());
    // Celda vacía cuenta como falta (Number("") sería 0 y daría un R inventado).
    const num = (k) => (c[i(k)] === undefined || c[i(k)] === "" ? NaN : Number(c[i(k)]));
    const entrada = num("entrada");
    const salida = num("salida");
    const stop = num("stop");
    const malos = [["entrada", entrada], ["salida", salida], ["stop", stop]].filter(([, v]) => !Number.isFinite(v)).map(([k]) => `${k} «${c[i(k)] ?? ""}» no es un número`);
    if (malos.length) {
      ops.ignoradas.push({ fila, motivo: malos.join("; ") });
      continue;
    }
    if (entrada <= stop) {
      // Sin riesgo definido no hay R: aquí solo hay largos, el stop va debajo de la entrada.
      ops.ignoradas.push({ fila, motivo: `el stop (${stop}) no está debajo de la entrada (${entrada}): sin riesgo definido no hay R` });
      continue;
    }
    const hora = i("hora") >= 0 ? c[i("hora")] : "";
    const fecha = c[i("fecha")];
    ops.push({
      ts_entrada: null,
      fecha_csv: fecha,
      hora_csv: hora,
      simbolo: c[i("simbolo")],
      setup: (i("setup") >= 0 && c[i("setup")]) || "s/d",
      veredicto_sim: "s/d",
      r: redondear((salida - entrada) / (entrada - stop)),
      cantidad_inicial: i("cantidad") >= 0 ? Number(c[i("cantidad")]) : undefined,
      modo: "s/d",
      fuente: "csv",
    });
  }
  return ops;
}

/** Calcula el resumen completo a partir de operaciones cerradas y los límites (opcionales). */
export function resumir(ops, limites = null) {
  const horario = (limites && limites.horario) || {};
  const pausa = (limites && limites.riesgo && limites.riesgo.pausa_tras_racha) || PAUSA_POR_DEFECTO;
  const enriquecidas = ops
    .map((o) => {
      const ny = o.ts_entrada ? enNY(o.ts_entrada) : null;
      const fecha = ny ? ny.fecha : o.fecha_csv || "s/d";
      const hora = ny ? ny.hora : o.hora_csv || "";
      const dia = ny ? ny.dia : /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? DIAS[new Date(`${fecha}T12:00:00Z`).getUTCDay()] : "s/d";
      return { ...o, fecha, hora, dia, tramo: tramo(hora) };
    })
    .sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`));

  // Desviaciones del plan.
  const desv = { fuera_de_ventana: 0, stop_movido_en_contra: 0, tamano_distinto: 0, durante_la_pausa: 0 };
  const porDia = new Map();
  for (const o of enriquecidas) {
    if (o.hora && horario.entradas_desde && horario.entradas_hasta && (o.hora < horario.entradas_desde || o.hora > horario.entradas_hasta)) desv.fuera_de_ventana++;
    if (typeof o.stop_inicial === "number" && typeof o.stop_final === "number" && o.stop_final < o.stop_inicial) desv.stop_movido_en_contra++;
    if (typeof o.cantidad_inicial === "number" && typeof o.cantidad_final === "number" && o.cantidad_final !== o.cantidad_inicial) desv.tamano_distinto++;
    if (!porDia.has(o.fecha)) porDia.set(o.fecha, []);
    porDia.get(o.fecha).push(o);
  }
  for (const delDia of porDia.values()) {
    let seguidas = 0;
    let finDeRacha = null;
    for (const o of delDia) {
      if (finDeRacha && o.ts_entrada && new Date(o.ts_entrada) - finDeRacha < pausa.minutos * 60000) desv.durante_la_pausa++;
      seguidas = o.r < 0 ? seguidas + 1 : 0;
      if (seguidas >= pausa.perdidas_seguidas && o.ts) finDeRacha = new Date(o.ts);
    }
  }

  const n = enriquecidas.length;
  const general = estadisticas(enriquecidas);
  const ejes = { setup: "setup", tramo: "tramo", dia: "dia", veredicto_sim: "veredicto_sim" };
  const grupos = {};
  const patrones = [];
  for (const [eje, campo] of Object.entries(ejes)) {
    const mapa = new Map();
    for (const o of enriquecidas) {
      const k = o[campo] || "s/d";
      if (!mapa.has(k)) mapa.set(k, []);
      mapa.get(k).push(o);
    }
    grupos[eje] = [...mapa].map(([valor, lista]) => ({ valor, ...estadisticas(lista) })).sort((a, b) => b.operaciones - a.operaciones);
    if (n < MIN_OPERACIONES) continue;
    for (const [valor, lista] of mapa) {
      const resto = enriquecidas.filter((o) => (o[campo] || "s/d") !== valor);
      if (valor === "s/d" || lista.length < MIN_GRUPO || resto.length < MIN_GRUPO) continue;
      const a = estadisticas(lista).r_promedio;
      const b = estadisticas(resto).r_promedio;
      const dif = redondear(a - b);
      if (Math.abs(dif) >= DIFERENCIA_R) {
        patrones.push({ eje, valor, operaciones: lista.length, r_promedio: a, r_promedio_resto: b, diferencia_r: dif, sentido: dif > 0 ? "funciona" : "no funciona" });
      }
    }
  }

  // Simulado contra ocurrido: con qué frecuencia el veredicto del simulador coincidió con el signo del resultado.
  const conVeredicto = enriquecidas.filter((o) => o.veredicto_sim === "a-favor" || o.veredicto_sim === "en-contra");
  const coinciden = conVeredicto.filter((o) => (o.veredicto_sim === "a-favor") === o.r > 0).length;

  return {
    v: 1,
    hecho_el: new Date().toISOString(),
    fuentes: [...new Set(enriquecidas.map((o) => o.fuente))],
    desde: enriquecidas[0]?.fecha ?? null,
    hasta: enriquecidas[n - 1]?.fecha ?? null,
    general,
    confianza: confianza(n),
    hay_patrones: n >= MIN_OPERACIONES,
    grupos,
    patrones,
    simulado_vs_ocurrido: { con_veredicto: conVeredicto.length, coinciden },
    desviaciones: desv,
    aviso: "Esto no es asesoría financiera: describe tus operaciones pasadas, no predice las próximas.",
  };
}

function leerJsonl(ruta) {
  if (!fs.existsSync(ruta)) return [];
  return fs
    .readFileSync(ruta, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    });
}

function main(argv) {
  const ops = { proyecto: process.cwd(), csv: null, desde: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const valor = () => {
      if (!argv[i + 1]) throw Object.assign(new Error(`${a} necesita un valor`), { codigo: 2 });
      return argv[++i];
    };
    if (a === "--help" || a === "-h") {
      process.stdout.write(AYUDA);
      return 0;
    } else if (a === "--json") ops.json = true;
    else if (a === "--proyecto") ops.proyecto = valor();
    else if (a === "--csv") ops.csv = valor();
    else if (a === "--desde") {
      ops.desde = valor();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ops.desde)) throw Object.assign(new Error("--desde va como AAAA-MM-DD"), { codigo: 2 });
    } else throw Object.assign(new Error(`no conozco la opción «${a}»`), { codigo: 2 });
  }
  let cerradas = desdeJsonl(leerJsonl(path.join(ops.proyecto, "trabajo", "estado", "operaciones.jsonl")));
  let ignoradas = [];
  if (ops.csv) {
    if (!fs.existsSync(ops.csv)) throw Object.assign(new Error(`no encuentro ${ops.csv}`), { codigo: 2 });
    const delCsv = desdeCsv(fs.readFileSync(ops.csv, "utf8"));
    ignoradas = delCsv.ignoradas;
    cerradas = cerradas.concat(delCsv);
  }
  let limites = null;
  const rutaLim = path.join(ops.proyecto, "memoria", "limites.json");
  if (fs.existsSync(rutaLim)) {
    try {
      limites = JSON.parse(fs.readFileSync(rutaLim, "utf8"));
    } catch {
      limites = null;
    }
  }
  let res = resumir(cerradas, limites);
  if (ops.desde) res = resumir(cerradas.filter((o) => (o.ts_entrada ? enNY(o.ts_entrada)?.fecha : o.fecha_csv) >= ops.desde), limites);
  res.filas_ignoradas = ignoradas;
  if (ops.json) process.stdout.write(JSON.stringify(res, null, 2) + "\n");
  else imprimir(res);
  return res.general.operaciones ? 0 : 1;
}

function imprimir(res) {
  const g = res.general;
  const ign = res.filas_ignoradas || [];
  if (ign.length) {
    process.stdout.write(`Ignoré ${ign.length} fila(s) del CSV porque no tienen datos para medir el R:\n`);
    for (const x of ign) process.stdout.write(`  fila ${x.fila}: ${x.motivo}\n`);
    process.stdout.write("\n");
  }
  if (!g.operaciones) {
    process.stdout.write("No hay operaciones cerradas todavía. Registra algunas con la skill ticket o trae un CSV de tu broker.\n");
    return;
  }
  process.stdout.write(`${res.aviso}\n`);
  process.stdout.write(`${g.operaciones} operaciones (${res.desde} a ${res.hasta}; ${res.fuentes.join(", ")}) · aciertos ${g.aciertos_pct} % · R promedio ${g.r_promedio} · R total ${g.r_total} · peor racha ${g.peor_racha} · confianza: ${res.confianza}\n`);
  for (const [eje, lista] of Object.entries(res.grupos)) {
    process.stdout.write(`\nPor ${eje}:\n`);
    for (const x of lista) process.stdout.write(`  ${x.valor}: ${x.operaciones} ops · ${x.aciertos_pct} % · R prom ${x.r_promedio} · R total ${x.r_total}\n`);
  }
  const d = res.desviaciones;
  process.stdout.write(`\nDesviaciones: fuera de ventana ${d.fuera_de_ventana} · stop movido en contra ${d.stop_movido_en_contra} · tamaño distinto ${d.tamano_distinto} · durante la pausa ${d.durante_la_pausa}\n`);
  if (!res.hay_patrones) process.stdout.write(`Con menos de ${MIN_OPERACIONES} operaciones no hay patrones: solo qué medir.\n`);
  else if (!res.patrones.length) process.stdout.write("Ningún grupo se separa lo suficiente del resto todavía.\n");
  else for (const p of res.patrones) process.stdout.write(`Patrón (${p.sentido}): ${p.eje} = ${p.valor} · ${p.operaciones} ops · ${p.diferencia_r > 0 ? "+" : ""}${p.diferencia_r}R contra el resto\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`Error de uso: ${e.message}\nAyuda: node resumen.mjs --help\n`);
    process.exitCode = e.codigo || 2;
  }
}
