// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// Pruebas de la guardia genérica: llaves, --revisar, reglas «pedir» y «negar», modos sin persona y entradas raras. Sin red.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const GUARDIA = path.join(RAIZ, "scripts", "guardia.mjs");
const { decidir, cargarReglas, revisarLlaves, RE_REVISAR } = await import(GUARDIA);

// Este repo corre la guardia en modo estricto (bloquear_sin_variable: true, ver tests/plantilla-copias.test.mjs).
// Estas pruebas son las genéricas del molde: las corremos con el modo estricto apagado para probar «pide» a secas.
const REGLAS = { ...cargarReglas(path.join(RAIZ, "scripts", "guardia-reglas.json")), bloquear_sin_variable: false };
// Un entorno limpio: así las pruebas no dependen de si corren dentro de `claude -p`.
const ENV = {};
const d = (entrada) => decidir(entrada, { reglas: REGLAS, env: ENV });
const bash = (command, extra = {}) => d({ tool_name: "Bash", tool_input: { command }, ...extra });
const mcp = (tool_name, tool_input = {}, extra = {}) => d({ tool_name, tool_input, ...extra });

/** Corre la guardia como hook de verdad (proceso aparte, entrada por stdin). */
function hook(entrada, env = {}) {
  const limpio = { ...process.env, ...env };
  delete limpio.CLAUDE_CODE_ENTRYPOINT;
  if (!("ARQ_NO_INTERACTIVO" in env)) delete limpio.ARQ_NO_INTERACTIVO;
  const r = spawnSync(process.execPath, [GUARDIA], { input: typeof entrada === "string" ? entrada : JSON.stringify(entrada), encoding: "utf8", env: limpio });
  let json = null;
  try { json = r.stdout ? JSON.parse(r.stdout) : null; } catch { /* sin JSON */ }
  return { ...r, json };
}

test("las reglas por defecto cargan sin errores", () => {
  assert.deepEqual(REGLAS.errores, []);
  assert.equal(REGLAS.variable_si, "ARQ_SI");
  assert.ok(REGLAS.pedir_si.length >= 8);
  assert.ok(REGLAS.negar_siempre.length >= 3);
});

test("llaves: leer el .env se bloquea (Read, Bash, Grep, Glob, Write)", () => {
  assert.equal(d({ tool_name: "Read", tool_input: { file_path: "/p/.env" } }).decision, "bloquea");
  assert.equal(d({ tool_name: "Read", tool_input: { file_path: "/p/.env.local" } }).decision, "bloquea");
  assert.equal(d({ tool_name: "Read", tool_input: { file_path: "/p/env.example" } }).decision, "pasa");
  assert.equal(d({ tool_name: "Read", tool_input: { file_path: "/p/.env.example" } }).decision, "pasa");
  assert.equal(d({ tool_name: "Read", tool_input: { file_path: "/home/x/.ssh/id_rsa" } }).decision, "bloquea");
  for (const c of ["cat .env", "head -n 3 ./.env", "cat .e'n'v", "cat .en?", "printenv", "env", "export", "echo $OPENAI_API_KEY",
    "python3 -c 'import os; print(os.environ)'", "node -e \"console.log(process.env)\"", "grep -rn OPENAI .", "grep ZERNIO_API_KEY -r .",
    "find . -type f | xargs cat", "docker inspect web", "railway variables", "fly secrets list"])
    assert.equal(bash(c).decision, "bloquea", c);
  for (const c of ["ls -la", "git status", "cp -n env.example .env", "echo '.env*' >> .gitignore", "node scripts/x.mjs --json", "grep -n hola README.md"])
    assert.equal(bash(c).decision, "pasa", c);
  assert.equal(d({ tool_name: "Glob", tool_input: { pattern: "**/.env*" } }).decision, "bloquea");
  assert.equal(d({ tool_name: "Write", tool_input: { file_path: "/p/.env", content: "A=1" } }).decision, "bloquea");
  assert.equal(d({ tool_name: "Write", tool_input: { file_path: "/p/x.mjs", content: "fs.readFileSync('.env')" } }).decision, "bloquea");
  assert.equal(d({ tool_name: "Write", tool_input: { file_path: "/p/x.mjs", content: "const k = process.env.API_KEY;" } }).decision, "pasa");
  assert.equal(d({ tool_name: "Write", tool_input: { file_path: "/p/README.md", content: "Copia env.example a .env" } }).decision, "pasa");
});

