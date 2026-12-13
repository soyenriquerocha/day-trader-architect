// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// La guardia que viaja dentro del agente generado debe ser copia byte a byte de scripts/ (CONVENCIONES §8):
// así la carpeta del agente sigue protegida igual aunque se use sin el plugin.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const COPIAS = ["guardia.mjs", "guardia-reglas.json", "puertas.mjs"];

for (const nombre of COPIAS) {
  test(`plantilla-agente/.claude/hooks/${nombre} es idéntico a scripts/${nombre}`, () => {
    const original = fs.readFileSync(path.join(RAIZ, "scripts", nombre));
    const copia = fs.readFileSync(path.join(RAIZ, "plantilla-agente", ".claude", "hooks", nombre));
    assert.ok(original.equals(copia), `Copia ${nombre} otra vez: cp scripts/${nombre} plantilla-agente/.claude/hooks/`);
  });
}

test("las reglas del dominio van en modo estricto y antes de las de base", async () => {
  const { cargarReglas } = await import(path.join(RAIZ, "scripts", "guardia.mjs"));
  const r = cargarReglas(path.join(RAIZ, "scripts", "guardia-reglas.json"));
  assert.deepEqual(r.errores, []);
  assert.equal(r.bloquear_sin_variable, true);
  assert.equal(r.pedir_si[0].id, "ticket-orden");
  assert.equal(r.negar_siempre[0].id, "broker-masivo-mcp");
  const { decidir } = await import(path.join(RAIZ, "scripts", "guardia.mjs"));
  const d = (command) => decidir({ tool_name: "Bash", tool_input: { command }, permission_mode: "default" }, { reglas: r, env: {} }).decision;
  // Sin ARQ_SI=1 un comando de efecto se niega; con ARQ_SI=1 pide tu aprobación.
  assert.equal(d('node "/x/skills/ticket/scripts/ticket.mjs" enviar --simbolo ZZAA'), "niega");
  assert.equal(d('ARQ_SI=1 node "/x/skills/ticket/scripts/ticket.mjs" enviar --simbolo ZZAA'), "pide");
  assert.equal(d('ARQ_SI=1 nohup node "/x/skills/ticket/scripts/ticket.mjs" enviar --simbolo ZZAA &'), "niega");
});

test("la regla de órdenes casa con cualquier forma de escribir el comando", async () => {
  const { cargarReglas, decidir } = await import(path.join(RAIZ, "scripts", "guardia.mjs"));
  const r = cargarReglas(path.join(RAIZ, "scripts", "guardia-reglas.json"));
  const d = (command, permission_mode = "default") => decidir({ tool_name: "Bash", tool_input: { command }, permission_mode }, { reglas: r, env: {} }).decision;
  const variantes = [
    "ARQ_SI=1 node /p/skills/ticket/scripts/ticket.mjs enviar --simbolo ZZAA",
    "ARQ_SI=1 node '/p/skills/ticket/scripts/ticket.mjs' enviar --simbolo ZZAA",
    'ARQ_SI=1 node --no-warnings "/p/skills/ticket/scripts/ticket.mjs" enviar --simbolo ZZAA',
    "ARQ_SI=1 node ticket.mjs cerrar --simbolo ZZAA",
    'ARQ_SI=1 node "/p/ticket.mjs" --simbolo ZZAA cancelar',
    'ARQ_SI=1 node "/p/ticket.mjs" "enviar" --simbolo ZZAA',
  ];
  for (const v of variantes) {
    assert.equal(d(v), "pide", v);
    assert.equal(d(v, "bypassPermissions"), "niega", v);
    assert.equal(d(v.replace("ARQ_SI=1 ", "")), "niega", v);
    assert.equal(d(`${v} & sleep 1`), "niega", v);
    assert.equal(d(`${v}; echo listo`), "niega", v);
  }
  // Leer o buscar en ticket.mjs no es una orden.
  assert.equal(d("grep -n enviar skills/ticket/scripts/ticket.mjs"), "pasa");
  assert.equal(d('node "/p/ticket.mjs" mostrar --simbolo ZZAA'), "pasa");
  // La variable de pruebas nunca la pone Claude; la evidencia de las puertas no se escribe a mano.
  assert.equal(d("ARQ_PRUEBAS=1 ARQ_SI=1 node ticket.mjs enviar --simbolo ZZAA"), "niega");
  assert.equal(d("echo '{}' > trabajo/2026-12-14-sesion/riesgo-ZZAA.json"), "niega");
  const w = (tool_name, file_path) => decidir({ tool_name, tool_input: { file_path, content: "{}", new_string: "{}" }, permission_mode: "default" }, { reglas: r, env: {} }).decision;
  assert.equal(w("Write", "/p/trabajo/2026-12-14-sesion/riesgo-ZZAA.json"), "niega");
  assert.equal(w("Write", "/p/trabajo/estado/operaciones.jsonl"), "niega");
  assert.equal(w("Edit", "/p/trabajo/2026-12-14-sesion/orden-ZZAA.json"), "niega");
  assert.equal(w("Write", "/p/trabajo/2026-12-14-sesion/recibo.md"), "pasa");
  // Órdenes de cualquier broker por MCP: piden aprobación (y en bypass se niegan).
  const m = (tool_name, args = {}, permission_mode = "default") => decidir({ tool_name, tool_input: args, permission_mode }, { reglas: r, env: {} }).decision;
  for (const n of ["mcp__ibkr__placeOrder", "mcp__robinhood__buy_stock", "mcp__alpaca__place_stock_order", "mcp__x__submitOrder"]) {
    assert.equal(m(n), "pide", n);
    assert.equal(m(n, {}, "bypassPermissions"), "niega", n);
  }
  assert.equal(m("mcp__x__closeAllPositions"), "niega");
  assert.equal(m("mcp__x__placeOrder", { side: "sell_short" }), "niega");
  assert.equal(m("mcp__alpaca__get_orders"), "pasa");
});
