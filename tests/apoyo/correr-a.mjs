// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// Ayudas para las pruebas de escaner, noticias, entrada, salida, simulador y riesgo: corre un script como proceso
// aparte (sin llaves en el entorno) y arma proyectos temporales con límites de ejemplo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DIA = '2026-12-11';

export function script(skill) { return path.join(RAIZ, 'skills', skill, 'scripts', `${skill}.mjs`); }

export function correr(skill, args, { env = {}, input } = {}) {
  const limpio = { ...process.env };
  for (const k of ['ALPACA_API_KEY', 'ALPACA_SECRET_KEY', 'ALPACA_FEED', 'SEC_USER_AGENT']) delete limpio[k];
  const r = spawnSync(process.execPath, [script(skill), ...args], { encoding: 'utf8', env: { ...limpio, ...env }, input, timeout: 60000 });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* no era JSON */ }
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

export function proyectoTemporal({ limites = true, cambios = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dta-'));
  if (limites) {
    const base = {
      v: 1, paper: true, require_stop: true,
      cuenta: { moneda: 'USD', capital: 10000, colchon_efectivo_pct: 5, destino: 'cuaderno' },
      permisos: { cortos: false, margen: false, opciones: false, cripto: false, fraccionarias: false },
      riesgo: { por_operacion_pct: 0.5, por_dia_pct: 1.5, posicion_max_pct: 25, r_minimo: 1.3, operaciones_por_dia: 2,
        pausa_tras_racha: { perdidas_seguidas: 2, minutos: 30 } },
      horario: { zona_persona: 'America/Bogota', entradas_desde: '09:40', entradas_hasta: '11:30', minutos_antes_del_cierre: 15, tiempo_max_min: 120 },
      tamano: { si_sin_ventaja: 'mitad', si_en_contra: 'nada', tras_mala_racha: 'mitad' },
      real: { operaciones_papel_minimas: 40, confirmado_por_la_persona_el: null },
      pdt: { cuenta_de_margen_eeuu: false, verificado_el: null },
      bloqueados: [],
    };
    const l = profundo(base, cambios);
    escribir(dir, 'memoria/limites.json', JSON.stringify(l, null, 2));
  }
  return dir;
}

function profundo(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] ? profundo(a[k], v) : v;
  return out;
}

export function escribir(dir, rel, contenido) {
  const ruta = path.join(dir, rel);
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, typeof contenido === 'string' ? contenido : JSON.stringify(contenido, null, 2));
  return ruta;
}

export function leer(dir, rel) { return JSON.parse(fs.readFileSync(path.join(dir, rel), 'utf8')); }

export function sesion(rel) { return `trabajo/${DIA}-sesion/${rel}`; }
