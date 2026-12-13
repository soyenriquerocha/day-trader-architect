#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// instalar.mjs — escribe en el proyecto de la persona la carpeta de su agente, a partir de plantilla-agente/ y de las
// respuestas de la entrevista. Sin --si solo muestra el plan. Nunca pisa lo que ya hay en memoria/ ni en trabajo/,
// nunca escribe dentro del plugin ni en tu carpeta personal, y nunca escribe a través de un enlace simbólico.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TECHOS } from "./revisar-limites.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
// skills/empezar/scripts → raíz del plugin (tres carpetas arriba).
export const PLUGIN = path.resolve(AQUI, "..", "..", "..");

// Carpetas de la persona: lo que ya existe ahí es suyo y no se pisa jamás. Solo se crean los archivos que faltan.
const INTOCABLES = ["memoria", "trabajo"];
// Se combinan línea a línea (se agregan las que faltan) en vez de pisarse: son listas que la persona suele ampliar.
const COMBINAR = new Set([".gitignore", "env.example"]);
// ESTADO.md es la libreta del proyecto: se crea si falta; si existe, solo se le agrega una línea en «Qué se hizo».
const ESTADO = "ESTADO.md";
const IGNORAR = new Set([".DS_Store", "Thumbs.db"]);
// Un campo es «MAYÚSCULAS_CON_GUION_BAJO». Las comillas «así» en minúsculas son texto normal y no se tocan.
const CAMPO = /«([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9_]*)»/g;
// Valor seguro para usar como nombre de archivo o carpeta (un campo dentro de una ruta de la plantilla).
const NOMBRE_SEGURO = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u;
// Patrones de llaves reales. Son los prefijos públicos y documentados de cada proveedor; el largo mínimo evita
// confundir un texto corto como «sk-1» con una llave. Si alguno aparece en las respuestas, el instalador se niega:
// las llaves van en .env, nunca en respuestas.json ni en .mcp.json.
const SECRETOS = [
  /sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/, // Anthropic / OpenAI
  /(?:sk|rk)_live_[A-Za-z0-9]{16,}/, // Stripe
  /gh[pousr]_[A-Za-z0-9]{30,}/, // GitHub
  /xox[abprs]-[A-Za-z0-9-]{10,}/, // Slack
  /AKIA[0-9A-Z]{16}/, // AWS
  /AIza[0-9A-Za-z_-]{30,}/, // Google
  /EAA[A-Za-z0-9]{60,}/, // Meta (tokens de acceso de Graph)
  /eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\./, // JWT
  // Alpaca: el ID de la llave empieza con PK (papel), AK (real) o CK y sigue con 16 o más mayúsculas y dígitos.
  /\b(?:PK|AK|CK)[A-Z0-9]{16,}\b/,
  // Secreto de Alpaca: 40 caracteres base62 sueltos. Pedimos que mezcle minúsculas, mayúsculas y dígitos para no
  // confundirlo con un hash hexadecimal (solo minúsculas y dígitos) ni con una palabra larga.
  /\b(?=[A-Za-z0-9]*[a-z])(?=[A-Za-z0-9]*[A-Z])(?=[A-Za-z0-9]*[0-9])[A-Za-z0-9]{40}\b/,
];
// Un valor de env/headers en .mcp.json debe traer al menos una referencia ${VARIABLE}.
const REFERENCIA = /\$\{[A-Z_][A-Z0-9_]*(?::-[^}]*)?\}/;
const TIPOS_MCP = new Set(["stdio", "http", "sse"]);

