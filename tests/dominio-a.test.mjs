// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// Pruebas comunes de escaner, noticias, entrada, salida, simulador y riesgo: apoyo.mjs y el calendario viajan
// idénticos en cada skill, los datos de ejemplo se reproducen con la misma semilla y solo usan símbolos ficticios,
// el reloj de Nueva York y el calendario funcionan, y cada SKILL.md cumple lo básico. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from './apoyo/correr-a.mjs';
import { generar } from './apoyo/generar-fixtures-a.mjs';

const SKILLS = ['escaner', 'noticias', 'entrada', 'salida', 'simulador', 'riesgo'];
const leerTxt = (...p) => fs.readFileSync(path.join(RAIZ, ...p), 'utf8');
const A = await import(path.join(RAIZ, 'skills', 'escaner', 'scripts', 'apoyo.mjs'));
const CAL = A.cargarCalendario(path.join(RAIZ, 'skills', 'escaner', 'scripts'));

test('apoyo.mjs y calendario-nyse.json son idénticos en cada skill que los trae (y las seis del grupo A los traen)', () => {
  const conScripts = fs.readdirSync(path.join(RAIZ, 'skills')).filter((s) => fs.existsSync(path.join(RAIZ, 'skills', s, 'scripts')));
  for (const archivo of ['apoyo.mjs', 'calendario-nyse.json']) {
    const base = leerTxt('skills', 'escaner', 'scripts', archivo);
    for (const s of SKILLS) assert.equal(leerTxt('skills', s, 'scripts', archivo), base, `${s}/scripts/${archivo}`);
    for (const s of conScripts) {
      if (fs.existsSync(path.join(RAIZ, 'skills', s, 'scripts', archivo))) assert.equal(leerTxt('skills', s, 'scripts', archivo), base, `${s}/scripts/${archivo}`);
    }
  }
});

test('los datos de ejemplo se reproducen y solo usan símbolos ficticios', () => {
  const a = generar(), b = generar();
  assert.deepEqual(a, b);
  for (const [rel, contenido] of Object.entries(a)) {
    assert.equal(leerTxt('skills', rel), contenido, `skills/${rel} no coincide con el generador`);
    for (const m of contenido.matchAll(/"([A-Z]{2,5})"\s*:/g)) assert.match(m[1], /^ZZA[A-E]$/, `${rel}: ${m[1]}`);
  }
});

test('calendario: 20 cerrados, 3 cortos, nombres en español y vigencia', () => {
  assert.equal(CAL.dias.filter((d) => d.tipo === 'cerrado').length, 20);
  assert.equal(CAL.dias.filter((d) => d.tipo === 'corto').length, 3);
  assert.equal(CAL.vigente_hasta, '2027-12-31');
  assert.equal(A.estadoCalendario(CAL, '2026-12-11').calendario, 'vigente');
  assert.equal(A.estadoCalendario(CAL, '2027-10-20').calendario, 'por-caducar');
  assert.equal(A.estadoCalendario(CAL, '2028-01-03').calendario, 'caducado');
});

test('reloj: día hábil, feriado, cierre corto, fin de semana y horario de verano', () => {
  const e = (t) => A.estadoMercado(A.ahoraNY({ ahora: t }), CAL);
  assert.equal(e('2026-12-11 10:00').abierto, true);
  assert.match(e('2026-12-25 10:00').motivo, /Navidad/);
  assert.equal(e('2026-11-27 12:00').cierra, '13:00');
  assert.equal(e('2026-11-27 13:30').abierto, false);
  assert.match(e('2026-12-12 10:00').motivo, /fin de semana/);
  // 9:30 NY son 14:30 UTC en invierno y 13:30 UTC en verano.
  assert.equal(A.nyAInstante('2026-12-11', '09:30').toISOString(), '2026-12-11T14:30:00.000Z');
  assert.equal(A.nyAInstante('2026-07-10', '09:30').toISOString(), '2026-07-10T13:30:00.000Z');
  assert.equal(A.dosHoras('2026-12-11', '10:10', 'America/Mexico_City'), '10:10 NY (09:10 en tu zona)');
  assert.equal(A.sesionesAntes('2026-11-30', 2, CAL).join(), '2026-11-25,2026-11-27');
});

test('cargarEnv no imprime ni pisa variables existentes', () => {
  const dir = fs.mkdtempSync(path.join(RAIZ, 'tests', '.tmp-env-'));
  try {
    fs.writeFileSync(path.join(dir, '.env'), 'DTA_PRUEBA_X=desde-archivo\nDTA_PRUEBA_Y="otra"\n');
    process.env.DTA_PRUEBA_X = 'ya-estaba';
    A.cargarEnv(dir);
    assert.equal(process.env.DTA_PRUEBA_X, 'ya-estaba');
    assert.equal(process.env.DTA_PRUEBA_Y, 'otra');
  } finally {
    delete process.env.DTA_PRUEBA_X; delete process.env.DTA_PRUEBA_Y;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cada SKILL.md: frontmatter, aviso de cumplimiento, secciones y scripts que existen', () => {
  for (const s of SKILLS) {
    const t = leerTxt('skills', s, 'SKILL.md');
    assert.match(t, new RegExp(`^---\\nname: ${s}\\n`), s);
    const desc = t.match(/description: >-\n([\s\S]*?)\nlicense:/)[1].replace(/\s+/g, ' ').trim();
    assert.ok(desc.length <= 1024, `${s}: description de ${desc.length}`);
    assert.match(desc, /Úsala cuando/);
    assert.match(t, /Esto no es asesoría financiera/);
    assert.match(t, /Sin scraping/);
    for (const sec of ['## Reglas', '## Pasos', '## Cuándo leer más', '## Qué NO hace']) assert.ok(t.includes(sec), `${s}: ${sec}`);
    assert.ok(t.split('\n').length < 500);
    assert.ok((t.match(/Listo cuando/g) || []).length >= 3, `${s}: cada paso con «Listo cuando»`);
    for (const m of t.matchAll(/references\/([\w-]+\.md)/g)) assert.ok(fs.existsSync(path.join(RAIZ, 'skills', s, 'references', m[1])), `${s}: ${m[1]}`);
    assert.ok(fs.existsSync(path.join(RAIZ, 'skills', s, 'scripts', `${s}.mjs`)));
    assert.ok(fs.existsSync(path.join(RAIZ, 'evals', `dispara-${s}-01`, 'prompt.md')));
    assert.ok(fs.existsSync(path.join(RAIZ, 'evals', `dispara-${s}-02`, 'graders', 'uso-la-skill.md')));
  }
});
