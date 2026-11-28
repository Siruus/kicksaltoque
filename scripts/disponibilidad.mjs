// Kicks al Toque — revisa en la tienda del proveedor qué tallas siguen
// disponibles y a qué precio, y escribe disponibilidad.json.
//
// - La lista de modelos a revisar llega por la variable de entorno FV_MAPA
//   (un secreto del repositorio): { "id-en-la-tienda": ["idProveedor", "color"] }.
//   Así, ni este archivo ni el JSON publicado dicen de dónde sale cada par.
// - En el registro (que es público) solo se imprime el id de la tienda.
// - Si un modelo no se puede revisar, se conserva el dato anterior con su
//   fecha, y la tienda decide si todavía le sirve.

import { readFile, writeFile } from 'node:fs/promises';

const SALIDA = 'disponibilidad.json';
const BASE = 'https://www.futurevisions.pe/futurevisions-pe/product/';
const REFRESCO_MIN_HORAS = 6; // aunque no cambie nada, se reescribe cada 6 h
const PAUSA_MS = 1200;        // entre consultas, para no cargar al proveedor

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

function leerMapa() {
  let mapa;
  try { mapa = JSON.parse(process.env.FV_MAPA || ''); } catch { mapa = null; }
  if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa)) {
    // Sin la lista no hay nada que revisar: se termina sin error para no
    // llenar de avisos la bandeja; la tienda sigue con sus tallas guardadas.
    console.log('Falta el secreto FV_MAPA (o no es un JSON válido). No se revisa nada.');
    process.exit(0);
  }
  const lista = [];
  for (const [id, valor] of Object.entries(mapa)) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) continue;
    const [producto, color] = Array.isArray(valor) ? valor : [valor, ''];
    if (!/^[0-9]{5,12}$/.test(String(producto))) continue;
    lista.push({ id, producto: String(producto), color: typeof color === 'string' ? color : '' });
  }
  return lista;
}

const numero = (texto) => {
  const n = Number(String(texto).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

// "10.5 US", "10,5", "42 EU" -> "US:10.5" / "EU:42"
function clave(talla) {
  const t = String(talla || '').toUpperCase();
  const m = /([0-9]+(?:[.,][0-9]+)?)/.exec(t);
  if (!m) return null;
  const valor = String(Number(m[1].replace(',', '.')));
  return `${/EU/.test(t) ? 'EU' : 'US'}:${valor}`;
}

async function revisar({ producto, color }) {
  const r = await fetch(`${BASE}${producto}/p`, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      'accept': 'text/html,application/xhtml+xml',
      'accept-language': 'es-PE,es;q=0.9',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const html = await r.text();
  const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('sin datos');
  const datos = JSON.parse(m[1])?.props?.pageProps?.productData;
  const variantes = (datos?.variants || []).filter((v) => v && v.attributes && v.attributes.size);
  if (!variantes.length) return { tallas: [], agotado: true, precio: null, oferta: false };

  const delColor = color ? variantes.filter((v) => v.attributes.colorName === color) : [];
  const usar = delColor.length ? delColor : variantes;

  const tallas = new Set();
  let precio = null;
  let oferta = false;
  for (const v of usar) {
    const precios = Array.isArray(v.prices) ? v.prices : [];
    for (const p of precios) {
      const valor = numero(Array.isArray(p.price) ? p.price[0] : p.price);
      if (valor === null) continue;
      if (p.crossed) oferta = true;
      else if (precio === null || valor < precio) precio = valor;
    }
    if (v.isPurchaseable === true) {
      const k = clave(v.attributes.size);
      if (k) tallas.add(k);
    }
  }
  const lista = [...tallas].sort((a, b) => Number(a.split(':')[1]) - Number(b.split(':')[1]));
  return { tallas: lista, agotado: lista.length === 0, precio, oferta };
}

function sinFechas(x) {
  const c = structuredClone(x || {});
  delete c.actualizado;
  for (const p of Object.values(c.productos || {})) delete p.revisado;
  return JSON.stringify(c);
}

const anterior = await readFile(SALIDA, 'utf8').then(JSON.parse).catch(() => ({ productos: {} }));
const ahora = new Date().toISOString();
const productos = {};
let ok = 0;
let fallas = 0;

for (const item of leerMapa()) {
  try {
    const d = await revisar(item);
    productos[item.id] = { ...d, revisado: ahora };
    ok += 1;
    console.log(`ok    ${item.id}: ${d.agotado ? 'agotado' : `${d.tallas.length} tallas`}${d.oferta ? ' (en oferta)' : ''}`);
  } catch (err) {
    fallas += 1;
    // Se guarda el dato anterior (con su fecha) para no borrar información buena.
    if (anterior.productos && anterior.productos[item.id]) productos[item.id] = anterior.productos[item.id];
    console.log(`falla ${item.id}: ${err && err.name === 'TimeoutError' ? 'tiempo agotado' : (err && /^HTTP|^sin datos/.test(err.message) ? err.message : 'error de red')}`);
  }
  await esperar(PAUSA_MS);
}

if (!ok) {
  console.error('No se pudo revisar ningún modelo; no se cambia nada.');
  process.exit(1);
}

const nuevo = { version: 1, actualizado: ahora, productos };
const horas = (Date.parse(ahora) - Date.parse(anterior.actualizado || 0)) / 3.6e6;
if (sinFechas(nuevo) === sinFechas(anterior) && horas < REFRESCO_MIN_HORAS) {
  console.log(`Sin cambios (${ok} revisados, ${fallas} con falla).`);
} else {
  await writeFile(SALIDA, `${JSON.stringify(nuevo, null, 1)}\n`);
  console.log(`Actualizado: ${ok} revisados, ${fallas} con falla.`);
}