const AYUDA = `instalar.mjs — escribe la carpeta de tu agente en tu proyecto

Uso:
  node instalar.mjs --plantilla <dir> --destino <proyecto> --datos <respuestas.json>        muestra el plan (no escribe)
  node instalar.mjs --plantilla <dir> --destino <proyecto> --datos <respuestas.json> --si   escribe
  Opciones: --json (salida en JSON) · --help

Qué hace:
  - Copia cada archivo de --plantilla a --destino y rellena los campos «CAMPO» con los valores de --datos.
    Texto, número o sí/no se pegan tal cual; una lista se escribe como renglones «- …». «FECHA» se llena sola con hoy.
  - Lo que ya existe en memoria/ y trabajo/ no se toca nunca. Otros archivos distintos se pisan, pero antes se
    guarda una copia en .respaldo/<fecha-hora>/.
  - .gitignore y env.example se combinan: solo se agregan los renglones que faltan.
  - ESTADO.md se crea si falta; si ya existe, solo se le agrega una línea en «## Qué se hizo».
  - Si --datos trae «mcpServers», escribe .mcp.json (cada servidor con "type" explícito y llaves como \${VAR}) y
    agrega esas variables vacías a env.example.

Se niega (salida 1) si: --destino es la carpeta del plugin o está dentro, es tu carpeta personal ($HOME), está en
~/.claude, hay un enlace simbólico en el camino, las respuestas traen algo que parece una llave, o con --si falta
algún campo.
Salida: 0 bien · 1 no pasa (se negó o faltan campos) · 2 error de uso.
`;

// ───────────────────────── utilidades de rutas ─────────────────────────

const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
};

/** Ruta real aunque todavía no exista (resuelve el padre más cercano que sí existe). */
export function realDeDestino(p) {
  const abs = path.resolve(p);
  if (fs.existsSync(abs)) return real(abs);
  const padre = path.dirname(abs);
  return padre === abs ? abs : path.join(realDeDestino(padre), path.basename(abs));
}

export function dentroDe(hijo, padre) {
  const rel = path.relative(padre, hijo);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

const esEnlace = (p) => {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

const hoyISO = () => new Date().toISOString().slice(0, 10);
// Carpetas del sistema: escribir ahí rompe la computadora o pide permisos de administrador. Se comparan con la ruta
// real (en macOS /etc es /private/etc). No incluye /var ni /private enteros: ahí vive la carpeta temporal.
const SISTEMA = ["/etc", "/private/etc", "/usr", "/bin", "/sbin", "/System", "/Library", "/Applications", "/opt", "/dev", "/proc", "/sys", "/boot", "C:\\Windows", "C:\\Program Files"];
const sello = () => new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

/** ¿Por qué no se puede instalar aquí? Devuelve el motivo en español, o null si se puede. */
export function motivoParaNegarse(destino, { plugin = PLUGIN, plantilla, home = os.homedir() } = {}) {
  const d = realDeDestino(destino);
  const casa = real(home);
  if (dentroDe(d, real(plugin))) {
    return `No instalo dentro de la carpeta del plugin (${plugin}): ahí se borraría en cada actualización. Abre la carpeta de tu proyecto y repite.`;
  }
  if (plantilla && dentroDe(d, real(plantilla))) return "No instalo dentro de la plantilla misma.";
  if (d === casa) return `No instalo en tu carpeta personal (${home}): crea una carpeta para tu proyecto y repite ahí.`;
  if (d === path.parse(d).root) return "No instalo en la raíz del disco: crea una carpeta para tu proyecto.";
  if (d !== casa && dentroDe(casa, d)) return `No instalo en ${d}: contiene tu carpeta personal. Usa la carpeta de tu proyecto.`;
  if (SISTEMA.some((x) => dentroDe(d, x))) return `No instalo en una carpeta del sistema (${d}). Usa la carpeta de tu proyecto.`;
  if (dentroDe(d, path.join(casa, ".claude"))) return "No instalo en ~/.claude: lo tuyo vive en la carpeta de tu proyecto.";
  if (fs.existsSync(d) && !fs.statSync(d).isDirectory()) return `${destino} es un archivo, no una carpeta.`;
  return null;
}

// ───────────────────────── rellenar campos ─────────────────────────

/** Convierte un valor de respuestas.json en texto. Devuelve undefined si falta. */
export function formatear(valor) {
  if (valor === null || valor === undefined) return undefined;
  if (Array.isArray(valor)) return valor.map((x) => `- ${String(x)}`).join("\n");
  if (typeof valor === "object") throw usoMal("un campo debe ser texto, número, sí/no o lista; no un objeto");
  return String(valor);
}

/** Campos «X» que aparecen en un texto. */
export function camposEn(texto) {
  return [...new Set([...texto.matchAll(CAMPO)].map((m) => m[1]))];
}

/** Rellena los «CAMPO» de un texto. Los que no tienen valor se dejan como están y se devuelven en `faltan`. */
export function rellenar(texto, datos) {
  const faltan = new Set();
  const salida = texto.replace(CAMPO, (todo, nombre) => {
    const v = formatear(datos[nombre]);
    if (v === undefined) {
      faltan.add(nombre);
      return todo;
    }
    return v;
  });
  return { texto: salida, faltan: [...faltan] };
}

function usoMal(msg) {
  return Object.assign(new Error(msg), { codigo: 2 });
}
function noPasa(msg) {
  return Object.assign(new Error(msg), { codigo: 1 });
}

/** Rutas del objeto (a.b.c) cuyos textos parecen llaves reales. */
export function buscarSecretos(obj, ruta = "") {
  const hallazgos = [];
  if (typeof obj === "string") {
    if (SECRETOS.some((re) => re.test(obj))) hallazgos.push(ruta || "(raíz)");
  } else if (Array.isArray(obj)) {
    obj.forEach((x, i) => hallazgos.push(...buscarSecretos(x, `${ruta}[${i}]`)));
  } else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) hallazgos.push(...buscarSecretos(v, ruta ? `${ruta}.${k}` : k));
  }
  return hallazgos;
}

