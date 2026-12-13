#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// exportar.mjs — copia las skills de dominio del plugin a <proyecto>/.claude/skills/ para usarlas sin el plugin.
// Sin --si solo muestra el plan. Nunca borra nada del proyecto; lo que pisa lo respalda antes en .respaldo/.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN = path.resolve(AQUI, "..", "..", "..");
// No viajan: empezar necesita la plantilla del plugin y exportar solo tiene sentido dentro del plugin.
export const NO_VIAJAN = new Set(["empezar", "exportar"]);
const IGNORAR = new Set([".DS_Store", "Thumbs.db"]);

const AYUDA = `exportar.mjs — copia las skills del plugin a tu proyecto (.claude/skills/)

Uso:
  node exportar.mjs --destino <proyecto>                    muestra el plan (no escribe)
  node exportar.mjs --destino <proyecto> --si               copia
  Opciones: --skills a,b (solo esas) · --plugin <dir> (otra carpeta de plugin) · --json · --help

Copia cada skills/<nombre>/ del plugin (menos empezar y exportar) a <proyecto>/.claude/skills/<nombre>/.
No borra nada. Si un archivo ya existe y es distinto, guarda una copia en .respaldo/<fecha-hora>/ antes de pisarlo.
Avisa qué skills usan archivos del plugin (\${CLAUDE_PLUGIN_ROOT}): esa parte no funciona sin el plugin.
Se niega (salida 1) si el destino es el plugin, tu carpeta personal, ~/.claude o hay enlaces simbólicos en el camino.
Salida: 0 bien · 1 no pasa · 2 error de uso.
`;

const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
};
function realDeDestino(p) {
  const abs = path.resolve(p);
  if (fs.existsSync(abs)) return real(abs);
  const padre = path.dirname(abs);
  return padre === abs ? abs : path.join(realDeDestino(padre), path.basename(abs));
}
const dentroDe = (hijo, padre) => {
  const rel = path.relative(padre, hijo);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};
const esEnlace = (p) => {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};
// Carpetas del sistema: escribir ahí rompe la computadora o pide permisos de administrador. Se comparan con la ruta
// real (en macOS /etc es /private/etc). No incluye /var ni /private enteros: ahí vive la carpeta temporal.
const SISTEMA = ["/etc", "/private/etc", "/usr", "/bin", "/sbin", "/System", "/Library", "/Applications", "/opt", "/dev", "/proc", "/sys", "/boot", "C:\\Windows", "C:\\Program Files"];
const sello = () => new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const usoMal = (m) => Object.assign(new Error(m), { codigo: 2 });
const noPasa = (m) => Object.assign(new Error(m), { codigo: 1 });

export function motivoParaNegarse(destino, { plugin = PLUGIN, home = os.homedir() } = {}) {
  const d = realDeDestino(destino);
  const casa = real(home);
  if (dentroDe(d, real(plugin))) return `No exporto dentro de la carpeta del plugin (${plugin}). Abre la carpeta de tu proyecto y repite.`;
  if (d === casa) return `No exporto a tu carpeta personal (${home}): usa la carpeta de tu proyecto.`;
  if (d === path.parse(d).root) return "No exporto a la raíz del disco.";
  if (d !== casa && dentroDe(casa, d)) return `No exporto a ${d}: contiene tu carpeta personal. Usa la carpeta de tu proyecto.`;
  if (SISTEMA.some((x) => dentroDe(d, x))) return `No exporto a una carpeta del sistema (${d}). Usa la carpeta de tu proyecto.`;
  if (dentroDe(d, path.join(casa, ".claude"))) return "No exporto a ~/.claude: las skills quedan en el proyecto, no en tu cuenta.";
  if (fs.existsSync(d) && !fs.statSync(d).isDirectory()) return `${destino} es un archivo, no una carpeta.`;
  return null;
}

/** Skills que se pueden exportar: carpetas de skills/ con SKILL.md, menos las que no viajan. */
export function skillsDisponibles(plugin = PLUGIN) {
  const dir = path.join(plugin, "skills");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !NO_VIAJAN.has(e.name) && fs.existsSync(path.join(dir, e.name, "SKILL.md")))
    .map((e) => e.name)
    .sort();
}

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

export function planear({ destino, plugin = PLUGIN, skills }) {
  const disponibles = skillsDisponibles(plugin);
  const elegidas = skills && skills.length ? skills : disponibles;
  const raras = elegidas.filter((s) => !disponibles.includes(s));
  if (raras.length) {
    throw usoMal(`No hay skill exportable llamada ${raras.map((s) => `«${s}»`).join(", ")}. Disponibles: ${disponibles.join(", ") || "ninguna"}.`);
  }
  const archivos = [];
  // La guardia del plugin vive en hooks/hooks.json: las skills copiadas no la llevan. La carpeta de un agente que armó
  // empezar trae su propia copia en .claude/hooks/guardia.mjs (CONVENCIONES §8); sin ella, nada frena por código.
  const conGuardia = fs.existsSync(path.join(destino, ".claude", "hooks", "guardia.mjs"));
  const avisos = [
    conGuardia
      ? "la guardia del plugin no viaja, pero esta carpeta trae su propia copia en .claude/hooks/guardia.mjs: sigue frenando por código las órdenes y lo que tiene efecto afuera."
      : "la guardia del plugin no viaja: sin el plugin y sin un agente instalado con empezar, nada frena por código lo que tiene efecto afuera (las reglas de CLAUDE.md siguen pidiendo «sí»).",
    "sin el plugin, la orden se escribe /ticket <SÍMBOLO> (no /day-trader-architect:ticket); sin tu frase de sello, ticket no manda nada.",
  ];
  for (const s of elegidas) {
    const origen = path.join(plugin, "skills", s);
    const skillMd = fs.readFileSync(path.join(origen, "SKILL.md"), "utf8");
    if (skillMd.includes("CLAUDE_PLUGIN_ROOT")) avisos.push(`${s}: usa archivos del plugin (\${CLAUDE_PLUGIN_ROOT}); esa parte no funciona sin el plugin instalado.`);
    for (const rel of archivosDe(origen)) {
      const relDestino = `.claude/skills/${s}/${rel}`;
      const ruta = path.join(destino, ...relDestino.split("/"));
      const contenido = fs.readFileSync(path.join(origen, rel));
      let accion = "crear";
      if (fs.existsSync(ruta)) accion = fs.readFileSync(ruta).equals(contenido) ? "igual" : "pisar";
      archivos.push({ skill: s, rel: relDestino, origen: path.join(origen, rel), accion });
    }
  }
  const enlaces = [];
  const vistos = new Set();
  for (const rel of [".", ...archivos.map((a) => a.rel), ".respaldo"]) {
    const partes = rel === "." ? [] : rel.split("/");
    for (let i = 0; i <= partes.length; i++) {
      const p = path.join(path.resolve(destino), ...partes.slice(0, i));
      if (vistos.has(p)) continue;
      vistos.add(p);
      if (esEnlace(p)) enlaces.push(p);
    }
  }
  return { skills: elegidas, archivos, avisos, enlaces };
}