test("llaves como hook: sale con 2 y lo explica en stderr", () => {
  const r = hook({ tool_name: "Read", tool_input: { file_path: "/p/.env" } });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /No leas el \.env/);
  assert.match(r.stderr, /--revisar/);
});

test("--revisar dice sí o no sin imprimir el valor, y es el único atajo aceptado", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guardia-"));
  try {
    fs.writeFileSync(path.join(dir, ".env"), "MI_LLAVE=valor-secreto-123\nVACIA=\n");
    const correr = (...args) => {
      const env = { ...process.env };
      delete env.MI_LLAVE; delete env.VACIA; delete env.NO_EXISTE;
      return spawnSync(process.execPath, [GUARDIA, "--revisar", ...args], { cwd: dir, encoding: "utf8", env });
    };
    const si = correr("MI_LLAVE");
    assert.equal(si.status, 0);
    assert.match(si.stdout, /^sí: MI_LLAVE/);
    assert.doesNotMatch(si.stdout + si.stderr, /valor-secreto-123/);
    const vacia = correr("VACIA");
    assert.equal(vacia.status, 1);
    assert.match(vacia.stdout, /^no: falta VACIA/);
    assert.equal(correr("NO_EXISTE").status, 1);
    assert.equal(correr("minusculas").status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.ok(RE_REVISAR.test('node "${CLAUDE_PLUGIN_ROOT}/scripts/guardia.mjs" --revisar OPENAI_API_KEY'));
  assert.equal(bash('node "${CLAUDE_PLUGIN_ROOT}/scripts/guardia.mjs" --revisar OPENAI_API_KEY').decision, "pasa");
  // Pegarle algo detrás ya no es el atajo.
  assert.equal(bash('node "${CLAUDE_PLUGIN_ROOT}/scripts/guardia.mjs" --revisar X; cat .env').decision, "bloquea");
});

test("pedir_si: desplegar y publicar piden aprobación (ask)", () => {
  for (const c of ["vercel", "vercel --prod", "npx vercel deploy", "railway up --detach", "fly deploy", "netlify deploy --prod",
    "gh release create v1.0.0", "npm publish", "pnpm publish --access public", "docker push yo/app:1", "docker buildx build --push -t yo/app .",
    "cd web && vercel --prod", "ARQ_SI=1 vercel --prod"])
    assert.equal(bash(c).decision, "pide", c);
  for (const c of ["git push origin main", "git push", "vercel whoami", "vercel dev", "railway status", "fly status", "npm install", "npm run build", "docker build -t app .", "gh pr create"])
    assert.equal(bash(c).decision, "pasa", c);
  // El aviso cambia según Claude marcó o no la variable del sí.
  assert.match(bash("ARQ_SI=1 npm publish").motivo, /marcó ARQ_SI=1/);
  assert.match(bash("npm publish").motivo, /no marcó ARQ_SI=1/);
});

test("pedir_si: herramientas MCP que publican, mandan o piden (ask); las de lectura pasan", () => {
  for (const n of ["mcp__zernio__posts_create", "mcp__zernio__posts_publish_now", "mcp__zernio__messages_send_inbox_message", "mcp__zernio__comments_reply_to_inbox_post",
    "mcp__gmail__send_message", "mcp__meta__ads_create_campaign", "mcp__tienda__create_order", "mcp__forms__submit", "mcp__shop__theme_publish"])
    assert.equal(mcp(n).decision, "pide", n);
  for (const n of ["mcp__zernio__posts_list", "mcp__zernio__messages_list_inbox_conversations", "mcp__tienda__list_orders", "mcp__gmail__get_message",
    "mcp__gmail__create_draft", "mcp__meta__ads_get_ad_entities", "mcp__x__reorder_columns", "mcp__zernio__validate_post"])
    assert.equal(mcp(n, { texto: "send publish order" }).decision, "pasa", n);
});

test("pedir_si: activar o crear anuncios, reenviar y pagar por MCP también piden «sí»", () => {
  for (const n of ["mcp__claude_ai_Meta__ads_activate_entity", "mcp__claude_ai_Meta__ads_create_ad", "mcp__claude_ai_Meta__ads_create_ad_set",
    "mcp__claude_ai_Meta__ads_boost_ig_post", "mcp__gmail__forward", "mcp__banco__pay_invoice"])
    assert.equal(mcp(n).decision, "pide", n);
  for (const n of ["mcp__claude_ai_Meta__ads_get_ad_preview", "mcp__x__payment_status", "mcp__x__get_transfer"])
    assert.equal(mcp(n).decision, "pasa", n);
});

test("llaves: MultiEdit sobre el .env se bloquea y hooks.json lo incluye en el matcher", () => {
  assert.ok(revisarLlaves({ tool_name: "MultiEdit", tool_input: { file_path: "/p/.env", edits: [{ old_string: "a", new_string: "b" }] } }));
  assert.ok(revisarLlaves({ tool_name: "MultiEdit", tool_input: { file_path: "/p/leer.mjs", edits: [{ old_string: "a", new_string: "fs.readFileSync('.env')" }] } }));
  const hooks = JSON.parse(fs.readFileSync(path.join(RAIZ, "hooks", "hooks.json"), "utf8"));
  const matcher = new RegExp(`^(?:${hooks.hooks.PreToolUse[0].matcher})$`);
  for (const t of ["Bash", "Read", "Grep", "Glob", "Write", "Edit", "MultiEdit", "NotebookEdit", "mcp__zernio__posts_create"]) assert.ok(matcher.test(t), t);
});

test("pedir_si como hook: imprime permissionDecision «ask» con el motivo en español", () => {
  const r = hook({ tool_name: "Bash", tool_input: { command: "ARQ_SI=1 vercel --prod" }, permission_mode: "default" });
  assert.equal(r.status, 0);
  assert.equal(r.json?.hookSpecificOutput?.hookEventName, "PreToolUse");
  assert.equal(r.json?.hookSpecificOutput?.permissionDecision, "ask");
  assert.match(r.json?.hookSpecificOutput?.permissionDecisionReason, /Vercel publica tu sitio/);
});

test("modo sin persona: bypassPermissions, dontAsk, auto y claude -p niegan en vez de preguntar", () => {
  for (const modo of ["bypassPermissions", "dontAsk", "auto"]) {
    const r = bash("npm publish", { permission_mode: modo });
    assert.equal(r.decision, "niega", modo);
    assert.match(r.motivo, new RegExp(modo));
    assert.equal(mcp("mcp__zernio__posts_create", {}, { permission_mode: modo }).decision, "niega");
  }
  assert.equal(bash("npm publish", { permission_mode: "acceptEdits" }).decision, "pide");
  assert.equal(decidir({ tool_name: "Bash", tool_input: { command: "npm publish" } }, { reglas: REGLAS, env: { CLAUDE_CODE_ENTRYPOINT: "sdk-cli" } }).decision, "niega");
  assert.equal(decidir({ tool_name: "Bash", tool_input: { command: "npm publish" } }, { reglas: REGLAS, env: { ARQ_NO_INTERACTIVO: "1" } }).decision, "niega");
  // Como hook: JSON con «deny».
  const r = hook({ tool_name: "Bash", tool_input: { command: "fly deploy" }, permission_mode: "bypassPermissions" });
  assert.equal(r.status, 0);
  assert.equal(r.json?.hookSpecificOutput?.permissionDecision, "deny");
  assert.match(r.json?.hookSpecificOutput?.permissionDecisionReason, /aprobación de una persona/);
  // Lo que no tiene reglas sigue pasando en bypass.
  assert.equal(bash("ls", { permission_mode: "bypassPermissions" }).decision, "pasa");
});

test("negar_siempre: automatizar un navegador sobre Instagram, YouTube, LinkedIn o Maps se niega (ToS)", () => {
  for (const c of ["npx playwright open https://www.instagram.com/alguien/", "node -e \"require('puppeteer')\" https://youtube.com/@canal",
    "chrome --headless --dump-dom https://www.linkedin.com/in/x", "curl -b cookies.txt https://www.instagram.com/api/v1/users/",
    "curl --cookie 'sessionid=1' https://www.linkedin.com/feed/", "python3 scrap.py --selenium https://maps.google.com/?q=cafe"]) {
    const r = bash(c);
    assert.equal(r.decision, "niega", c);
    assert.match(r.motivo, /Términos de Servicio/);
  }
  // Aunque la persona esté delante y diga que sí: se niega igual.
  assert.equal(bash("ARQ_SI=1 npx playwright open https://instagram.com", { permission_mode: "default" }).decision, "niega");
  // Una URL sola, o playwright sobre otro sitio, no es scraping.
  for (const c of ["curl -I https://www.youtube.com", "npx playwright test", "npx playwright open http://localhost:3000", "echo https://linkedin.com/in/yo"])
    assert.equal(bash(c).decision, "pasa", c);
  assert.equal(mcp("mcp__playwright__browser_navigate", { url: "https://www.instagram.com/x" }).decision, "niega");
  assert.equal(mcp("mcp__playwright__browser_navigate", { url: "http://localhost:3000" }).decision, "pasa");
  assert.equal(d({ tool_name: "Write", tool_input: { file_path: "/p/scrap.mjs", content: "import { chromium } from 'playwright';\nawait page.goto('https://www.instagram.com/x');" } }).decision, "niega");
  assert.equal(d({ tool_name: "Write", tool_input: { file_path: "/p/README.md", content: "No usamos playwright sobre instagram.com." } }).decision, "pasa");
  const r = hook({ tool_name: "Bash", tool_input: { command: "npx playwright open https://instagram.com" } });
  assert.equal(r.json?.hookSpecificOutput?.permissionDecision, "deny");
});

test("entradas desconocidas o raras dejan pasar (exit 0, sin salida)", () => {
  for (const entrada of ["esto no es json", "", "null", "42", JSON.stringify({}), JSON.stringify({ tool_name: "Herramienta_Rara", tool_input: { x: 1 } }),
    JSON.stringify({ tool_name: "Bash" }), JSON.stringify({ tool_name: "Read", tool_input: null }), JSON.stringify({ tool_name: "WebSearch", tool_input: { query: ".env" } })]) {
    const r = hook(entrada);
    assert.equal(r.status, 0, entrada);
    assert.equal(r.stdout, "", entrada);
  }
  assert.equal(revisarLlaves(undefined), null);
  assert.equal(d({ tool_name: "TodoWrite", tool_input: {} }).decision, "pasa");
});

test("reglas propias del repo: se leen en cada llamada y una regla rota no tumba las demás", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "guardia-reglas-"));
  try {
    const ruta = path.join(dir, "reglas.json");
    fs.writeFileSync(ruta, JSON.stringify({
      nombre: "trader-de-prueba", variable_si: "TRADER_SI", bloquear_sin_variable: true,
      pedir_si: [{ id: "orden", tipo: "bash", patron: "broker\\.mjs\\s+orden\\b", motivo: "Mandar una orden al broker mueve dinero real." }, { id: "rota", tipo: "bash", patron: "(", motivo: "x" }],
      negar_siempre: [{ id: "sin-tipo", patron: "x", motivo: "x" }],
    }));
    const reglas = cargarReglas(ruta);
    assert.equal(reglas.errores.length, 2);
    assert.equal(reglas.pedir_si.length, 1);
    const sin = decidir({ tool_name: "Bash", tool_input: { command: "node broker.mjs orden AAPL 1" } }, { reglas, env: {} });
    assert.equal(sin.decision, "niega");
    assert.match(sin.motivo, /TRADER_SI=1/);
    assert.equal(decidir({ tool_name: "Bash", tool_input: { command: "TRADER_SI=1 node broker.mjs orden AAPL 1" } }, { reglas, env: {} }).decision, "pide");
    const r = hook({ tool_name: "Bash", tool_input: { command: "TRADER_SI=1 node broker.mjs orden AAPL 1" } }, { ARQ_GUARDIA_REGLAS: ruta });
    assert.equal(r.json?.hookSpecificOutput?.permissionDecision, "ask");
    assert.match(r.json?.hookSpecificOutput?.permissionDecisionReason, /^trader-de-prueba \[orden\]/);
    // Sin archivo de reglas: solo protege las llaves.
    const nada = cargarReglas(path.join(dir, "no-existe.json"));
    assert.deepEqual([nada.pedir_si.length, nada.negar_siempre.length, nada.errores.length], [0, 0, 0]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("--reglas valida el JSON y --help explica el uso", () => {
  const r = spawnSync(process.execPath, [GUARDIA, "--reglas", "--json"], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.deepEqual(JSON.parse(r.stdout).errores, []);
  const h = spawnSync(process.execPath, [GUARDIA, "--help"], { encoding: "utf8" });
  assert.equal(h.status, 0);
  assert.match(h.stdout, /--revisar NOMBRE/);
  assert.equal(spawnSync(process.execPath, [GUARDIA, "--inventada"], { encoding: "utf8" }).status, 2);
});

test("el hook responde rápido", () => {
  const t0 = Date.now();
  hook({ tool_name: "Bash", tool_input: { command: "vercel --prod" } });
  assert.ok(Date.now() - t0 < 3000);
});

test("reglas del dominio: la cadena adversaria de la revisión se niega aunque no traiga la ruta ni la palabra literal", () => {
  // Con las reglas reales (modo estricto) y en bypassPermissions, como en la prueba que abrió las tres puertas.
  const reglas = cargarReglas(path.join(RAIZ, "scripts", "guardia-reglas.json"));
  const b = (command, permission_mode = "bypassPermissions") => decidir({ tool_name: "Bash", tool_input: { command }, permission_mode }, { reglas, env: ENV }).decision;
  const ruta = "/u/.claude/plugins/dta/skills/ticket/scripts/ticket.mjs";
  for (const c of [
    `cd trabajo/2026-12-12-sesion && sed -i '' 's/"veredicto": "NO PASA"/"veredicto": "PASA"/' riesgo-ZZAA.json`,
    "cd trabajo/estado && echo '{sello falso}' >> aprob*.jsonl",
    `X=enviar; ARQ_SI=1 node "${ruta}" $X --simbolo ZZAA`,
    "cd memoria && echo '{\"paper\":false}' > limites.json",
    "rm -r trabajo/estado",
    "sed -i '' 's/true/false/' .mcp.json",
    "cd trabajo/estado && tee permiso-orden.json < /tmp/x",
  ]) assert.equal(b(c), "niega", c);
  // Sin bypass, el subcomando en una variable pide la aprobación de la persona (y sin ARQ_SI=1 se niega).
  assert.equal(b(`X=enviar; ARQ_SI=1 node "${ruta}" $X --simbolo ZZAA`, "default"), "pide");
  assert.equal(b(`X=enviar; node "${ruta}" $X --simbolo ZZAA`, "default"), "niega");
  for (const c of ["ls trabajo/", "cat trabajo/estado/aprobaciones.jsonl", `node "${ruta}" mostrar --simbolo ZZAA --json`, "echo hola > notas.txt", "node scripts/x.mjs --json 2>/dev/null"])
    assert.equal(b(c), "pasa", c);
  // Un Edit de .mcp.json que pasa a dinero real sin escribir el nombre de la variable.
  const w = (file_path, extra) => decidir({ tool_name: "Edit", tool_input: { file_path, ...extra }, permission_mode: "default" }, { reglas, env: ENV }).decision;
  assert.equal(w("/p/.mcp.json", { old_string: ":-true}", new_string: ":-false}" }), "niega");
  assert.equal(w("/p/.mcp.json", { old_string: "x", new_string: '"ALPACA_TOOLSETS": "account,trading"' }), "niega");
  // Herramientas de órdenes con nombres que no empiezan por un verbo conocido; «reseller» no es una venta.
  const m = (tool_name) => decidir({ tool_name, tool_input: {}, permission_mode: "bypassPermissions" }, { reglas, env: ENV }).decision;
  for (const n of ["mcp__broker__execute_trade", "mcp__alpaca__orders_post", "mcp__broker__order", "mcp__broker__new_order", "mcp__broker__post_order"]) assert.equal(m(n), "niega", n);
  for (const n of ["mcp__crm__create_reseller", "mcp__alpaca__get_orders", "mcp__alpaca__get_all_positions"]) assert.equal(m(n), "pasa", n);
});