/** Revisa los servidores MCP: tipo explícito y llaves solo como ${VAR}. Devuelve { problemas, variables }. */
export function revisarMcp(servidores) {
  const problemas = [];
  const variables = new Map(); // VAR → servidor
  if (!servidores || typeof servidores !== "object" || Array.isArray(servidores)) {
    return { problemas: ["mcpServers debe ser un objeto { nombre: { type, … } }"], variables };
  }
  for (const [nombre, s] of Object.entries(servidores)) {
    if (!s || typeof s !== "object") {
      problemas.push(`${nombre}: debe ser un objeto`);
      continue;
    }
    if (!TIPOS_MCP.has(s.type)) problemas.push(`${nombre}: falta "type" explícito (stdio, http o sse)`);
    if (s.type === "stdio" && !s.command) problemas.push(`${nombre}: un servidor stdio necesita "command"`);
    if ((s.type === "http" || s.type === "sse") && !/^https:\/\//.test(s.url || "")) {
      problemas.push(`${nombre}: un servidor ${s.type} necesita "url" con https://`);
    }
    for (const grupo of ["env", "headers"]) {
      for (const [k, v] of Object.entries(s[grupo] || {})) {
        if (typeof v !== "string" || !REFERENCIA.test(v)) {
          problemas.push(`${nombre}.${grupo}.${k}: escribe la llave como \${VARIABLE}, nunca el valor`);
        }
      }
    }
    for (const m of JSON.stringify(s).matchAll(/\$\{([A-Z_][A-Z0-9_]*)/g)) if (!variables.has(m[1])) variables.set(m[1], nombre);
  }
  return { problemas, variables };
}

// ───────────────────────── plantilla → plan ─────────────────────────

function archivosDe(dir, base = "") {
  const salida = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORAR.has(e.name) || e.isSymbolicLink()) continue;
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) salida.push(...archivosDe(path.join(dir, e.name), rel));
    else if (e.isFile()) salida.push(rel);
  }
  return salida.sort();
}

const esBinario = (buf) => buf.subarray(0, 8000).includes(0);

/** Ruta de destino de un archivo de la plantilla: rellena los campos del nombre y comprueba que sea seguro. */
function rutaDestino(rel, datos, faltan) {
  const partes = rel.split("/").map((parte) => {
    const r = rellenar(parte, datos);
    r.faltan.forEach((f) => faltan.add(f));
    for (const nombre of camposEn(parte)) {
      const v = formatear(datos[nombre]);
      if (v !== undefined && (!NOMBRE_SEGURO.test(v) || v === "." || v === "..")) {
        throw noPasa(`El campo «${nombre}» se usa en un nombre de archivo y «${v}» no sirve: solo letras, números, punto, guion y guion bajo.`);
      }
    }
    return r.texto;
  });
  return partes.join("/");
}

const esIntocable = (rel) => INTOCABLES.some((c) => rel === c || rel.startsWith(`${c}/`));

