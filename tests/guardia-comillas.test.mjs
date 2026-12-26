// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com · MIT
// Buscar una frase que termina en espacio (`grep -rn "def " src/`) no es buscar en toda la carpeta; y lo que toca el
// archivo de llaves se sigue frenando, con comillas o sin ellas.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COPIAS = ["scripts/guardia.mjs", "plantilla-agente/.claude/hooks/guardia.mjs"];
const PASAN = ['grep -rn "def " src/', 'grep -rn "hola mundo " src/', "rg 'def ' src", 'grep -rn "def main" src/'];
const FRENA = ['grep -rn "def " .', 'grep -rn "X " .env', 'grep "a b" ".env"', 'cat ".env"', 'grep -rn "a b" src/ .'];

for (const copia of COPIAS) {
  test(`${copia}: las búsquedas respetan las comillas`, (t) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "guardia-comillas-"));
    t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
    fs.mkdirSync(path.join(cwd, "src"));
    fs.writeFileSync(path.join(cwd, ".env"), "X=falso\n");
    const sale = (command) => spawnSync(process.execPath, [path.join(RAIZ, copia)], {
      input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd, permission_mode: "default" }),
    }).status;
    for (const c of PASAN) assert.equal(sale(c), 0, c);
    for (const c of FRENA) assert.equal(sale(c), 2, c);
  });
}