export function exportar(opciones) {
  // La misma negativa que la línea de comandos, por si alguien llama a esta función directo.
  const motivo = motivoParaNegarse(opciones.destino, { plugin: opciones.plugin ?? PLUGIN });
  if (motivo) throw noPasa(motivo);
  const plan = planear(opciones);
  if (plan.enlaces.length) throw noPasa(`No escribo a través de enlaces simbólicos: ${plan.enlaces.join(", ")}`);
  const dest = path.resolve(opciones.destino);
  const respaldo = path.join(dest, ".respaldo", sello());
  let respaldados = 0;
  for (const a of plan.archivos) {
    if (a.accion === "igual") continue;
    const ruta = path.join(dest, ...a.rel.split("/"));
    if (a.accion === "pisar") {
      const copia = path.join(respaldo, ...a.rel.split("/"));
      fs.mkdirSync(path.dirname(copia), { recursive: true });
      fs.copyFileSync(ruta, copia);
      respaldados++;
    }
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    fs.copyFileSync(a.origen, ruta);
  }
  return { ...plan, respaldo: respaldados ? respaldo : null };
}

function leerArgs(argv) {
  const op = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (["--destino", "--plugin", "--skills"].includes(a)) {
      const v = argv[i + 1];
      if (!v || v.startsWith("--")) throw usoMal(`Falta el valor de ${a}.`);
      op[a.slice(2)] = v;
      i++;
    } else if (["--si", "--json", "--help", "-h"].includes(a)) op[a.replace(/^-+/, "")] = true;
    else throw usoMal(`No conozco «${a}». Mira: node exportar.mjs --help`);
  }
  return op;
}

function principal() {
  const op = leerArgs(process.argv.slice(2));
  if (op.help || op.h) {
    process.stdout.write(AYUDA);
    return 0;
  }
  if (!op.destino) throw usoMal("Falta --destino. Mira: node exportar.mjs --help");
  const plugin = path.resolve(op.plugin || PLUGIN);
  const destino = path.resolve(op.destino);
  const motivo = motivoParaNegarse(destino, { plugin });
  if (motivo) throw noPasa(motivo);
  const skills = op.skills ? op.skills.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
  const plan = op.si ? exportar({ destino, plugin, skills }) : planear({ destino, plugin, skills });
  if (plan.enlaces.length) throw noPasa(`No escribo a través de enlaces simbólicos: ${plan.enlaces.join(", ")}`);
  const cuenta = (acc) => plan.archivos.filter((a) => a.accion === acc).length;
  if (op.json) {
    const archivos = plan.archivos.map(({ skill, rel, accion }) => ({ skill, rel, accion }));
    process.stdout.write(JSON.stringify({ ok: true, escrito: !!op.si, destino, skills: plan.skills, crear: cuenta("crear"), pisar: cuenta("pisar"), igual: cuenta("igual"), archivos, avisos: plan.avisos, respaldo: plan.respaldo || null }, null, 2) + "\n");
    return 0;
  }
  const pisar = plan.archivos.filter((a) => a.accion === "pisar").map((a) => a.rel);
  const l = [
    op.si ? `Listo. Copié a ${destino}/.claude/skills/:` : `Esto haría en ${destino}/.claude/skills/ (no escribí nada; repite con --si):`,
    `  skills: ${plan.skills.join(", ") || "ninguna"}`,
    `  archivos ${op.si ? "nuevos" : "a crear"}: ${cuenta("crear")} · ${op.si ? "actualizados" : "a pisar"} (con copia en .respaldo/): ${cuenta("pisar")} · iguales: ${cuenta("igual")}`,
  ];
  if (pisar.length) l.push(`  ${op.si ? "pisé" : "pisaría"}: ${pisar.slice(0, 20).join(", ")}${pisar.length > 20 ? ` … y ${pisar.length - 20} más` : ""}`);
  for (const a of plan.avisos) l.push(`  Ojo: ${a}`);
  process.stdout.write(l.join("\n") + "\n");
  return 0;
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const json = process.argv.includes("--json");
  try {
    process.exitCode = principal();
  } catch (e) {
    if (json) process.stdout.write(JSON.stringify({ ok: false, error: e.message }, null, 2) + "\n");
    else process.stderr.write(`${e.message}\n`);
    process.exitCode = e.codigo ?? 1;
  }
}