/** Bloques «comentarios + renglón» de un archivo de lista; clave para comparar (env: lo de antes del =). */
function bloques(texto, archivo) {
  const clave = (l) => (archivo === "env.example" ? l.split("=")[0].trim() : l.trim());
  const res = [];
  let comentarios = [];
  for (const linea of texto.split(/\r?\n/)) {
    const t = linea.trim();
    if (!t) {
      comentarios = [];
      continue;
    }
    if (t.startsWith("#")) {
      comentarios.push(linea);
      continue;
    }
    res.push({ clave: clave(linea), lineas: [...comentarios, linea] });
    comentarios = [];
  }
  return res;
}

/** Lo que hay que agregar a un archivo de lista existente para que tenga todos los renglones de la plantilla. */
export function lineasQueFaltan(existente, nuevo, archivo) {
  const ya = new Set(bloques(existente, archivo).map((b) => b.clave));
  return bloques(nuevo, archivo)
    .filter((b) => !ya.has(b.clave))
    .flatMap((b) => b.lineas);
}

// memoria/limites.json nunca se reescribe al reinstalar (memoria/ es de la persona) y la guardia niega editarlo: si
// sale roto de la instalación, arreglarlo cuesta un Write completo con aprobación. Por eso se revisa antes de escribir.
const LIMITES = "memoria/limites.json";
// Los seis números que salen de la entrevista. Cada uno tiene que ser un número de verdad (no «10,000» ni «0.5 %»).
const NUMEROS_LIMITES = [
  ["cuenta", "capital"],
  ["riesgo", "por_operacion_pct"],
  ["riesgo", "por_dia_pct"],
  ["riesgo", "posicion_max_pct"],
  ["riesgo", "r_minimo"],
  ["riesgo", "operaciones_por_dia"],
];

/** Se niega (salida 1) si el limites.json ya rellenado no es JSON válido o si alguno de los seis números no lo es. */
export function revisarLimitesRellenos(texto) {
  let l;
  try {
    l = JSON.parse(texto);
  } catch (e) {
    throw noPasa(`${LIMITES} no saldría como JSON válido (${e.message}). Revisa los números de las respuestas: van sin comas de miles ni signos, por ejemplo 10000 y 0.5. No escribí nada.`);
  }
  const malos = NUMEROS_LIMITES.filter(([a, b]) => typeof l?.[a]?.[b] !== "number" || !Number.isFinite(l[a][b]) || l[a][b] <= 0);
  if (malos.length) {
    throw noPasa(`En ${LIMITES} estos valores no son números mayores que cero: ${malos.map(([a, b]) => `${a}.${b}`).join(", ")}. Van sin comillas, sin comas de miles ni «%». No escribí nada.`);
  }
  // Los mismos techos y el mismo entero que revisa revisar-limites.mjs: mejor frenar aquí que instalar algo que el paso
  // siguiente rechaza y que ya no se reescribe al reinstalar (memoria/ es intocable).
  const problemas = [];
  if (l.acepto_techos !== true) {
    for (const [k, techo] of Object.entries(TECHOS)) {
      if (l.riesgo[k] > techo) problemas.push(`riesgo.${k} = ${l.riesgo[k]} pasa el techo de ${techo}`);
    }
  }
  if (!Number.isInteger(l.riesgo.operaciones_por_dia)) problemas.push(`riesgo.operaciones_por_dia = ${l.riesgo.operaciones_por_dia} tiene que ser un número entero`);
  if (problemas.length) {
    throw noPasa(`En ${LIMITES}: ${problemas.join("; ")}. Corrige la respuesta y repite. No escribí nada.`);
  }
}

/**
 * Calcula qué haría la instalación. No escribe nada.
 * Devuelve: archivos (rel, accion, contenido), faltan (campos sin valor), enlaces (simbólicos en el camino), mcp.
 */
