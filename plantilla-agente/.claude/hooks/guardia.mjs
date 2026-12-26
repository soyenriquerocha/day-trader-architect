#!/usr/bin/env node
// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
//
// Guardia genérica de la serie Architect. Nace del mismo molde en cada repo, pero cada repo puede ajustar su copia (esta
// no trae, por ejemplo, el tipo de regla «web»); lo que define el dominio vive en el archivo `guardia-reglas.json` que
// está a su lado. Hace dos trabajos:
//
//   1. Llaves (fijo, en código): Claude no lee, no busca, no imprime ni escribe el archivo de llaves (`.env`, `.envrc`,
//      `.env.local`…) ni otros secretos comunes (llaves SSH, `.pem`, `.npmrc`…), ni vuelca el entorno. Esto no se
//      configura: es igual en todos los repos.
//   2. Reglas del dominio (en `guardia-reglas.json`, se leen en cada llamada):
//      - `negar_siempre`: se niega siempre, en cualquier modo (p. ej. automatizar un navegador sobre Instagram).
//      - `pedir_si`: pide aprobación a la persona (`permissionDecision: "ask"`). Si nadie puede contestar
//        (`bypassPermissions`, `dontAsk`, `auto` o `claude -p`), se niega con el motivo.
//
// Usos:
//   - Hook PreToolUse (hooks/hooks.json): recibe {tool_name, tool_input, permission_mode, cwd} por stdin.
//     Llaves → exit 2 y el motivo en stderr. Reglas → JSON en stdout con permissionDecision "ask" o "deny" y exit 0.
//     Si no entiende la entrada, deja pasar (exit 0): una guardia que truena no debe romper la sesión.
//   - `node guardia.mjs --revisar NOMBRE`: dice «sí» o «no» según exista la llave (entorno o .env de la carpeta actual),
//     sin imprimir nunca el valor.
//   - `node guardia.mjs --reglas [--json]`: valida y muestra las reglas cargadas. Exit 1 si alguna no compila.
//   - `node guardia.mjs --help`.
//
// Es una red contra accidentes, no la única barrera: las skills también piden el «sí» por escrito antes de actuar.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------------------------------------------------
// 1. Llaves
// ---------------------------------------------------------------------------------------------------------------------

