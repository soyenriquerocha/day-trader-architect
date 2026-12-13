// Copyright (c) 2026 Enrique Rocha (@soyenriquerocha) · tododeia.com
// SPDX-License-Identifier: MIT
// Pruebas de noticias: lector de RSS y Atom, deduplicación y olvido a 21 días, cada etiqueta, semáforo de 8-K,
// «se mueve» con y sin ATR, falta de SEC_USER_AGENT y --offline completo. Sin red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { correr, proyectoTemporal, leer, sesion, script } from './apoyo/correr-a.mjs';

const { leerFeed, itemsDe, etiquetar, semaforo, etiquetaDe8k, filtrarVistos, seMueve, ETIQUETAS, ITEMS_8K, agenteParaRss, UA_NEUTRO } = await import(script('noticias'));

test('lector RSS: bien formado, con CDATA y vacío', () => {
  const rss = `<rss><channel><item><title><![CDATA[Uno & dos]]></title><link>https://a.invalid/1</link><pubDate>Fri, 11 Dec 2026 15:00:00 GMT</pubDate></item>
  <item><title>Tres</title><link>https://a.invalid/3</link></item></channel></rss>`;
  const r = leerFeed(rss);
  assert.equal(r.length, 2);
  assert.equal(r[0].titulo, 'Uno & dos');
  assert.equal(r[0].fecha, '2026-12-11T15:00:00.000Z');
  assert.equal(r[1].fecha, null);
  assert.deepEqual(leerFeed('<rss><channel></channel></rss>'), []);
  assert.deepEqual(leerFeed(''), []);
});

test('lector Atom: enlace en href, resumen e ítems del 8-K', () => {
  const atom = `<feed><entry><title>8-K - Zeta (1) (Filer)</title><link rel="alternate" href="https://a.invalid/x-index.htm"/>
  <summary type="html"><![CDATA[<b>Filed:</b> 2026-12-11 Items 2.02 and 9.01]]></summary><updated>2026-12-11T16:31:00-05:00</updated></entry></feed>`;
  const [e] = leerFeed(atom);
  assert.equal(e.enlace, 'https://a.invalid/x-index.htm');
  assert.deepEqual(itemsDe(e.resumen), ['2.02', '9.01']);
  assert.equal(e.fecha, '2026-12-11T21:31:00.000Z');
});

test('cada etiqueta tiene al menos 6 términos y se reconoce', () => {
  assert.equal(ETIQUETAS.length, 8);
  for (const [, palabras] of ETIQUETAS) assert.ok(palabras.length >= 6);
  const casos = {
    resultados: 'La empresa reporta ingresos récord', pronostico: 'Company raises guidance for 2027', analistas: 'Analista eleva el precio objetivo',
    'fusiones-y-compras': 'Anuncian fusión con su rival', dinero: 'Aprueba recompra de acciones', gente: 'Renuncia el director financiero',
    'legal-y-reguladores': 'Enfrenta demanda colectiva', operacion: 'Firma contrato con el gobierno',
  };
  for (const [etiqueta, titular] of Object.entries(casos)) assert.equal(etiquetar(titular), etiqueta, titular);
  assert.equal(etiquetar('Un día cualquiera'), 'otro');
});

test('semáforo de 8-K en dos niveles', () => {
  assert.equal(semaforo(['4.02', '9.01']), 'rojo');
  assert.equal(semaforo(['2.02', '9.01']), 'ambar');
  assert.equal(semaforo(['8.01']), null);
  assert.equal(ITEMS_8K.filter((x) => x.nivel === 'rojo').length, 3);
  assert.equal(etiquetaDe8k(['5.02'], ''), 'gente');
});

test('deduplicación y olvido a los 21 días', () => {
  const ahora = '2026-12-11T20:00:00.000Z';
  const items = [{ id: 'a' }, { id: 'b' }];
  const vistos = { a: '2026-12-10T10:00:00.000Z', viejo: '2026-11-01T00:00:00.000Z' };
  const r = filtrarVistos(items, vistos, ahora);
  assert.deepEqual(r.items.map((i) => i.id), ['b']);
  assert.ok(!('viejo' in r.vistos));
  assert.ok('b' in r.vistos);
  const todo = filtrarVistos(items, vistos, ahora, true);
  assert.deepEqual(todo.items.map((i) => [i.id, i.es_nuevo]), [['a', false], ['b', true]]);
  // Algo visto hace 22 días vuelve a ser nuevo.
  assert.equal(filtrarVistos([{ id: 'a' }], { a: '2026-11-19T00:00:00.000Z' }, ahora).items.length, 1);
});

test('se mueve: con ATR y sin ATR', () => {
  assert.equal(seMueve({ precio: 41.0, cierre_previo: 40.0 }, 1.0).mueve, true);
  assert.equal(seMueve({ precio: 40.5, cierre_previo: 40.0 }, 1.0).mueve, false);
  const sin = seMueve({ precio: 41.7, cierre_previo: 40.0 }, NaN);
  assert.equal(sin.base, 'pct');
  assert.equal(sin.mueve, true);
  assert.equal(seMueve({ precio: 41.0, cierre_previo: 40.0 }, NaN).mueve, false);
  assert.equal(seMueve({ precio: null, cierre_previo: 40 }, 1), null);
});