export function planear({ plantilla, destino, datos, hoy = hoyISO() }) {
  const valores = { FECHA: hoy, ...datos };
  const secretos = buscarSecretos(datos);
  if (secretos.length) {
    throw noPasa(`Las respuestas traen algo que parece una llave (${secretos.join(", ")}). Las llaves van en .env, nunca en respuestas.json. Bórrala de ahí y cámbiala en su servicio.`);
  }
  const faltan = new Set();
  const archivos = [];
  let envExtra = "";
  let mcp = null;

  if (datos.mcpServers !== undefined) {
    const { problemas, variables } = revisarMcp(datos.mcpServers);
    if (problemas.length) throw noPasa(`.mcp.json no pasa:\n  - ${problemas.join("\n  - ")}`);
    mcp = { servidores: Object.keys(datos.mcpServers), variables: [...variables.keys()] };
    envExtra = [...variables].map(([v, s]) => `# Para el conector ${s}. Ver la guía de conectores.\n${v}=`).join("\n");
  }

  for (const rel of archivosDe(plantilla)) {
    const bruto = fs.readFileSync(path.join(plantilla, rel));
    const relDestino = rutaDestino(rel, valores, faltan);
    let contenido = bruto;
    if (!esBinario(bruto)) {
      const r = rellenar(bruto.toString("utf8"), valores);
      r.faltan.forEach((f) => faltan.add(f));
      let texto = r.texto;
      if (relDestino === "env.example" && envExtra) {
        // Las variables que la plantilla ya declara (con su comentario y, a veces, un valor seguro por defecto) no se
        // repiten: un renglón duplicado vacío taparía ese valor al cargar .env.
        const extra = lineasQueFaltan(texto, envExtra, "env.example").join("\n");
        if (extra) texto = `${texto.replace(/\s*$/, "")}\n\n${extra}\n`;
      }
      if (relDestino === LIMITES && r.faltan.length === 0) revisarLimitesRellenos(texto);
      contenido = Buffer.from(texto, "utf8");
    }
    archivos.push(decidir(destino, relDestino, contenido));
  }

  if (mcp) {
    const ruta = path.join(destino, ".mcp.json");
    let previo = {};
    if (fs.existsSync(ruta)) {
      try {
        previo = JSON.parse(fs.readFileSync(ruta, "utf8"));
      } catch {
        throw noPasa(".mcp.json ya existe y no es JSON válido: arréglalo o muévelo y repite.");
      }
    }
    const junto = { ...previo, mcpServers: { ...(previo.mcpServers || {}), ...datos.mcpServers } };
    archivos.push(decidir(destino, ".mcp.json", Buffer.from(JSON.stringify(junto, null, 2) + "\n")));
  }

  if (!archivos.some((a) => a.rel === ESTADO)) {
    const texto = `# Estado\nEstado: agente instalado el ${hoy}.\n\n## Qué se hizo\n\n## Qué sigue\n\n## Decisiones\n`;
    archivos.push(decidir(destino, ESTADO, Buffer.from(texto)));
  }

  const enlaces = enlacesEnElCamino(destino, archivos.map((a) => a.rel));
  return { archivos, faltan: [...faltan].sort(), enlaces, mcp, hoy };
}

function decidir(destino, rel, contenido) {
  const ruta = path.join(destino, ...rel.split("/"));
  const existe = fs.existsSync(ruta);
  const base = path.posix.basename(rel);
  if (rel === ESTADO) return { rel, accion: existe ? "anotar" : "crear", contenido };
  if (!existe) return { rel, accion: "crear", contenido };
  const actual = fs.readFileSync(ruta);
  if (actual.equals(contenido)) return { rel, accion: "igual" };
  if (esIntocable(rel)) return { rel, accion: "conservar" };
  if (COMBINAR.has(base) && rel === base) {
    const faltan = lineasQueFaltan(actual.toString("utf8"), contenido.toString("utf8"), base);
    return faltan.length ? { rel, accion: "combinar", lineas: faltan } : { rel, accion: "igual" };
  }
  return { rel, accion: "pisar", contenido };
}

/** Enlaces simbólicos por los que se escribiría (la carpeta destino, una intermedia o el archivo mismo). */
export function enlacesEnElCamino(destino, rels) {
  const vistos = new Set();
  const enlaces = [];
  const revisar = (p) => {
    if (vistos.has(p)) return;
    vistos.add(p);
    if (esEnlace(p)) enlaces.push(p);
  };
  revisar(path.resolve(destino));
  for (const rel of [...rels, ".respaldo"]) {
    const partes = rel.split("/");
    for (let i = 1; i <= partes.length; i++) revisar(path.join(path.resolve(destino), ...partes.slice(0, i)));
  }
  return enlaces;
}

// ───────────────────────── escribir ─────────────────────────