/** La única forma aceptada de preguntar por una llave: un solo comando, sin nada antes ni después. */
// Exactamente `node "<ruta>/scripts/guardia.mjs" --revisar NOMBRE`: la ruta entre comillas es `${CLAUDE_PLUGIN_ROOT}` o
// una ruta absoluta de carpetas no vacías (sin `//`, sin `..`, sin `$`, comillas invertidas ni separadores de comandos).
export const RE_REVISAR = /^node\s+"(?:\$\{CLAUDE_PLUGIN_ROOT\}|(?:\/(?!\.\.?(?:\/|"))[^"/$`;&|<>\n\\]+)+)\/scripts\/guardia\.mjs"\s+--revisar\s+[A-Z][A-Z0-9_]*$/;
const COMO_REVISAR = 'node "${CLAUDE_PLUGIN_ROOT}/scripts/guardia.mjs" --revisar NOMBRE';
const NO_LEAS_ENV = `No leas el .env: guarda las llaves y no es para Claude. Para saber si hay una (sí/no): ${COMO_REVISAR}`;

/**
 * `.env`, `.envrc` o `.env.algo`, pero NO `.env.example|sample|template`, ni `process.env` (pegado a una palabra no es
 * archivo). Dos casos: `.env` suelto (`.env`, `./.env`, `.env.local`) y un archivo `algo.env` (`config/app.env`). El
 * segundo no cuenta pegado a `process`, `meta` (import.meta), `Deno` o `Bun`, ni si sigue un `.`, `[` o `?` (es código
 * que lee una variable del entorno, no un archivo). Lo mismo con la barra de una regex de Grep (`process\.env`).
 */
const RE_ENV = /(?<![\w$])(?<!(?:process|meta|Deno|Bun)\\)\.env(rc)?(?!\.(example|sample|template)\b)(?![\w-])|(?<=\w)(?<!\b(?:process|meta|Deno|Bun))\.env(?![\w.[?-])/i;
/** Variantes con comodines o comillas sueltas: `.en?`, `.e*`, `.e'n'v`. */
const RE_ENV_OFUSCADO = /\.(e["'\\]+n|en["'\\]+v|e["'\\]*n["'\\]*[?*[]|e["'\\]*[?*[]|[?*]nv)/i;
/** Otros archivos que guardan secretos: llaves SSH (no la `.pub`), certificados, credenciales de npm, aws, gcloud. */
const RE_ARCHIVO_SECRETO = /(?:^|[\s/"'=(])(?:id_(?:rsa|ed25519|ecdsa|dsa)(?![\w.-]|\.pub)|[\w.-]+\.(?:pem|p12|pfx)(?![\w.-])|\.npmrc(?![\w.-])|\.netrc(?![\w.-])|\.pgpass(?![\w.-])|\.aws\/credentials(?![\w.-])|credentials\.json(?![\w.-])|service[-_]account[\w.-]*\.json(?![\w.-]))/i;
/**
 * Nombres de llaves en mayúsculas, como se escriben las variables. Sin `\b`: el «_» cuenta como letra, y `\bTOKEN\b`
 * dejaba pasar `grep PANEL_TOKEN`. En mayúsculas para que `grep tokenizer` no se frene.
 */
const RE_BUSCA_LLAVES = /(API_?KEY|TOKEN|SECRETO?|SECRET_KEY|PASSWORD|LLAVE|CLAVE_|SERVICE_ROLE|DATABASE_URL)(?![a-z])/;
const VERBOS_SEGUROS = new Set(["ls", "test", "[", "stat", "touch", "cp", "git"]);
const VERBOS_PELIGROSOS = new Set(["eval", "declare", "compgen", "printenv", "typeset"]);
/** Lo que xargs puede correr para abrir los archivos que le pasan (wc, ls, rm… no enseñan el contenido). */
const LECTORES_XARGS = /^(cat|head|tail|less|more|strings|xxd|od|hexdump|base64|grep|egrep|fgrep|rg|ag|sed|awk|perl|python3?|node|ruby|php|deno|bun|sh|bash|zsh|dash|eval|env|printenv|cp|mv|tar|zip|source|\.|tee|nl|sort|uniq|cut|paste|diff|cmp|file|jq)$/;
/** Extensiones con las que también salen archivos de llaves (`.env.local`, `.env.production`, `id_rsa.bak`…). */
const EXT_LLAVES = /^(env|envrc|key|pem|p12|pfx|local|development|production|staging|test|bak|old|orig|secret|secrets|tfvars|tfstate)$/i;

const extensionLimpia = (glob) => { const e = /^(?:[^\s*?]*\/)?\*\.([A-Za-z0-9]+)$/.exec(glob); return Boolean(e) && !EXT_LLAVES.test(e[1]); };
/** `*.md`, `src/**\/*.ts`, `*.{ts,tsx}`: cada tramo termina en extensiones limpias (nunca la del .env). */
function globFiltra(glob) {
  const tramos = String(glob).trim().split(/\s+/).filter(Boolean);
  return tramos.length > 0 && tramos.every((g) => {
    const ultimo = g.replace(/^.*\//, "");
    const lista = /^\*\.\{([A-Za-z0-9,]+)\}$/.exec(ultimo);
    return lista ? lista[1].split(",").every((e) => e && !EXT_LLAVES.test(e)) : extensionLimpia(ultimo);
  });
}

/** Un glob de ripgrep a RegExp: `*` y `?` (también cruzan «/»), `[abc]`, `{a,b}`. Si no se puede, uno que casa con todo. */
function globARegex(g) {
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let r = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*") r += ".*";
    else if (c === "?") r += ".";
    else if (c === "[") {
      const j = g.indexOf("]", i + 2);
      if (j < 0) { r += "\\["; continue; }
      let clase = g.slice(i + 1, j);
      if (clase[0] === "!" || clase[0] === "^") clase = "^" + clase.slice(1);
      r += "[" + clase.replace(/\\/g, "\\\\") + "]";
      i = j;
    } else if (c === "{") {
      const j = g.indexOf("}", i + 1);
      if (j < 0) { r += "\\{"; continue; }
      r += "(" + g.slice(i + 1, j).split(",").map((alt) => globARegex(alt).source.slice(1, -1)).join("|") + ")";
      i = j;
    } else r += esc(c);
  }
  try { return new RegExp("^" + r + "$"); } catch { return /^.*$/; }
}

const CARPETAS_SALTADAS = /^(node_modules|\.git|\.venv|venv|dist|build|\.next)$/;
/**
 * La herramienta Grep (ripgrep) SÍ entra a los archivos ocultos: solo se salta los que git ignora, y fuera de un repo no
 * ignora nada. Si la búsqueda no filtra por extensión (`glob`, `type`) y alcanza un archivo de llaves que git no
 * ignora, se frena. Un `glob` que no es de extensión limpia (`*`, `**\/*`) pasa por ENCIMA de .gitignore: ahí no se
 * confía en git y se frena si el glob alcanza el archivo de llaves.
 * Devuelve `{ ruta, sinRepo, glob? }` del primero que vería, o null. Recorrido acotado (6 niveles, 20 000 entradas)
 * para que el hook responda en milisegundos aunque el proyecto sea grande.
 */
export function grepVeEnv(args, cwd) {
  if (args.type || (args.glob && globFiltra(args.glob))) return null;
  const base = String(cwd ?? process.cwd());
  const raiz = path.resolve(base, String(args.path ?? "."));
  let st;
  try { st = fs.statSync(raiz); } catch { return null; }
  if (!st.isDirectory()) return null;
  const encontrados = [];
  let cola = [raiz];
  let vistos = 0;
  for (let nivel = 0; nivel <= 6 && cola.length && vistos < 20000 && encontrados.length < 20; nivel++) {
    const siguiente = [];
    for (const d of cola) {
      if (vistos >= 20000) break;
      let nombres;
      try { nombres = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
      vistos += nombres.length;
      for (const e of nombres) {
        if (e.isDirectory()) { if (!CARPETAS_SALTADAS.test(e.name)) siguiente.push(path.join(d, e.name)); }
        else if (esRutaEnv(e.name)) encontrados.push(path.join(d, e.name));
      }
    }
    cola = siguiente;
  }
  const relativa = (f) => path.relative(base, f) || path.basename(f);
  if (typeof args.glob === "string" && args.glob.trim()) {
    const tramos = args.glob.trim().split(/\s+/);
    const positivos = tramos.filter((t) => !t.startsWith("!")).map(globARegex);
    const negados = tramos.filter((t) => t.startsWith("!")).map((t) => globARegex(t.slice(1)));
    for (const f of encontrados) {
      const rel = path.relative(raiz, f).replace(/\\/g, "/");
      const alcanza = (re) => [path.basename(f), rel, "./" + rel].some((x) => re.test(x));
      if (positivos.length ? positivos.some(alcanza) : !negados.some(alcanza)) return { ruta: relativa(f), sinRepo: false, glob: true };
    }
    return null;
  }
  // git check-ignore: 0 = ignorado, 1 = no ignorado, 128 = no es un repo.
  for (const f of encontrados) {
    const r = spawnSync("git", ["-C", path.dirname(f), "check-ignore", "--no-index", "-q", path.basename(f)], { stdio: "ignore", timeout: 3000 });
    if (r.status !== 0) return { ruta: relativa(f), sinRepo: r.status === 128 };
  }
  return null;
}

/** Parte por `sep` sin partir lo que va entre comillas (`grep -E 'a|b'` es un solo comando). */
function partirFueraDeComillas(c, sep) {
  const guardados = [];
  const t = String(c).replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, (m) => `\u0000${guardados.push(m) - 1}\u0000`);
  return t.split(sep).map((s) => s.replace(/\u0000(\d+)\u0000/g, (_, n) => guardados[Number(n)]).trim()).filter(Boolean);
}

/**
 * ¿Algún `… | xargs <lector>` abre archivos sin filtro? (`find . -type f | xargs head` abre también el .env.) Pasa si la
 * lista viene de git (sin ignorados ni sueltos) o de un `find` de la MISMA tubería que filtra solo por extensiones
 * concretas (`-name '*.md'`), sin `!`, `-not`, `-o` ni `-prune`.
 */
function xargsAbreTodo(comando) {
  for (const tuberia of partirFueraDeComillas(comando, /\|\||&&|[;&\n]/)) {
    const partes = partirFueraDeComillas(tuberia, "|");
    for (let k = 1; k < partes.length; k++) {
      const pal = partes[k].split(/\s+/);
      if (pal[0].replace(/^.*\//, "") !== "xargs") continue;
      let j = 1;
      while (j < pal.length && pal[j].startsWith("-")) j += /^-[EdIiLnPs]$|^--(delimiter|max-args|max-procs|replace|arg-file|eof)$/.test(pal[j]) ? 2 : 1;
      if (!LECTORES_XARGS.test((pal[j] ?? "").replace(/^.*\//, "").toLowerCase())) continue;
      const origen = partes[k - 1];
      if (/^git\s+(ls-files|diff\s+(--cached\s+)?--name-only)\b/.test(origen) && !/(^|\s)(--others|-o|--ignored|-i)(\s|$)/.test(origen)) continue;
      if (/^find\s/.test(origen) && !/(^|\s)(!|\\!|-not|-o|-or|-prune)(\s|$)/.test(origen)) {
        const nombres = [...origen.matchAll(/(?:^|\s)-i?name\s+["']?([^\s"']+)["']?/g)].map((m) => m[1]);
        if (nombres.length && nombres.every((n) => { const e = /^\*\.([A-Za-z0-9]+)$/.exec(n); return e && !EXT_LLAVES.test(e[1]); })) continue;
      }
      return true;
    }
  }
  return false;
}

const INTERPRETES = new Set(["node", "python", "python3", "ruby", "perl", "php", "deno", "bun", "bash", "sh", "zsh"]);
/** Un intérprete con código en línea (`-e`, `-c`, `-pe`, `--eval`…) en CUALQUIER parte del comando. */
const RE_INTERPRETE_EN_LINEA = new RegExp(`(^|[\\s;&|(/])(${[...INTERPRETES].join("|")})\\s(.*\\s)?(-[A-Za-z]*[epcr][A-Za-z]*|--eval|--print)(\\s|$)`);
/** Formas de leer el entorno desde código (node, python, ruby, perl, php, deno, bash…). */
const RE_LEE_ENTORNO = /(\benviron\b|ENVIRON|%ENV|\$ENV\b|\bENV\[|\bENV\.to|\bp ENV\b|Deno\.env|process\.env|getenv|\benv\b["']?\s*$)/;

/** Lo que se ejecuta DENTRO de otro comando: `$(…)`, `` `…` `` y `sh -c "…"`. Se revisa aparte, como un comando más. */
function subcomandos(c) {
  const dentro = [];
  for (const m of c.matchAll(/\$\(([^()]*)\)/g)) dentro.push(m[1]);
  for (const m of c.matchAll(/`([^`]*)`/g)) dentro.push(m[1]);
  for (const m of c.matchAll(/(?:^|[\s;&|(])(?:\S*\/)?(?:sh|bash|zsh|dash)\s+(?:-\w+\s+)*-\w*c\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/g)) dentro.push(m[1] ?? m[2]);
  return dentro.filter(Boolean);
}

/**
 * Comodines hacia el archivo de llaves: se quitan comillas y barras, cada `[…]` o `{…}` cuenta como comodín, y un punto
 * (no pegado a una palabra) seguido solo de e/n/v y comodines (`.[e]nv`, `.e*`, `.?nv`) o de una variable (`.$X`) se
 * trata como si fuera ese archivo.
 */
function haciaEnvConComodines(texto) {
  const t = texto.replace(/["'\\]/g, "").replace(/\{[^}]*\.[^}]*\}/g, ".?").replace(/\[[^\]]*\]|\{[^}]*\}/g, "?");
  if (/(?<!\w)\.\$/.test(t)) return true;
  // Pedazos guardados en una variable para armar la ruta después: `x=.e; cat $x"nv"`.
  if (/(?:^|[\s;&|(])[A-Za-z_]\w*=\.e(?:n|nv)?(?=$|[\s;&|)])/i.test(t)) return true;
  for (const m of t.matchAll(/(?<!\w)\.([env?*]{1,4})(?![\w-])(?!\.(?:example|sample|template)\b)/gi)) {
    const g = m[1].toLowerCase();
    if (g === "env" || (/[?*]/.test(g) && g.length <= 4)) return true;
  }
  return false;
}

export function esRutaEnv(ruta) {
  return typeof ruta === "string" && (RE_ENV.test(ruta) || RE_ENV_OFUSCADO.test(ruta) || haciaEnvConComodines(ruta));
}
/** Otros archivos de secretos (llave SSH, .pem, .npmrc…). */
export const esArchivoSecreto = (ruta) => typeof ruta === "string" && RE_ARCHIVO_SECRETO.test(ruta);
/** Nombra el archivo de llaves sin comodines (para patrones de Glob/Grep y textos que se escriben). */
export const nombraEnv = (t) => typeof t === "string" && (RE_ENV.test(t) || RE_ENV_OFUSCADO.test(t));

/** Palabras de un comando que parecen ruta. */
const palabrasRuta = (seg) => seg.split(/\s+/).filter((p) => /[/~]|^["'(]?[.{$[]/.test(p));
/** En un comando: el nombre literal en cualquier parte, o comodines/variables en las palabras que parecen ruta. */
export const comandoTocaEnv = (seg) => nombraEnv(seg) || palabrasRuta(seg).some((p) => haciaEnvConComodines(p)) || /(?:^|[\s;&|(])[A-Za-z_]\w*=\.e(?:n|nv)?(?=$|[\s;&|)])/i.test(seg.replace(/["'\\]/g, ""));

/** Código en línea que arma una ruta por partes y lee archivos: así se esquiva cualquier lista de nombres. */
const RE_ARMA_POR_PARTES = /["'`]\s*\+\s*["'`]|\.join\(|fromCharCode|atob\(|Buffer\.from\(|\\x[0-9a-f]{2}|\\u00|chr\(|\.decode\(/i;
const RE_LEE_ARCHIVOS = /readFile|createReadStream|open\(|fs\.|pathlib|read_text|File\.read|\bcat\b|require\(|import\(/i;

const segmentos = (c) => partirFueraDeComillas(c, /\|\||&&|[;|&\n]/);
/** Palabras de un comando sin partir lo que va entre comillas (`"def main"` es una sola). */
const palabrasConComillas = (seg) => seg.match(/(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s"'])+/g) ?? [];

/**
 * Una fila de opciones (`-a`, `--b=c`, `--d e`). Sin ambigüedad a propósito: cada texto se lee de una sola forma y un
 * comando con cientos de opciones no hace que la expresión tarde (un hook que vence no frena nada).
 */
const FLAGS = "(?:--?\\w[\\w-]*(?:[= ](?!-)[^\\s;&|]+)?\\s+)*";
const MOTOR = "(?<![\\w.-])(?:docker|podman)";
const RE_DOCKER_INSPECT = new RegExp(`${MOTOR}\\s+${FLAGS}(?:container\\s+)?inspect\\b`);
const RE_COMPOSE_CONFIG = new RegExp(`(?:${MOTOR}\\s+${FLAGS}compose|(?<![\\w.-])(?:docker|podman)-compose)\\s+${FLAGS}(?:config|convert)\\b([^;&|\\n]*)`);
const RE_DOCKER_EXEC = new RegExp(`(?:${MOTOR}\\s+${FLAGS}(?:container\\s+|compose\\s+${FLAGS})?|(?<![\\w.-])(?:docker|podman)-compose\\s+${FLAGS})exec\\b([^;&|\\n]*)`);
const RE_DOCKER_RUN = new RegExp(`(?:${MOTOR}\\s+${FLAGS}(?:container\\s+|compose\\s+${FLAGS})?|(?<![\\w.-])(?:docker|podman)-compose\\s+${FLAGS})run\\b([^;&|\\n]*)`);
const RE_EXEC_LEE_ENTORNO = /environ|getenv|process\.env|ENV\[|(?:^|[\s/(])(?:env|printenv|set|export|declare|compgen|typeset|sh|bash|ash|dash|zsh|fish|ksh)(?=[\s)]|$)|(?:^|\s)ps\s+(?:-\S+\s+)*[a-z]*e[a-z]*(?=\s|$)/;
const MENSAJE_PUBLICADO = "enseña las llaves del servicio publicado, y eso no lo corre Claude. Las variables se ven y se cambian en el panel del proveedor; para ver por qué no arranca, mira sus logs.";

/**
 * Comandos de proveedores y contenedores que IMPRIMEN las llaves de un servicio ya publicado. No son reglas del dominio:
 * son la misma protección de llaves, así que van fijas y no pasan ni con el «sí» (el «sí» autoriza publicar, no mostrar
 * secretos en la conversación).
 */
export function revisarLlavesPublicadas(original) {
  const c = original.replace(/["'`\\]/g, "").replace(/\b(docker|podman|railway|fly|flyctl|heroku|netlify)\.(exe|cmd|ps1)\b/gi, "$1");
  if (RE_DOCKER_INSPECT.test(c)) return `«docker inspect» ${MENSAJE_PUBLICADO}`;
  const compose = c.match(RE_COMPOSE_CONFIG);
  if (compose && !/(?:^|\s)(--services|--volumes|--profiles|--images|-q|--quiet)(?:\s|$)/.test(compose[1])) return `«docker compose config» ${MENSAJE_PUBLICADO}`;
  const run = c.match(RE_DOCKER_RUN);
  if (run && RE_EXEC_LEE_ENTORNO.test(run[1].replace(/(?:^|\s)(?:--env-file|--env|-e)(?:=|\s+)\S+/g, " "))) return `«docker run» con env, printenv o una shell ${MENSAJE_PUBLICADO}`;
  const exec = c.match(RE_DOCKER_EXEC);
  if (exec && RE_EXEC_LEE_ENTORNO.test(exec[1])) return `«docker exec» con env, printenv, /proc/*/environ o una shell ${MENSAJE_PUBLICADO}`;
  const railway = c.match(new RegExp(`(?<![\\w.-])(?:railway|@railway\\/cli(?:@\\S+)?)\\s+${FLAGS}(variables?|vars|run|shell|ssh|connect)\\b`));
  if (railway) return `«railway ${railway[1]}» ${MENSAJE_PUBLICADO}`;
  const fly = c.match(new RegExp(`(?<![\\w.-])(?:fly|flyctl)\\s+${FLAGS}(ssh|console|secrets)\\b`));
  if (fly) return `«fly ${fly[1]}» ${MENSAJE_PUBLICADO}`;
  if (/(?<![\w.-])heroku\s+(?:-\S+\s+)*config(?::get)?(?=\s|$)/.test(c)) return `«heroku config» ${MENSAJE_PUBLICADO}`;
  if (/(?<![\w.-])netlify\s+(?:-\S+\s+)*env:(?:get|list)\b/.test(c)) return `«netlify env» ${MENSAJE_PUBLICADO}`;
  return null;
}

/** ¿Es una carpeta? Si no existe en el disco, se adivina: termina en /, es . o .., o no tiene extensión. */
function esCarpeta(ruta, cwd) {
  try {
    return fs.statSync(path.resolve(cwd || ".", ruta)).isDirectory();
  } catch {
    return /\/$/.test(ruta) || ruta === "." || ruta === ".." || ruta === "~" || !/\.[A-Za-z0-9]+$/.test(path.basename(ruta));
  }
}

/** ¿Hay un archivo de llaves dentro de la carpeta? Mira hasta 4000 entradas; si es más grande, devuelve `siEsGrande`. */
function tieneEnvDentro(carpeta, siEsGrande = true) {
  const cola = [carpeta];
  let vistos = 0;
  while (cola.length && vistos < 4000) {
    const actual = cola.shift();
    let hijos;
    try { hijos = fs.readdirSync(actual, { withFileTypes: true }); } catch { continue; }
    for (const h of hijos) {
      vistos++;
      if (RE_ENV.test(h.name) && !h.isDirectory()) return true;
      if (h.isDirectory() && h.name !== "node_modules" && h.name !== ".git") cola.push(path.join(actual, h.name));
    }
  }
  return vistos >= 4000 ? siEsGrande : false;
}

/** ¿La búsqueda alcanza las llaves? Sí si es la carpeta del proyecto (o la contiene) o si dentro hay un `.env`. */
function alcanzaProyecto(ruta, cwd) {
  if (!cwd) return true;
  if (/[*?[{$]/.test(ruta)) return true; // comodín o variable: no se sabe a dónde llega
  const abs = path.resolve(cwd, ruta.replace(/^~(?=\/|$)/, process.env.HOME ?? "~"));
  if (abs === cwd || cwd.startsWith(abs + path.sep) || abs === path.parse(abs).root) return true;
  if (!abs.startsWith(cwd + path.sep)) return fs.existsSync(abs) && tieneEnvDentro(abs, false);
  return fs.existsSync(abs) && tieneEnvDentro(abs);
}

/** Búsquedas que entran a carpetas y leen archivos ocultos: `grep -r`, rg/ag/ack sobre una carpeta, `find … -exec`. */
export function revisarBusqueda(palabras, i, verbo, cwd) {
  const args = palabras.slice(i + 1).map((a) => a.replace(/^["']|["']$/g, ""));
  if (/--exclude(-dir)?=["']?\*?\.env\*|(-g|--glob)\s*["']?!\*?\.env\*/.test(palabras.join(" "))) return null;
  const flags = args.filter((a) => a.startsWith("-"));
  const pos = args.filter((a) => !a.startsWith("-"));
  const MENSAJE = "Una búsqueda recursiva sobre la carpeta del proyecto también lee el .env e imprimiría las llaves. Usa la herramienta Grep, busca en una subcarpeta (src/) o excluye el .env (--exclude='.env*').";
  if (/^(grep|egrep|fgrep)$/.test(verbo)) {
    const recursivo = flags.some((f) => (/^-[A-Za-z]*[rR]/.test(f) && !f.startsWith("--")) || /^--(recursive|dereference-recursive|directories=recurse)$/.test(f) || f === "-drecurse");
    if (!recursivo) return null;
    if (flags.some((f) => /^--include=["']?\*\.(?!env\b|envrc\b|local\b)[A-Za-z0-9]{1,8}["']?$/.test(f))) return null;
    const conPatron = flags.some((f) => /^(-e|--regexp|-f|--file)/.test(f));
    const objetivos = conPatron ? pos : pos.slice(1);
    if (!objetivos.length) return alcanzaProyecto(".", cwd) ? MENSAJE : null;
    return objetivos.some((o) => esCarpeta(o, cwd) && alcanzaProyecto(o, cwd)) ? MENSAJE : null;
  }
  if (/^(rg|ag|ack)$/.test(verbo)) {
    const objetivos = pos.slice(1);
    if (!objetivos.length) return alcanzaProyecto(".", cwd) ? MENSAJE : null;
    return objetivos.some((o) => esCarpeta(o, cwd) && alcanzaProyecto(o, cwd)) ? MENSAJE : null;
  }
  if (verbo === "find" && flags.some((f) => /^-(exec|execdir|ok|okdir)$/.test(f))) {
    const raices = [];
    for (const a of args) {
      if (/^[-(!]/.test(a)) break;
      raices.push(a);
    }
    return (raices.length ? raices : ["."]).some((r) => alcanzaProyecto(r, cwd)) ? "«find … -exec» sobre la carpeta del proyecto abre todos los archivos, también el .env. Busca los nombres sin -exec (find src -name '*.json') y lee el archivo que necesites." : null;
  }
  return null;
}

/** Revisa un comando de Bash contra la protección de llaves. Devuelve el motivo del bloqueo o null. */
export function revisarComando(comando, cwd, profundidad = 0) {
  if (typeof comando !== "string" || !comando) return null;
  if (RE_REVISAR.test(comando.trim())) return null;
  const publicadas = revisarLlavesPublicadas(comando);
  if (publicadas) return publicadas;
  if (/(^|[\s;&|(])ps\s+(-?[a-z]*e[a-z]*w|[a-z]*w[a-z]*e)\b|(^|[\s;&|(])ps\s+eww?\b/i.test(comando)) return "No listes procesos con su entorno: puede traer las llaves.";
  if (/\/proc\/[^\s/]+\/environ/.test(comando)) return "No leas el entorno de un proceso: puede traer las llaves.";
  // El código en línea que lee el entorno se revisa sobre el comando ENTERO: partir por «;» rompe
  // `python3 -c 'import os; print(os.environ)'` en dos pedazos, y ninguno tiene el intérprete y environ a la vez.
  if (RE_INTERPRETE_EN_LINEA.test(comando) && RE_LEE_ENTORNO.test(comando))
    return `No leas variables de entorno con código en línea. Para saber si hay una llave (sí/no): ${COMO_REVISAR}`;
  if (profundidad < 4) for (const sub of subcomandos(comando)) {
    const r = revisarComando(sub, cwd, profundidad + 1);
    if (r) return r;
  }
  // Código pasado por heredoc a un intérprete (`python3 - <<EOF … EOF`): el cuerpo queda en otras líneas.
  if (/(^|[\s;&|(])(node|python3?|ruby|perl|php|deno|bun)\b[^\n]*<</.test(comando)) {
    const cuerpo = comando.split("\n").slice(1).join("\n");
    if (comandoTocaEnv(cuerpo) || /environ|process\.env|getenv/.test(cuerpo) || (RE_ARMA_POR_PARTES.test(cuerpo) && RE_LEE_ARCHIVOS.test(cuerpo)))
      return "No leas archivos ni el entorno con código pasado por heredoc: así se esquiva la protección de las llaves.";
  }
  for (const seg of segmentos(comando)) {
    const palabras = seg.split(/\s+/);
    let i = 0;
    while (i < palabras.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(palabras[i])) i++;
    const verbo = (palabras[i] ?? "").replace(/^.*\//, "").toLowerCase();
    if (/^(grep|egrep|fgrep|rg|ag|ack|find)$/.test(verbo) && RE_BUSCA_LLAVES.test(seg)) return "No busques llaves o tokens en el disco.";
    // Para las búsquedas, las palabras respetan comillas: `grep -rn "def main" src/` tiene tres argumentos, no cuatro
    // (partir por espacios dejaba un pedazo vacío que se leía como la carpeta actual).
    const busqueda = revisarBusqueda(palabrasConComillas(seg), i, verbo, cwd);
    if (busqueda) return busqueda;
    if (VERBOS_PELIGROSOS.has(verbo)) return "No vuelques el entorno ni ejecutes código indirecto: puede traer las llaves.";
    // jq y awk son normales (`jq . x.json`, `awk '{print $1}'`): solo se frenan si tocan el entorno.
    if (/^(jq|awk|gawk|mawk)$/.test(verbo) && /(^|[^\w.])env\b|ENVIRON|\$ENV\b/.test(seg)) return "No vuelques el entorno: puede traer las llaves.";
    // `set` solo vuelca todo el entorno; `set -e` o `set -euo pipefail` no.
    if (verbo === "set" && (palabras.length - i <= 1 || /^-o\s+posix\b/.test(palabras.slice(i + 1).join(" ")))) return "No vuelques el entorno: puede traer las llaves.";
    if (verbo === "xargs" && xargsAbreTodo(comando)) return "«xargs» con un comando que lee archivos abre todo lo que le pasen, también el .env. Filtra por nombre (find . -name '*.md' | xargs …), usa la lista de git (git ls-files | xargs …) o lee el archivo por su nombre.";
    if ((verbo === "env" && (palabras.length - i <= 1 || /^-/.test(palabras[i + 1] ?? ""))) || (verbo === "export" && (palabras.length - i <= 1 || /\s-p\b/.test(seg)))) return "No vuelques el entorno: puede traer las llaves.";
    const empaquetaTodo = /^(tar|bsdtar|gtar|zip|cpio|pax)$/.test(verbo) && /(^|\s)(\.|\.\/|\*|\.\/\*)(\s|$)/.test(seg) && !/--exclude=?\s*["']?\*?\.env/.test(seg);
    if (/dotglob|globdots|\*\([^)]*D[^)]*\)/.test(seg) || empaquetaTodo || (/^(while|do|for)$/.test(verbo) && /\b(cat|head|tail|less|more|strings|xxd|od)\b/.test(seg)))
      return "Eso abre todos los archivos de la carpeta, también el .env con las llaves. Lee el archivo que necesites por su nombre, o excluye el .env (--exclude='.env*').";
    if (/\$\(|`/.test(seg) && /^(cat|head|tail|less|more|sed|awk|grep|egrep|rg|strings|xxd|od|base64|cp|mv|tar|zip|source|\.)$/.test(verbo))
      return "No armes la ruta de un archivo con $(…) o comillas invertidas: así se esquiva la protección de las llaves. Escribe la ruta tal cual.";
    const enLinea = INTERPRETES.has(verbo) && (/(^|\s)(-[a-z]*[ecp][a-z]*|--eval|--print|-)(\s|$)/.test(seg) || /<<|<\s*\S/.test(seg));
    if (enLinea && (comandoTocaEnv(seg) || /environ|process\.env|getenv/.test(seg)))
      return `No leas variables de entorno con código en línea. Para saber si hay una llave (sí/no): ${COMO_REVISAR}`;
    if (enLinea && RE_ARMA_POR_PARTES.test(seg) && RE_LEE_ARCHIVOS.test(seg))
      return "No armes rutas por partes en código en línea para leer archivos: así se esquiva la protección de las llaves.";
    if (/\$\{?[A-Z0-9_]*(API_?KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*\}?/.test(seg) && /^(echo|printf|cat)$/.test(verbo)) return "No imprimas llaves.";
    // Dejar fuera el .env de una búsqueda (`--exclude='.env*'`, `-g '!.env*'`) no es leerlo.
    const sinExcluir = /^(grep|egrep|fgrep|rg|tar|zip)$/.test(verbo) ? seg.replace(/--exclude=\S+|(^|\s)-g\s+["']?!\S+|--glob[= ]["']?!\S+/g, " ") : seg;
    const tocaSecreto = esArchivoSecreto(sinExcluir) && !/^(ls|test|\[|stat|ssh-keygen|chmod)$/.test(verbo);
    if (comandoTocaEnv(sinExcluir) || tocaSecreto) {
      // Escribir el NOMBRE del .env no es leerlo: agregarlo al .gitignore (solo con >>, que no pisa).
      const aGitignore = /^(echo|printf)(\s+("[^"$`]*"|'[^']*'|[^\s<>|;&$`'"]+))+\s*>>\s*\.gitignore\s*$/.test(seg.trim());
      const seguro = aGitignore || (VERBOS_SEGUROS.has(verbo) && !/[$`<>]/.test(seg)
        && !(verbo === "cp" && !/^cp\s+(-n\s+)?\.?env\.example\s+\.env\s*$/.test(seg))
        && !(verbo === "git" && !/^git\s+(check-ignore|status|ls-files)\b/.test(seg)));
      if (!seguro) return tocaSecreto && !comandoTocaEnv(sinExcluir) ? "No abras archivos de secretos (llaves SSH, .pem, .npmrc, credenciales): no son para Claude." : NO_LEAS_ENV;
    }
  }
  return null;
}

/** Archivos donde escribir el nombre `.env` no es código que lo lea (documentación, datos, .gitignore). */
const NO_EJECUTABLE = /(\.(md|markdown|txt|json|ya?ml|csv|html?|css|svg|example|sample|template)|(^|\/)\.(git|docker)?ignore)$/i;

/** Revisa cualquier herramienta contra la protección de llaves. Devuelve el motivo del bloqueo o null. */
export function revisarLlaves(entrada) {
  const nombre = entrada?.tool_name;
  const args = entrada?.tool_input ?? {};
  const cwd = typeof entrada?.cwd === "string" ? entrada.cwd : null;
  if (nombre === "Write" || nombre === "Edit" || nombre === "MultiEdit" || nombre === "NotebookEdit") {
    const ruta = String(args.file_path ?? args.notebook_path ?? "");
    if (esRutaEnv(ruta)) return "No escribas en el archivo de llaves: las pega la persona. Copia env.example a .env (cp -n env.example .env) y dile qué llenar.";
    if (esArchivoSecreto(ruta)) return "No escribas archivos de secretos (llaves SSH, .pem, .npmrc, credenciales).";
    // MultiEdit trae sus cambios en `edits[].new_string`: también cuentan.
    const texto = [args.content, args.new_string, args.new_source, ...(Array.isArray(args.edits) ? args.edits.map((e) => e?.new_string) : [])].filter((x) => typeof x === "string").join("\n");
    const sinEntorno = texto.replace(/\b(process|import\.meta|Deno|Bun)\.env\b/g, "");
    if (!NO_EJECUTABLE.test(ruta) && (nombraEnv(sinEntorno) || (RE_ARMA_POR_PARTES.test(texto) && /["'`]\.e/.test(texto))))
      return "No escribas código que lea el archivo de llaves: es la forma de esquivar la protección. Lee las variables con process.env y que la persona las cargue (node --env-file=.env lo corre ella).";
    return null;
  }
  if (nombre === "Grep") {
    if (esRutaEnv(args.path) || nombraEnv(args.glob) || esArchivoSecreto(args.path)) return "No busques dentro del archivo de llaves.";
    const alaRaiz = (() => {
      if (!args.path || /^(\.\/?|~\/?)$/.test(String(args.path))) return true;
      if (!cwd) return path.isAbsolute(String(args.path)) && !path.extname(String(args.path));
      return !path.relative(path.resolve(cwd, String(args.path)), cwd).startsWith("..");
    })();
    if (alaRaiz && !args.glob && !args.type && RE_BUSCA_LLAVES.test(String(args.pattern ?? "")))
      return "No busques nombres de llaves en todo el proyecto: la búsqueda también lee el .env. Busca en una carpeta (path 'src') o con un glob de extensión ('*.ts').";
    const env = grepVeEnv(args, cwd ?? process.cwd());
    if (env?.glob) return `Con ese glob la herramienta Grep también entraría a tu archivo de llaves (${env.ruta}): un glob pasa por encima de .gitignore. Usa un glob de extensión ('*.ts', '*.{md,csv}'), type ('js') o una carpeta (path 'src').`;
    if (env) return `La herramienta Grep también entraría a tu archivo de llaves (${env.ruta}) porque git no lo ignora${env.sinRepo ? " (esta carpeta no es un repo de git, así que el .gitignore no cuenta)" : ""}. Busca por extensión (glob '*.ts' o type 'js') o en una carpeta (path 'src')${env.sinRepo ? "" : ", o agrega `.env*` a tu .gitignore"}.`;
    return null;
  }
  if (nombre === "Glob") return nombraEnv(args.pattern) || esRutaEnv(args.path) ? "No busques el archivo de llaves." : null;
  if (nombre === "Bash") return revisarComando(args.command, cwd);
  if (nombre === "Read") {
    for (const campo of [args.file_path, args.path]) {
      if (esRutaEnv(campo)) return NO_LEAS_ENV;
      if (esArchivoSecreto(campo)) return "No abras archivos de secretos (llaves SSH, .pem, .npmrc, credenciales): no son para Claude.";
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Reglas del dominio (guardia-reglas.json)
// ---------------------------------------------------------------------------------------------------------------------

const TIPOS = new Set(["bash", "mcp", "escritura"]);
const HERRAMIENTAS_ESCRITURA = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

/** Dónde están las reglas: `ARQ_GUARDIA_REGLAS` (para pruebas) o `guardia-reglas.json` junto a este archivo. */
export const rutaReglas = (env = process.env) => env.ARQ_GUARDIA_REGLAS || path.join(AQUI, "guardia-reglas.json");

/**
 * Lee y compila las reglas. Cada patrón se compila sin distinguir mayúsculas («i»). Una regla rota (tipo desconocido o
 * regex inválida) se salta y se anota en `errores`; las demás siguen valiendo. Sin archivo: solo protege las llaves.
 */
export function cargarReglas(ruta = rutaReglas()) {
  const vacio = { nombre: "guardia", variable_si: "ARQ_SI", bloquear_sin_variable: false, pedir_si: [], negar_siempre: [], errores: [] };
  let crudo;
  try { crudo = JSON.parse(fs.readFileSync(ruta, "utf8")); }
  catch (e) {
    if (e?.code === "ENOENT") return vacio;
    return { ...vacio, errores: [`no se pudo leer ${ruta}: ${e.message}`] };
  }
  const errores = [];
  const compilar = (lista, grupo) => (Array.isArray(lista) ? lista : []).flatMap((r, k) => {
    const donde = `${grupo}[${k}]${r?.id ? ` (${r.id})` : ""}`;
    if (!r || typeof r.patron !== "string" || !TIPOS.has(r.tipo)) { errores.push(`${donde}: falta patron o el tipo no es bash|mcp|escritura`); return []; }
    try { return [{ id: String(r.id ?? `${grupo}-${k}`), tipo: r.tipo, re: new RegExp(r.patron, "i"), motivo: String(r.motivo ?? "") }]; }
    catch (e) { errores.push(`${donde}: regex inválida: ${e.message}`); return []; }
  });
  const variable = /^[A-Z][A-Z0-9_]*$/.test(String(crudo.variable_si ?? "")) ? crudo.variable_si : "ARQ_SI";
  return {
    nombre: String(crudo.nombre ?? "guardia"),
    variable_si: variable,
    bloquear_sin_variable: crudo.bloquear_sin_variable === true,
    pedir_si: compilar(crudo.pedir_si, "pedir_si"),
    negar_siempre: compilar(crudo.negar_siempre, "negar_siempre"),
    errores,
  };
}

/**
 * El texto contra el que se prueba cada tipo de regla:
 *   - bash: el comando completo.
 *   - mcp: «nombre_de_la_herramienta» + espacio + sus argumentos en JSON (así una regla puede mirar la URL que recibe
 *     un navegador por MCP). Para mirar solo el nombre, ancla el patrón con `^mcp__` y termina con `(?=[_\s])`.
 *   - escritura: la ruta + salto de línea + el texto que se escribe (Write/Edit/NotebookEdit).
 */
export function textoPara(tipo, entrada) {
  const nombre = String(entrada?.tool_name ?? "");
  const args = entrada?.tool_input ?? {};
  if (tipo === "bash") return nombre === "Bash" && typeof args.command === "string" ? args.command : null;
  if (tipo === "mcp") {
    if (!nombre.startsWith("mcp__")) return null;
    let json = "";
    try { json = JSON.stringify(args); } catch { json = ""; }
    return `${nombre} ${json}`;
  }
  if (tipo === "escritura") {
    if (!HERRAMIENTAS_ESCRITURA.has(nombre)) return null;
    const ruta = String(args.file_path ?? args.notebook_path ?? "");
    const texto = [args.content, args.new_string, args.new_source, ...(Array.isArray(args.edits) ? args.edits.map((e) => e?.new_string) : [])].filter((x) => typeof x === "string").join("\n");
    return `${ruta}\n${texto}`;
  }
  return null;
}

/** La primera regla de la lista que casa con la entrada, o null. */
export function primeraQueCasa(lista, entrada) {
  for (const r of lista) {
    const t = textoPara(r.tipo, entrada);
    if (t !== null && r.re.test(t)) return r;
  }
  return null;
}

/** ¿Nadie puede contestar un «ask»? Modos sin preguntas o una corrida sin persona (`claude -p`, SDK). */
export function sinPersona(entrada, env = process.env) {
  const modo = String(entrada?.permission_mode ?? "");
  if (modo === "bypassPermissions" || modo === "dontAsk") return `el modo «${modo}» aprueba sin preguntar`;
  // En modo `auto` un clasificador puede contestar los permisos en lugar de la persona: para un «ask» de estas reglas
  // no hay garantía de que lo vea un humano, así que se trata igual que un modo sin preguntas.
  if (modo === "auto") return "el modo «auto» puede aprobar sin que lo veas tú";
  if (env.ARQ_NO_INTERACTIVO === "1") return "esta corrida no es interactiva";
  if (/^sdk/i.test(String(env.CLAUDE_CODE_ENTRYPOINT ?? ""))) return "esta corrida no es interactiva (claude -p o SDK)";
  return null;
}

/** ¿El comando trae la variable del «sí» (p. ej. `ARQ_SI=1`) como asignación? */
export function traeVariableSi(comando, variable) {
  return new RegExp(`(?:^|[\\s;&|(])${variable}=(?:1|si|sí|yes|true)(?=\\s)`, "i").test(String(comando ?? ""));
}

/**
 * Decide qué hacer con una entrada. Devuelve { decision: "pasa" | "bloquea" | "niega" | "pide", motivo }.
 *   - bloquea: protección de llaves (el hook sale con 2).
 *   - niega: negar_siempre, o un pedir_si cuando nadie puede contestar (JSON deny).
 *   - pide: pedir_si con una persona delante (JSON ask).
 */
export function decidir(entrada, { reglas = cargarReglas(), env = process.env } = {}) {
  const llaves = revisarLlaves(entrada);
  if (llaves) return { decision: "bloquea", motivo: `${reglas.nombre}: las llaves no son para Claude. ${llaves}` };
  const negada = primeraQueCasa(reglas.negar_siempre, entrada);
  if (negada) return { decision: "niega", regla: negada.id, motivo: `${reglas.nombre} [${negada.id}]: ${negada.motivo}` };
  const pedida = primeraQueCasa(reglas.pedir_si, entrada);
  if (!pedida) return { decision: "pasa", motivo: null };
  const v = reglas.variable_si;
  const conSi = pedida.tipo !== "bash" || traeVariableSi(entrada?.tool_input?.command, v);
  const base = `${reglas.nombre} [${pedida.id}]: ${pedida.motivo}`;
  const nadie = sinPersona(entrada, env);
  if (nadie) return { decision: "niega", regla: pedida.id, motivo: `${base} Esto necesita la aprobación de una persona y ${nadie}: se niega. Corre la sesión en modo normal y apruébalo tú.` };
  if (!conSi && reglas.bloquear_sin_variable)
    return { decision: "niega", regla: pedida.id, motivo: `${base} Primero enséñale a la persona el borrador (qué, dónde, cuánto cuesta) y espera su «sí» en este turno. Con ese sí, repite el comando con ${v}=1 delante.` };
  const aviso = pedida.tipo !== "bash" ? "" : conSi ? ` Claude marcó ${v}=1: dice que ya le diste tu «sí».` : ` Claude no marcó ${v}=1: no hay constancia de que lo hayas pedido.`;
  const corto = (() => {
    const t = pedida.tipo === "bash" ? String(entrada?.tool_input?.command ?? "") : String(entrada?.tool_name ?? "");
    return t.length > 300 ? t.slice(0, 300) + "…" : t;
  })();
  return { decision: "pide", regla: pedida.id, motivo: `${base}${aviso} Apruébalo solo si tú lo pediste: ${corto}` };
}

const salidaHook = (decision, motivo) => JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: decision, permissionDecisionReason: motivo } });

// ---------------------------------------------------------------------------------------------------------------------
// 3. CLI
// ---------------------------------------------------------------------------------------------------------------------

/** ¿Existe la llave? Mira el entorno y el .env de la carpeta actual. Nunca devuelve el valor. */
export function hayLlave(nombre, cwd = process.cwd(), env = process.env) {
  if (env[nombre]?.trim()) return true;
  const archivo = path.join(cwd, ".env");
  if (!fs.existsSync(archivo)) return false;
  const re = new RegExp(`^\\s*(?:export\\s+)?${nombre}\\s*=\\s*["']?([^"'\\s#]+)`, "m");
  return re.test(fs.readFileSync(archivo, "utf8"));
}

const AYUDA = `guardia.mjs — la guardia de la serie Architect (hook PreToolUse).

Uso:
  node guardia.mjs                    lee la entrada del hook por stdin (así la llama hooks/hooks.json)
  node guardia.mjs --revisar NOMBRE   dice «sí» o «no» si la llave está puesta (nunca imprime el valor)
  node guardia.mjs --reglas [--json]  valida y lista las reglas de guardia-reglas.json
  node guardia.mjs --help             esta ayuda

Salida como hook: 0 = pasa (o JSON con "ask"/"deny" en stdout), 2 = bloqueado por las llaves (motivo en stderr).
Salida de --revisar: 0 = sí está, 1 = falta, 2 = error de uso. Salida de --reglas: 0 = todas compilan, 1 = alguna no.
Variables: ARQ_GUARDIA_REGLAS (otra ruta de reglas), ARQ_NO_INTERACTIVO=1 (trata la corrida como sin persona).
`;

async function principal() {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) { process.stdout.write(AYUDA); return; }
  if (argv[0] === "--revisar") {
    const nombre = argv[1] ?? "";
    if (!/^[A-Z][A-Z0-9_]*$/.test(nombre)) {
      process.stderr.write("uso: guardia.mjs --revisar NOMBRE_EN_MAYUSCULAS\n");
      process.exit(2);
    }
    const hay = hayLlave(nombre);
    process.stdout.write(hay ? `sí: ${nombre} está configurada\n` : `no: falta ${nombre} (ponla en el archivo .env; mira env.example)\n`);
    process.exit(hay ? 0 : 1);
  }
  if (argv[0] === "--reglas") {
    const r = cargarReglas();
    const resumen = (l) => l.map((x) => ({ id: x.id, tipo: x.tipo, patron: x.re.source, motivo: x.motivo }));
    if (argv.includes("--json")) {
      process.stdout.write(JSON.stringify({ ruta: rutaReglas(), nombre: r.nombre, variable_si: r.variable_si, pedir_si: resumen(r.pedir_si), negar_siempre: resumen(r.negar_siempre), errores: r.errores }, null, 2) + "\n");
    } else {
      process.stdout.write(`Reglas de ${r.nombre} (${rutaReglas()})\nVariable del sí: ${r.variable_si}\n`);
      process.stdout.write(`\nPide aprobación (${r.pedir_si.length}):\n${r.pedir_si.map((x) => `  - ${x.id} [${x.tipo}]`).join("\n")}\n`);
      process.stdout.write(`\nNiega siempre (${r.negar_siempre.length}):\n${r.negar_siempre.map((x) => `  - ${x.id} [${x.tipo}]`).join("\n")}\n`);
      if (r.errores.length) process.stdout.write(`\nErrores:\n${r.errores.map((e) => `  - ${e}`).join("\n")}\n`);
    }
    process.exit(r.errores.length ? 1 : 0);
  }
  if (argv.length) { process.stderr.write(`Opción desconocida: ${argv[0]}\n\n${AYUDA}`); process.exit(2); }

  let entrada;
  try {
    const trozos = [];
    for await (const t of process.stdin) trozos.push(t);
    entrada = JSON.parse(Buffer.concat(trozos).toString("utf8"));
  } catch {
    process.exit(0);
  }
  if (!entrada || typeof entrada !== "object") process.exit(0);
  const reglas = cargarReglas();
  if (reglas.errores.length) process.stderr.write(`guardia: reglas con errores (se saltan): ${reglas.errores.join("; ")}\n`);
  const { decision, motivo } = decidir(entrada, { reglas });
  if (decision === "bloquea") { process.stderr.write(`Bloqueado por ${motivo}\n`); process.exit(2); }
  if (decision === "niega") { process.stdout.write(salidaHook("deny", motivo)); process.exit(0); }
  if (decision === "pide") { process.stdout.write(salidaHook("ask", motivo)); process.exit(0); }
  process.exit(0);
}

// Se compara la ruta real: si el plugin vive detrás de un enlace simbólico, la ruta de argv y la del módulo difieren y
// la guardia no correría nunca, en silencio. fileURLToPath y no `new URL(…).pathname`: con espacios o acentos (como
// «Arquitecto Herramientas ») el pathname viene codificado (%20) y nunca coincidiría.
const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) principal();