test('sin SEC_USER_AGENT sale con 2 y explica cómo ponerlo', () => {
  const p = proyectoTemporal();
  const r = correr('noticias', ['--simbolos', 'ZZAA', '--proyecto', p]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /SEC_USER_AGENT/);
  assert.match(r.stderr, /correo/);
});

test('ítems 8-K en el formato real de EDGAR (uno por renglón) y en lista corta', () => {
  const xml = `<feed><entry><title>8-K - Ejemplo (Filer)</title><updated>2026-12-11T08:15:00-05:00</updated>
  <summary type="html">&lt;b&gt;Filed:&lt;/b&gt; 2026-12-11 &lt;b&gt;AccNo:&lt;/b&gt; 1 &lt;br&gt;Item 2.02: Results of Operations and Financial Condition&lt;br&gt;Item 4.02: Non-Reliance on Previously Issued Financial Statements</summary></entry></feed>`;
  const [e] = leerFeed(xml);
  assert.doesNotMatch(e.resumen, /<b>|&lt;/);
  assert.deepEqual(itemsDe(e.resumen), ['2.02', '4.02']);
  assert.equal(semaforo(itemsDe(e.resumen)), 'rojo');
  assert.deepEqual(itemsDe('Items 4.02, 9.01'), ['4.02', '9.01']);
});

test('el léxico casa palabras completas, no pedazos', () => {
  assert.equal(etiquetar('Apple steps up its game'), 'otro');
  assert.equal(etiquetar('Second quarter of calm'), 'otro');
  assert.equal(etiquetar('Q3 EPS beats estimates'), 'resultados');
  assert.equal(etiquetar('SEC opens a probe'), 'legal-y-reguladores');
});

test('--offline en otra fecha: los avisos de ejemplo se recorren a la sesión pedida', () => {
  const p = proyectoTemporal();
  const r = correr('noticias', ['--offline', '--ahora', '2027-03-15 17:00', '--proyecto', p, '--json']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.json.items.find((i) => i.semaforo === 'rojo')?.simbolo, 'ZZAC');
  assert.ok(r.json.items.every((i) => !i.fecha_ny || i.fecha_ny >= '2027-03-12'));
});

test('--offline completo: escribe noticias.json, marca rojo y ámbar, y la segunda vez no repite', () => {
  const p = proyectoTemporal();
  const r = correr('noticias', ['--offline', '--ahora', '2026-12-11 17:00', '--proyecto', p, '--json']);
  assert.equal(r.code, 0, r.stderr);
  const n = leer(p, sesion('noticias.json'));
  assert.equal(n.fuente, 'ejemplo');
  const rojo = n.items.find((i) => i.semaforo === 'rojo');
  assert.equal(rojo.simbolo, 'ZZAC');
  assert.ok(n.items.some((i) => i.semaforo === 'ambar' && i.simbolo === 'ZZAA'));
  assert.ok(n.items.every((i) => i.hora_ny && i.url));
  assert.ok(!n.items.some((i) => i.titular.includes('2026-10-02')), 'lo viejo queda fuera de la ventana');
  assert.ok(Array.isArray(n.se_mueven));
  const otra = correr('noticias', ['--offline', '--ahora', '2026-12-11 17:10', '--proyecto', p, '--json']);
  assert.equal(otra.json.items.length, 0);
  const todo = correr('noticias', ['--offline', '--ahora', '2026-12-11 17:10', '--proyecto', p, '--json', '--todo']);
  assert.equal(todo.json.items.length, n.items.length);
});

test('errores de uso y ayuda', () => {
  assert.equal(correr('noticias', ['--help']).code, 0);
  assert.equal(correr('noticias', ['--offline', '--desde', 'ayer', '--simbolos', 'ZZAA']).code, 2);
  assert.equal(correr('noticias', ['--inventada']).code, 2);
});

test('el contacto de SEC_USER_AGENT solo va a sec.gov; los demás RSS reciben un agente neutro', () => {
  const antes = process.env.SEC_USER_AGENT;
  process.env.SEC_USER_AGENT = 'Persona Ejemplo persona@example.com';
  try {
    assert.equal(agenteParaRss('https://www.sec.gov/news/pressreleases.rss'), 'Persona Ejemplo persona@example.com');
    assert.equal(agenteParaRss('https://www.federalreserve.gov/feeds/press_all.xml'), UA_NEUTRO);
    assert.equal(agenteParaRss('https://sec.gov.ejemplo.com/rss'), UA_NEUTRO);
    assert.doesNotMatch(UA_NEUTRO, /@/);
  } finally {
    if (antes === undefined) delete process.env.SEC_USER_AGENT; else process.env.SEC_USER_AGENT = antes;
  }
});