/** Agrega la línea de instalación en «## Qué se hizo» de ESTADO.md (o crea la sección si no está). */
export function anotarEstado(texto, linea) {
  const lineas = texto.replace(/\s*$/, "").split("\n");
  const i = lineas.findIndex((l) => /^##\s+Qu[ée] se hizo/i.test(l));
  if (i < 0) return `${lineas.join("\n")}\n\n## Qué se hizo\n${linea}\n`;
  // Si la sección ya tiene renglones «- …», la línea va al final de ellos; si está vacía, justo debajo del título.
  let j = i + 1;
  while (j < lineas.length && lineas[j].trim() === "") j++;
  if (j < lineas.length && lineas[j].startsWith("- ")) {
    while (j < lineas.length && lineas[j].startsWith("- ")) j++;
    lineas.splice(j, 0, linea);
  } else lineas.splice(i + 1, 0, linea);
  return lineas.join("\n") + "\n";
}

export function resumen(plan) {
  const cuenta = (a) => plan.archivos.filter((x) => x.accion === a).length;
  return {
    crear: cuenta("crear"),
    pisar: cuenta("pisar"),
    combinar: cuenta("combinar"),
    conservar: cuenta("conservar"),
    igual: cuenta("igual"),
  };
}

export function instalar({ plantilla, destino, datos, hoy }) {
  // La misma negativa que la línea de comandos, por si alguien llama a esta función directo.
  const motivo = motivoParaNegarse(destino, { plantilla });
  if (motivo) throw noPasa(motivo);
  const plan = planear({ plantilla, destino, datos, hoy });
  if (plan.enlaces.length) throw noPasa(`No escribo a través de enlaces simbólicos: ${plan.enlaces.join(", ")}`);
  if (plan.faltan.length) {
    throw noPasa(`Faltan campos en las respuestas: ${plan.faltan.map((f) => `«${f}»`).join(", ")}. No escribí nada.`);
  }
  const dest = path.resolve(destino);
  const respaldo = path.join(dest, ".respaldo", sello());
  fs.mkdirSync(dest, { recursive: true });
  for (const a of plan.archivos) {
    const ruta = path.join(dest, ...a.rel.split("/"));
    if (a.accion === "crear" && a.rel !== ESTADO) {
      fs.mkdirSync(path.dirname(ruta), { recursive: true });
      fs.writeFileSync(ruta, a.contenido);
    } else if (a.accion === "pisar") {
      const copia = path.join(respaldo, ...a.rel.split("/"));
      fs.mkdirSync(path.dirname(copia), { recursive: true });
      fs.copyFileSync(ruta, copia);
      fs.writeFileSync(ruta, a.contenido);
    } else if (a.accion === "combinar") {
      const actual = fs.readFileSync(ruta, "utf8");
      const sep = actual.endsWith("\n") ? "" : "\n";
      fs.writeFileSync(ruta, `${actual}${sep}\n# Agregado por el instalador del agente (${plan.hoy})\n${a.lineas.join("\n")}\n`);
    }
  }
  const r = resumen(plan);
  const linea = `- ${plan.hoy} · Instalé el agente con instalar.mjs: ${r.crear} archivos nuevos, ${r.pisar} actualizados (copia en .respaldo/), ${r.conservar} tuyos sin tocar.`;
  const estado = path.join(dest, ESTADO);
  const a = plan.archivos.find((x) => x.rel === ESTADO);
  const base = a.accion === "anotar" ? fs.readFileSync(estado, "utf8") : a.contenido.toString("utf8");
  fs.writeFileSync(estado, anotarEstado(base, linea));
  return { ...plan, respaldo: r.pisar ? respaldo : null };
}

// ───────────────────────── línea de comandos ─────────────────────────

function leerArgs(argv) {
  const conValor = new Set(["--plantilla", "--destino", "--datos"]);
  const banderas = new Set(["--si", "--json", "--help", "-h"]);
  const op = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (conValor.has(a)) {
      const v = argv[i + 1];
      if (!v || v.startsWith("--")) throw usoMal(`Falta el valor de ${a}.`);
      op[a.slice(2)] = v;
      i++;
    } else if (banderas.has(a)) op[a.replace(/^-+/, "")] = true;
    else throw usoMal(`No conozco «${a}». Mira: node instalar.mjs --help`);
  }
  return op;
}

function lista(rels, tope = 25) {
  return rels.length > tope ? `${rels.slice(0, tope).join(", ")} … y ${rels.length - tope} más` : rels.join(", ");
}

function textoPlan(plan, destino, escrito) {
  const de = (acc) => plan.archivos.filter((a) => a.accion === acc).map((a) => a.rel);
  const estado = plan.archivos.find((a) => a.rel === ESTADO);
  const l = [escrito ? `Listo. Escribí en ${destino}:` : `Esto haría en ${destino} (no escribí nada; repite con --si):`];
  const crear = de("crear").filter((r) => r !== ESTADO);
  if (crear.length) l.push(`  ${escrito ? "creé" : "crear"} (${crear.length}): ${lista(crear)}`);
  if (de("pisar").length) l.push(`  ${escrito ? "actualicé" : "pisar"} (${de("pisar").length}, con copia en .respaldo/): ${lista(de("pisar"))}`);
  for (const a of plan.archivos.filter((x) => x.accion === "combinar")) {
    l.push(`  ${escrito ? "agregué a" : "agregar a"} ${a.rel}: ${a.lineas.filter((x) => !x.trim().startsWith("#")).join(", ")}`);
  }
  if (de("conservar").length) l.push(`  no toco (son tuyos): ${lista(de("conservar"))}`);
  if (de("igual").length) l.push(`  ya iguales: ${de("igual").length}`);
  l.push(`  ESTADO.md: ${estado.accion === "anotar" ? "agregar una línea en «Qué se hizo»" : "crear"}`);
  if (plan.mcp) l.push(`  .mcp.json: conectores ${plan.mcp.servidores.join(", ")} · llaves en .env: ${plan.mcp.variables.join(", ") || "ninguna"}`);
  if (plan.faltan.length) l.push(`Faltan campos: ${plan.faltan.map((f) => `«${f}»`).join(", ")}. Agrégalos a las respuestas y repite.`);
  return l.join("\n") + "\n";
}

function principal() {
  const op = leerArgs(process.argv.slice(2));
  if (op.help || op.h) {
    process.stdout.write(AYUDA);
    return 0;
  }
  for (const k of ["plantilla", "destino", "datos"]) if (!op[k]) throw usoMal(`Falta --${k}. Mira: node instalar.mjs --help`);
  const plantilla = path.resolve(op.plantilla);
  if (!fs.existsSync(plantilla) || !fs.statSync(plantilla).isDirectory()) throw usoMal(`No encuentro la plantilla: ${plantilla}`);
  let datos;
  try {
    datos = JSON.parse(fs.readFileSync(path.resolve(op.datos), "utf8"));
  } catch (e) {
    throw usoMal(`No pude leer las respuestas (${op.datos}): ${e.code === "ENOENT" ? "no existe" : "no es JSON válido"}.`);
  }
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) throw usoMal("Las respuestas deben ser un objeto JSON { \"CAMPO\": \"valor\" }.");
  const destino = path.resolve(op.destino);
  const motivo = motivoParaNegarse(destino, { plantilla });
  if (motivo) throw noPasa(motivo);

  const plan = op.si ? instalar({ plantilla, destino, datos }) : planear({ plantilla, destino, datos });
  if (!op.si && plan.enlaces.length) throw noPasa(`No escribo a través de enlaces simbólicos: ${plan.enlaces.join(", ")}`);
  const ok = plan.faltan.length === 0;
  if (op.json) {
    const archivos = plan.archivos.map(({ rel, accion, lineas }) => (lineas ? { rel, accion, lineas } : { rel, accion }));
    process.stdout.write(JSON.stringify({ ok, escrito: !!op.si, destino, ...resumen(plan), archivos, faltan: plan.faltan, mcp: plan.mcp, respaldo: plan.respaldo || null }, null, 2) + "\n");
  } else process.stdout.write(textoPlan(plan, destino, !!op.si));
  return ok ? 0 : 1;
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const json = process.argv.includes("--json");
  try {
    process.exitCode = principal();
  } catch (e) {
    const codigo = e.codigo ?? 1;
    if (json) process.stdout.write(JSON.stringify({ ok: false, error: e.message }, null, 2) + "\n");
    else process.stderr.write(`${e.message}\n`);
    process.exitCode = codigo;
  }
}
