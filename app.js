// Kicks al Toque — lógica de la tienda (index.html)

import {
  auth, db,
  onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  sendPasswordResetEmail, sendEmailVerification, updateProfile,
  collection, doc, getDoc, getDocs, setDoc, query, where, limit, writeBatch, serverTimestamp,
} from './firebase-init.js';
import {
  noEnmarcar, h, vaciar, estrellas, limpiar, soles, celular, correoValido, limpiarCorreo, aFecha, fechaCorta,
  primerNombre, nombrePublico, partesTalla, ESTADOS, avisar, mensajeError, cerrarAlClicFuera,
  alDeslizar, fotoTamano, imagenSegura,
} from './util.js?v=2';

noEnmarcar();

const $ = (id) => document.getElementById(id);
const ESPERA_ENTRE_PEDIDOS_MS = 60 * 1000;
const INSTAGRAM = 'https://www.instagram.com/kicksaltoque/';
const WHATSAPP = '51948088743';

const est = {
  productos: [],
  porId: new Map(),
  cargado: false,
  marca: 'todas',
  filtroTallas: new Set(),
  filtroPrecios: new Set(),
  orden: 'destacados',
  vitrina: [],
  indice: 0,
  reproduciendo: true,
  pausaUsuario: false,
  temporizador: null,
  disponibilidad: null,
  usuario: null,
  perfil: null,
  miOpinion: null,
  actual: null,
  talla: null,
  foto: 0,
  alIngresar: null,
  ubigeo: null,
};

const dlgProducto = $('dlg-producto');
const dlgCuenta = $('dlg-cuenta');
const dlgPedido = $('dlg-pedido');
const dlgGracias = $('dlg-gracias');
const dlgOpinion = $('dlg-opinion');
const dlgMisPedidos = $('dlg-mis-pedidos');

/* =====================================================================
   Catálogo
   ===================================================================== */
function normalizarProducto(id, d) {
  if (!d || typeof d.nombre !== 'string' || !d.nombre.trim()) return null;
  if (typeof d.precio !== 'number' || !Number.isFinite(d.precio) || d.precio <= 0) return null;
  const imagenes = (Array.isArray(d.imagenes) ? d.imagenes : []).map(imagenSegura).filter(Boolean).slice(0, 12);
  if (!imagenes.length) return null;
  return {
    id,
    nombre: d.nombre,
    marca: typeof d.marca === 'string' ? d.marca : '',
    precio: d.precio,
    // El precio de tienda ya no se muestra en la página: solo el precio de venta.
    precioTienda: null,
    descripcion: typeof d.descripcion === 'string' ? d.descripcion.slice(0, 3000) : '',
    detalles: (Array.isArray(d.detalles) ? d.detalles : []).filter((x) => typeof x === 'string').slice(0, 20),
    imagenes,
    tallas: (Array.isArray(d.tallas) ? d.tallas : []).filter((x) => typeof x === 'string' && x && x.length <= 30).slice(0, 40),
    tallasCatalogo: [],
    noDisponible: false,
    destacado: d.destacado === true,
    orden: typeof d.orden === 'number' ? d.orden : 999,
  };
}

async function cargarCatalogo() {
  pintarEsqueletos();
  try {
    const [snap, disponibilidad, vitrina] = await Promise.all([
      getDocs(query(collection(db, 'productos'), where('activo', '==', true))),
      leerDisponibilidad(),
      leerVitrina(),
    ]);
    est.disponibilidad = disponibilidad;
    const lista = [];
    snap.forEach((d) => {
      const p = normalizarProducto(d.id, d.data());
      if (p) lista.push(aplicarDisponibilidad(p, disponibilidad));
    });
    lista.sort((a, b) => (a.orden - b.orden) || a.nombre.localeCompare(b.nombre, 'es'));
    est.productos = lista;
    est.porId = new Map(lista.map((p) => [p.id, p]));
    est.cargado = true;
    pintarVitrina(vitrina);
    pintarFiltros();
    pintarPanelFiltros();
    pintarGrilla();
    leerHash();
  } catch (error) {
    console.error('No se pudo cargar el catálogo:', error);
    vaciar($('grilla'),
      h('div', { class: 'grilla-vacia' },
        h('strong', { text: 'No pudimos cargar el catálogo' }),
        'Revisa tu conexión a internet e inténtalo otra vez.',
        h('div', null, h('button', { type: 'button', class: 'btn btn-negro', onclick: cargarCatalogo }, 'Reintentar'))));
  }
}

function pintarEsqueletos() {
  const tarjetas = [];
  for (let i = 0; i < 8; i += 1) {
    tarjetas.push(h('div', { class: 'tarjeta esqueleto', 'aria-hidden': 'true' },
      h('div', { class: 'tarjeta-foto' }),
      h('div', { class: 'linea' }),
      h('div', { class: 'linea corta' })));
  }
  vaciar($('grilla'), tarjetas);
}

function partesPrecio(p) {
  return [h('span', { class: 'precio', text: soles(p.precio) })];
}

function foto(url, lado, alt, extra = {}) {
  return h('img', {
    src: fotoTamano(url, lado),
    alt,
    width: lado,
    height: lado,
    loading: 'lazy',
    decoding: 'async',
    referrerpolicy: 'no-referrer',
    ...extra,
  });
}

/* ---------- Disponibilidad (tallas vigentes en la tienda del proveedor) ---------- */
// disponibilidad.json lo genera cada 30 minutos una tarea automática del
// repositorio. Si falta o está viejo, se usan las tallas del catálogo.
const VIGENCIA_DISPONIBILIDAD_MS = 3 * 24 * 60 * 60 * 1000;

async function leerDisponibilidad(sinCache = false) {
  try {
    const r = await fetch(`disponibilidad.json?t=${Math.floor(Date.now() / 120000)}`, { cache: sinCache ? 'no-store' : 'no-cache' });
    if (!r.ok) return null;
    const d = await r.json();
    if (!d || typeof d !== 'object' || !d.productos || typeof d.productos !== 'object') return null;
    return d;
  } catch {
    return null;
  }
}

// "US 7.5 · EU 40⅔" -> ["US:7.5", "EU:40"]
function clavesTalla(t) {
  const claves = [];
  const us = /US\s*([0-9]+(?:[.,][0-9]+)?)/i.exec(t);
  const eu = /EU\s*([0-9]+(?:[.,][0-9]+)?)/i.exec(t);
  if (us) claves.push(`US:${Number(us[1].replace(',', '.'))}`);
  else if (eu) claves.push(`EU:${Number(eu[1].replace(',', '.'))}`);
  else {
    const n = /([0-9]+(?:[.,][0-9]+)?)/.exec(t);
    if (n) claves.push(`US:${Number(n[1].replace(',', '.'))}`);
  }
  return claves;
}

function datoVigente(disponibilidad, id) {
  const x = disponibilidad && disponibilidad.productos ? disponibilidad.productos[id] : null;
  if (!x || typeof x !== 'object' || !Array.isArray(x.tallas)) return null;
  const fecha = Date.parse(x.revisado || '');
  if (!Number.isFinite(fecha) || Date.now() - fecha > VIGENCIA_DISPONIBILIDAD_MS) return null;
  return x;
}

function aplicarDisponibilidad(p, disponibilidad) {
  p.tallasCatalogo = p.tallas;
  const x = datoVigente(disponibilidad, p.id);
  if (!x) return p;
  const hay = new Set(x.tallas.filter((k) => typeof k === 'string'));
  p.tallas = p.tallasCatalogo.filter((t) => clavesTalla(t).some((k) => hay.has(k)));
  if (typeof x.precio === 'number' && x.precio > 0) {
    // Si en tienda ahora cuesta menos que aquí, el modelo se pausa hasta revisarlo.
    if (x.precio <= p.precio) {
      p.tallas = [];
      p.noDisponible = true;
    }
  }
  return p;
}

// Justo antes de enviar un pedido se vuelve a mirar si la talla sigue.
async function tallaSigueDisponible(p, talla) {
  const d = await leerDisponibilidad(true);
  const x = datoVigente(d, p.id);
  if (!x) return true;
  if (typeof x.precio === 'number' && x.precio <= p.precio) return false;
  const hay = new Set(x.tallas);
  return clavesTalla(talla).some((k) => hay.has(k));
}

/* ---------- Vitrina (panel publicitario) ---------- */
const INTERVALO_VITRINA_MS = 3500;
const RUTA_VITRINA = /^img\/hero\/[a-z0-9-]+\.(?:jpg|webp|png)$/;
const FOCO_VITRINA = /^\d{1,3}% \d{1,3}%$/;
const reducirMovimiento = window.matchMedia('(prefers-reduced-motion: reduce)');

async function leerVitrina() {
  try {
    const r = await fetch('hero.json?v=4', { cache: 'no-cache' });
    if (!r.ok) return [];
    const d = await r.json();
    return Array.isArray(d && d.slides) ? d.slides : [];
  } catch {
    return [];
  }
}

// Cada palabra del nombre aparece por separado (animación del título).
function tituloAnimado(texto) {
  return texto.split(/\s+/).filter(Boolean).flatMap((palabra, i, todas) => {
    const span = h('span', { text: palabra });
    span.style.setProperty('--p', String(i));
    return i < todas.length - 1 ? [span, ' '] : [span];
  });
}

function pintarVitrina(slides) {
  const seccion = $('vitrina');
  const lista = [];
  for (const s of slides) {
    if (!s || typeof s !== 'object') continue;
    const p = est.porId.get(String(s.producto || ''));
    if (!p || !RUTA_VITRINA.test(String(s.imagen || ''))) continue;
    lista.push({
      p,
      imagen: s.imagen,
      imagenMedia: RUTA_VITRINA.test(String(s.imagenMedia || '')) ? s.imagenMedia : '',
      imagenMovil: RUTA_VITRINA.test(String(s.imagenMovil || '')) ? s.imagenMovil : s.imagen,
      titulo: typeof s.titulo === 'string' && s.titulo.trim() ? s.titulo.slice(0, 60) : p.nombre,
      foco: FOCO_VITRINA.test(String(s.foco || '')) ? s.foco : '',
      focoMovil: FOCO_VITRINA.test(String(s.focoMovil || '')) ? s.focoMovil : '',
      alt: typeof s.alt === 'string' ? s.alt.slice(0, 200) : `${p.marca} ${p.nombre}`,
    });
    if (lista.length === 10) break;
  }
  est.vitrina = lista;
  if (!lista.length) {
    seccion.hidden = true;
    return;
  }
  const n = lista.length;
  const movil = window.matchMedia('(max-width: 700px)');
  vaciar($('vitrina-pista'), lista.map((s, i) => {
    const img = h('img', {
      src: s.imagen,
      srcset: s.imagenMedia ? `${s.imagenMedia} 1600w, ${s.imagen} 2400w` : null,
      sizes: s.imagenMedia ? '100vw' : null,
      alt: s.alt, width: 2400, height: 1340, draggable: 'false', decoding: 'async',
      // La primera se pide primero; las demás se descargan enseguida para que
      // ningún cambio quede "en blanco".
      loading: 'eager', fetchpriority: i === 0 ? 'high' : 'low',
    });
    const li = h('li', {
      class: 'vitrina-slide',
      role: 'group',
      'aria-roledescription': 'diapositiva',
      'aria-label': `${i + 1} de ${n}: ${s.titulo}`,
    },
      h('a', { class: 'vitrina-enlace', href: `#p=${encodeURIComponent(s.p.id)}`, draggable: 'false', 'aria-label': `Ver ${s.titulo}` },
        h('picture', { class: 'vitrina-foto' },
          h('source', { media: '(max-width: 700px)', srcset: s.imagenMovil }),
          img),
        h('div', { class: 'vitrina-texto', 'aria-hidden': 'true' },
          h('span', { class: 'vitrina-linea' }),
          h('h2', { class: 'vitrina-titulo' }, tituloAnimado(s.titulo)))));
    const foco = () => {
      const f = movil.matches ? (s.focoMovil || '50% 50%') : (s.foco || '');
      if (f) img.style.setProperty('--foco', f); else img.style.removeProperty('--foco');
    };
    foco();
    movil.addEventListener('change', foco);
    return li;
  }));
  vaciar($('vitrina-puntos'), lista.map((s, i) => h('button', {
    type: 'button', class: 'vitrina-punto', 'aria-label': `Ver ${s.titulo}`,
    onclick: () => { irAVitrina(i); reiniciarVitrina(); },
  }, h('span', { class: 'vitrina-punto-barra' }))));
  const unico = n < 2;
  for (const id of ['vitrina-anterior', 'vitrina-siguiente', 'vitrina-puntos']) $(id).hidden = unico;
  seccion.hidden = false;
  irAVitrina(0, false);
  if (!unico) reiniciarVitrina();
}

function irAVitrina(i, anunciar = true) {
  const n = est.vitrina.length;
  if (!n) return;
  const anterior = est.indice;
  est.indice = ((i % n) + n) % n;
  const slides = [...$('vitrina-pista').children];
  slides.forEach((li, k) => {
    const activo = k === est.indice;
    li.classList.toggle('activa', activo);
    li.classList.toggle('saliendo', !activo && k === anterior && anterior !== est.indice);
    li.inert = !activo;
    li.setAttribute('aria-hidden', activo ? 'false' : 'true');
  });
  // Quita el estado "saliendo" cuando termina el fundido.
  clearTimeout(est.limpiarSalida);
  est.limpiarSalida = setTimeout(() => slides.forEach((li) => li.classList.remove('saliendo')), 1200);
  [...$('vitrina-puntos').children].forEach((b, k) => {
    b.classList.toggle('activo', k === est.indice);
    if (k === est.indice) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  });
  if (anunciar) $('vitrina-anuncio').textContent = `${est.indice + 1} de ${n}: ${est.vitrina[est.indice].titulo}`;
}

function reiniciarVitrina() {
  clearTimeout(est.temporizador);
  est.temporizador = null;
  const seccion = $('vitrina');
  if (est.vitrina.length < 2 || document.hidden || est.focoEnVitrina) {
    seccion.classList.add('en-pausa');
    return;
  }
  seccion.classList.remove('en-pausa');
  seccion.style.setProperty('--vitrina-ms', `${INTERVALO_VITRINA_MS}ms`);
  const punto = $('vitrina-puntos').children[est.indice];
  if (punto) {
    punto.classList.remove('activo');
    void punto.offsetWidth;
    punto.classList.add('activo');
  }
  est.temporizador = setTimeout(async () => {
    // Espera a que la siguiente foto esté lista para que el cambio sea limpio.
    const siguiente = $('vitrina-pista').children[(est.indice + 1) % est.vitrina.length];
    const img = siguiente && siguiente.querySelector('img');
    if (img && !img.complete) {
      try { await Promise.race([img.decode(), new Promise((r) => setTimeout(r, 1500))]); } catch { /* sigue igual */ }
    }
    irAVitrina(est.indice + 1, false);
    reiniciarVitrina();
  }, INTERVALO_VITRINA_MS);
}

/* ---------- Animaciones al hacer scroll ---------- */
const observadorRevelar = 'IntersectionObserver' in window
  ? new IntersectionObserver((entradas) => {
    for (const e of entradas) {
      if (e.isIntersecting) {
        e.target.classList.add('visible');
        observadorRevelar.unobserve(e.target);
      }
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 })
  : null;

function revelar(el, i = 0) {
  if (!observadorRevelar) return;
  el.classList.add('revelar');
  el.style.setProperty('--i', String(i));
  observadorRevelar.observe(el);
}

/* ---------- Filtros y grilla ---------- */
// Íconos de línea (h() crea elementos HTML; los SVG necesitan su propio espacio de nombres).
const SVG_NS = 'http://www.w3.org/2000/svg';
function icono(d) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

// Rangos de precio del panel de filtros (en soles, ambos extremos incluidos).
const RANGOS_PRECIO = [
  { id: 'hasta-500', texto: 'Hasta S/ 500', min: 0, max: 500 },
  { id: '501-700', texto: 'S/ 501 – S/ 700', min: 501, max: 700 },
  { id: '701-900', texto: 'S/ 701 – S/ 900', min: 701, max: 900 },
  { id: 'mas-900', texto: 'Más de S/ 900', min: 901, max: Infinity },
];

// "adidas Originals" y "Adidas Originals" son la misma marca.
const claveMarca = (m) => String(m || '').trim().toLocaleLowerCase('es');

// Talla en número US ("US 9.5 · EU 43" -> "9.5"); vacío si no se reconoce.
function tallaUS(t) {
  const k = clavesTalla(t).find((x) => x.startsWith('US:'));
  return k ? k.slice(3) : '';
}

function marcasDelCatalogo() {
  const grupos = new Map();
  for (const p of est.productos) {
    const clave = claveMarca(p.marca);
    if (!clave) continue;
    if (!grupos.has(clave)) grupos.set(clave, { clave, nombres: new Map(), productos: [] });
    const g = grupos.get(clave);
    g.nombres.set(p.marca, (g.nombres.get(p.marca) || 0) + 1);
    g.productos.push(p);
  }
  return [...grupos.values()].map((g) => {
    const nombre = [...g.nombres.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const ordenados = [...g.productos].sort((a, b) => (Number(b.destacado) - Number(a.destacado)) || (a.orden - b.orden));
    return { clave: g.clave, nombre, cantidad: g.productos.length, foto: ordenados[0].imagenes[0] };
  }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

const pasaMarca = (p) => est.marca === 'todas' || claveMarca(p.marca) === est.marca;
const pasaTallas = (p) => !est.filtroTallas.size || p.tallas.some((t) => est.filtroTallas.has(tallaUS(t)));
const pasaPrecio = (p) => !est.filtroPrecios.size
  || RANGOS_PRECIO.some((r) => est.filtroPrecios.has(r.id) && p.precio >= r.min && p.precio <= r.max);

function productosFiltrados() {
  return est.productos.filter((p) => pasaMarca(p) && pasaTallas(p) && pasaPrecio(p));
}

function cantidadFiltrosPanel() {
  return est.filtroTallas.size + est.filtroPrecios.size;
}

const textoModelos = (n) => (n === 1 ? '1 modelo' : `${n} modelos`);

// Logos de marca: si existe img/marcas/<marca>.svg o .png (p. ej. nike.png,
// new-balance.svg, adidas-originals.png), el recuadro muestra el logo; si no,
// muestra una foto de una zapatilla de esa marca.
const logosMarca = new Map(); // clave -> url | null (null = no hay archivo)
const slugMarca = (clave) => clave.normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function probarImagen(url) {
  return new Promise((listo) => {
    const img = new Image();
    img.onload = () => listo(img.naturalWidth > 0 ? url : null);
    img.onerror = () => listo(null);
    img.src = url;
  });
}

async function buscarLogo(clave) {
  const slug = slugMarca(clave);
  if (!slug) return null;
  for (const ext of ['svg', 'png']) {
    const url = await probarImagen(`img/marcas/${slug}.${ext}`);
    if (url) return url;
  }
  return null;
}

function cargarLogos(marcas) {
  const nuevas = marcas.filter((m) => !logosMarca.has(m.clave));
  if (!nuevas.length) return;
  nuevas.forEach((m) => logosMarca.set(m.clave, null));
  Promise.all(nuevas.map(async (m) => {
    const url = await buscarLogo(m.clave);
    logosMarca.set(m.clave, url);
    return url;
  })).then((urls) => { if (urls.some(Boolean)) pintarFiltros(); });
}

// Marcas en recuadros (como en las tiendas grandes), con el logo o una foto de cada marca.
function pintarFiltros() {
  const marcas = marcasDelCatalogo();
  const caja = $('filtros');
  if (marcas.length < 2) {
    vaciar(caja);
    return;
  }
  cargarLogos(marcas);
  if (est.marca !== 'todas' && !marcas.some((m) => m.clave === est.marca)) est.marca = 'todas';
  // Al elegir se actualizan los mismos botones (no se rehace la fila), así el
  // siguiente toque nunca cae sobre un botón que acaba de reemplazarse.
  const elegir = (valor) => {
    if (est.marca === valor) return;
    est.marca = valor;
    for (const b of caja.querySelectorAll('.mf')) b.setAttribute('aria-pressed', b.dataset.valor === valor ? 'true' : 'false');
    refrescarPanelFiltros();
    pintarGrilla();
  };
  // En celular, si la página todavía se desliza al tocar, el navegador usa ese
  // primer toque solo para frenar y no dispara "click". Un toque corto y sin
  // arrastre cuenta igual como elección.
  const conToque = (b, valor) => {
    let x0 = 0, y0 = 0, t0 = 0;
    b.addEventListener('touchstart', (e) => {
      const t = e.touches[0];
      x0 = t.clientX; y0 = t.clientY; t0 = Date.now();
    }, { passive: true });
    b.addEventListener('touchend', (e) => {
      const t = e.changedTouches[0];
      if (!t0 || Date.now() - t0 > 600) return;
      if (Math.abs(t.clientX - x0) > 10 || Math.abs(t.clientY - y0) > 10) return;
      t0 = 0;
      elegir(valor);
    }, { passive: true });
  };
  const recuadro = (valor, nombre, contenido, cantidad, i) => {
    const b = h('button', {
      type: 'button',
      class: 'mf',
      dataset: { valor },
      'aria-pressed': est.marca === valor ? 'true' : 'false',
      'aria-label': `${nombre}, ${textoModelos(cantidad)}`,
      onclick: () => elegir(valor),
    },
    h('span', { class: 'mf-caja' },
      contenido,
      h('span', { class: 'mf-check', 'aria-hidden': 'true' },
        icono('M5 12.5l4.5 4.5L19 7.5'))),
    h('span', { class: 'mf-nombre', text: nombre }));
    b.style.setProperty('--i', String(i));
    conToque(b, valor);
    return b;
  };
  const iconoTodas = h('span', { class: 'mf-todas', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
  const ya = caja.dataset.listo === '1';
  vaciar(caja,
    recuadro('todas', 'Todas', iconoTodas, est.productos.length, 0),
    marcas.map((m, i) => {
      const logo = logosMarca.get(m.clave);
      const contenido = logo
        ? h('img', { class: 'mf-logo', src: logo, alt: '', decoding: 'async' })
        : h('img', { src: fotoTamano(m.foto, 240), alt: '', width: 240, height: 240, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
      const b = recuadro(m.clave, m.nombre, contenido, m.cantidad, i + 1);
      if (logo) b.classList.add('con-logo');
      return b;
    }));
  // Cuando todas las marcas tienen logo, en modo nocturno toda la fila pasa a negro.
  caja.classList.toggle('solo-logos', marcas.every((m) => logosMarca.get(m.clave)));
  // La entrada escalonada solo la primera vez (al elegir otra marca no se repite).
  if (!ya) {
    caja.dataset.listo = '1';
    revelar(caja);
  }
}

/* ---------- Panel lateral de filtros (tallas y precios) ---------- */
const panelFiltros = $('panel-filtros');

// Lista de tallas: todas las tallas US disponibles entre todos los modelos.
function tallasDelCatalogo() {
  const todas = new Set();
  for (const p of est.productos) for (const t of p.tallas) { const us = tallaUS(t); if (us) todas.add(us); }
  return [...todas].sort((a, b) => Number(a) - Number(b));
}

function alternarFiltro(conjunto, valor) {
  if (conjunto.has(valor)) conjunto.delete(valor); else conjunto.add(valor);
  refrescarPanelFiltros();
  pintarGrilla();
}

// Arma los botones (una vez por carga del catálogo); refrescarPanelFiltros los actualiza.
function pintarPanelFiltros() {
  const tallas = tallasDelCatalogo();
  for (const us of [...est.filtroTallas]) if (!tallas.includes(us)) est.filtroTallas.delete(us);
  vaciar($('panel-tallas'), tallas.length
    ? tallas.map((us, i) => {
      const b = h('button', { type: 'button', class: 'pf-talla', dataset: { valor: us }, onclick: () => alternarFiltro(est.filtroTallas, us) },
        h('b', { text: us }), h('small'));
      b.style.setProperty('--i', String(i));
      return b;
    })
    : h('p', { class: 'pf-vacio', text: 'Por ahora no hay tallas disponibles.' }));
  vaciar($('panel-precios'), RANGOS_PRECIO.map((r, i) => {
    const b = h('button', { type: 'button', class: 'pf-precio', dataset: { valor: r.id }, onclick: () => alternarFiltro(est.filtroPrecios, r.id) },
      h('span', { class: 'pf-casilla', 'aria-hidden': 'true' }, icono('M5 12.5l4.5 4.5L19 7.5')),
      h('span', { class: 'pf-precio-texto', text: r.texto }),
      h('span', { class: 'pf-precio-n' }));
    b.style.setProperty('--i', String(i));
    return b;
  }));
  refrescarPanelFiltros();
}

function refrescarPanelFiltros() {
  // Cada grupo cuenta con los demás filtros ya aplicados (como en las tiendas grandes).
  const baseTallas = est.productos.filter((p) => pasaMarca(p) && pasaPrecio(p));
  const basePrecios = est.productos.filter((p) => pasaMarca(p) && pasaTallas(p));
  const porTalla = new Map();
  for (const p of baseTallas) {
    for (const us of new Set(p.tallas.map(tallaUS).filter(Boolean))) porTalla.set(us, (porTalla.get(us) || 0) + 1);
  }
  for (const b of $('panel-tallas').querySelectorAll('.pf-talla')) {
    const us = b.dataset.valor;
    const n = porTalla.get(us) || 0;
    const activa = est.filtroTallas.has(us);
    b.setAttribute('aria-pressed', activa ? 'true' : 'false');
    b.disabled = !n && !activa;
    b.querySelector('small').textContent = n ? String(n) : '–';
    b.setAttribute('aria-label', `Talla US ${us}, ${textoModelos(n)}`);
  }
  for (const b of $('panel-precios').querySelectorAll('.pf-precio')) {
    const r = RANGOS_PRECIO.find((x) => x.id === b.dataset.valor);
    const n = basePrecios.filter((p) => p.precio >= r.min && p.precio <= r.max).length;
    const activo = est.filtroPrecios.has(r.id);
    b.setAttribute('aria-pressed', activo ? 'true' : 'false');
    b.disabled = !n && !activo;
    b.querySelector('.pf-precio-n').textContent = String(n);
  }
  const total = productosFiltrados().length;
  const ver = $('panel-ver');
  const textoVer = total ? `Ver ${textoModelos(total)}` : 'Sin resultados';
  if (ver.textContent !== textoVer) {
    ver.textContent = textoVer;
    ver.classList.remove('latido');
    void ver.offsetWidth;
    ver.classList.add('latido');
  }
  const activos = cantidadFiltrosPanel();
  $('panel-limpiar').disabled = !activos;
  const cuenta = $('filtros-cuenta');
  cuenta.textContent = String(activos);
  cuenta.hidden = !activos;
  $('btn-filtros').setAttribute('aria-label', activos ? `Filtros, ${activos} activos` : 'Filtros');
}

function limpiarFiltrosPanel() {
  est.filtroTallas.clear();
  est.filtroPrecios.clear();
  refrescarPanelFiltros();
  pintarGrilla();
}

function abrirPanelFiltros() {
  refrescarPanelFiltros();
  panelFiltros.classList.remove('cerrando');
  // La entrada escalonada de tallas y precios solo al abrir (no en cada toque).
  panelFiltros.classList.add('entrando');
  setTimeout(() => panelFiltros.classList.remove('entrando'), 1200);
  panelFiltros.showModal();
  document.documentElement.classList.add('con-panel');
}

function cerrarPanelFiltros() {
  if (!panelFiltros.open || panelFiltros.classList.contains('cerrando')) return;
  panelFiltros.classList.add('cerrando');
  const terminar = () => {
    panelFiltros.classList.remove('cerrando');
    if (panelFiltros.open) panelFiltros.close();
    document.documentElement.classList.remove('con-panel');
  };
  setTimeout(terminar, 320);
}

// Etiquetas con los filtros activos (se quitan con un toque) y el total de modelos.
function pintarFiltrosActivos(total) {
  const caja = $('filtros-activos');
  const quitar = (conjunto, valor) => () => {
    conjunto.delete(valor);
    refrescarPanelFiltros();
    pintarGrilla();
  };
  const chips = [
    ...[...est.filtroTallas].sort((a, b) => Number(a) - Number(b)).map((us) => ({ texto: `Talla US ${us}`, accion: quitar(est.filtroTallas, us) })),
    ...RANGOS_PRECIO.filter((r) => est.filtroPrecios.has(r.id)).map((r) => ({ texto: r.texto, accion: quitar(est.filtroPrecios, r.id) })),
  ];
  vaciar(caja,
    h('p', { class: 'fa-total', text: textoModelos(total) }),
    chips.map((c) => h('button', { type: 'button', class: 'fa-chip', 'aria-label': `Quitar filtro ${c.texto}`, onclick: c.accion },
      c.texto,
      icono('M7 7l10 10M17 7L7 17'))),
    chips.length > 1 ? h('button', { type: 'button', class: 'fa-limpiar', onclick: limpiarFiltrosPanel, text: 'Limpiar todo' }) : null);
}

function pintarGrilla() {
  const grilla = $('grilla');
  let lista = productosFiltrados();
  if (est.orden === 'menor') lista = [...lista].sort((a, b) => a.precio - b.precio);
  else if (est.orden === 'mayor') lista = [...lista].sort((a, b) => b.precio - a.precio);
  else lista = [...lista].sort((a, b) => (Number(b.destacado) - Number(a.destacado)) || (a.orden - b.orden));
  if (est.cargado) pintarFiltrosActivos(lista.length);

  if (!lista.length) {
    const conFiltros = cantidadFiltrosPanel() > 0 || est.marca !== 'todas';
    vaciar(grilla, h('div', { class: 'grilla-vacia' },
      h('strong', { text: !est.productos.length ? 'Muy pronto verás aquí nuestros modelos' : 'Ningún modelo coincide con tus filtros' }),
      !est.productos.length ? 'Estamos preparando el catálogo. Mientras tanto, síguenos en Instagram.' : 'Prueba con otra talla, otro rango de precio u otra marca.',
      conFiltros ? h('div', null, h('button', {
        type: 'button',
        class: 'btn btn-negro',
        onclick: () => { est.marca = 'todas'; limpiarFiltrosPanel(); pintarFiltros(); },
      }, 'Ver todos los modelos')) : null));
    return;
  }

  vaciar(grilla, lista.map((p) => {
    const dos = Boolean(p.imagenes[1]);
    let aviso = null;
    if (!p.tallas.length) aviso = p.noDisponible ? 'No disponible' : 'Agotado por ahora';
    else if (p.tallas.length <= 3) aviso = 'Últimas tallas';
    const tarjeta = h('a', { class: 'tarjeta', href: `#p=${encodeURIComponent(p.id)}` },
      h('div', { class: `tarjeta-foto${dos ? ' con-dos' : ''}` },
        aviso ? h('span', { class: 'tarjeta-aviso', text: aviso }) : null,
        foto(p.imagenes[0], 600, '', { class: 'foto-1' }),
        dos ? foto(p.imagenes[1], 600, '', { class: 'foto-2' }) : null,
        h('span', { class: 'tarjeta-ver', 'aria-hidden': 'true', text: 'Ver tallas' })),
      h('div', { class: 'tarjeta-texto' },
        h('p', { class: 'tarjeta-marca', text: p.marca }),
        h('h3', { class: 'tarjeta-nombre', text: p.nombre }),
        h('div', { class: 'precio-bloque' }, partesPrecio(p))));
    return tarjeta;
  }));
  [...grilla.children].forEach((t, i) => revelar(t, i % 4));
}

/* =====================================================================
   Detalle de producto
   ===================================================================== */
function leerHash() {
  const m = /^#p=(.+)$/.exec(window.location.hash);
  if (!m) {
    if (dlgProducto.open) dlgProducto.close();
    return;
  }
  if (!est.cargado) return;
  let id = '';
  try { id = decodeURIComponent(m[1]); } catch { id = ''; }
  const p = est.porId.get(id);
  if (!p) {
    quitarHashProducto();
    avisar('Ese modelo ya no está disponible.', 'info');
    return;
  }
  abrirProducto(p);
}

function quitarHashProducto() {
  if (window.location.hash.startsWith('#p=')) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}

function abrirProducto(p) {
  est.actual = p;
  est.talla = null;
  est.foto = 0;

  $('prod-marca').textContent = p.marca;
  $('prod-nombre').textContent = p.nombre;
  vaciar($('prod-precio'), partesPrecio(p));

  // Tallas
  const cajaTallas = $('prod-tallas');
  $('prod-talla-error').hidden = true;
  if (p.tallas.length) {
    vaciar(cajaTallas, p.tallas.map((t) => {
      const { principal, secundaria } = partesTalla(t);
      return h('label', { class: 'talla' },
        h('input', {
          type: 'radio', name: 'talla', value: t,
          onchange: () => {
            est.talla = t;
            $('prod-talla-error').hidden = true;
          },
        }),
        h('span', { class: 'talla-caja' },
          h('b', { text: principal }),
          secundaria ? h('small', { text: secundaria }) : null));
    }));
    $('btn-ordenar').hidden = false;
  } else {
    vaciar(cajaTallas, h('p', { class: 'tallas-agotado' },
      p.noDisponible ? 'Este modelo no está disponible por ahora. ' : 'Por ahora no hay tallas disponibles de este modelo. ',
      h('a', { href: INSTAGRAM, target: '_blank', rel: 'noopener noreferrer' }, 'Escríbenos por Instagram'),
      ' y te avisamos cuando vuelva.'));
    $('btn-ordenar').hidden = true;
  }

  // Descripción y detalles
  const parrafos = p.descripcion.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const cajaDescripcion = $('prod-descripcion');
  vaciar(cajaDescripcion, parrafos.map((x) => h('p', { text: x })));
  cajaDescripcion.hidden = !parrafos.length && !p.detalles.length;
  const filas = [];
  for (const linea of p.detalles) {
    const corte = linea.indexOf(':');
    if (corte > 0) {
      filas.push(h('dt', { text: linea.slice(0, corte).trim() }), h('dd', { text: linea.slice(corte + 1).trim() }));
    } else {
      filas.push(h('dt', { text: 'Detalle' }), h('dd', { text: linea }));
    }
  }
  vaciar($('prod-detalles'), filas);

  // Galería
  const varias = p.imagenes.length > 1;
  $('galeria-anterior').hidden = !varias;
  $('galeria-siguiente').hidden = !varias;
  $('galeria-cuenta').hidden = !varias;
  const miniaturas = $('galeria-miniaturas');
  miniaturas.hidden = !varias;
  vaciar(miniaturas, varias ? p.imagenes.map((url, i) => h('button', {
    type: 'button', class: 'miniatura', 'aria-label': `Ver foto ${i + 1} de ${p.imagenes.length}`,
    onclick: () => mostrarFoto(i),
  }, foto(url, 135, ''))) : []);
  mostrarFoto(0, false);

  if (!dlgProducto.open) dlgProducto.showModal();
  dlgProducto.scrollTop = 0;
}

function mostrarFoto(i, animar = true) {
  const p = est.actual;
  if (!p) return;
  const n = p.imagenes.length;
  est.foto = ((i % n) + n) % n;
  const img = $('galeria-foto');
  img.src = fotoTamano(p.imagenes[est.foto], 1200);
  img.alt = n > 1 ? `${p.nombre}, foto ${est.foto + 1} de ${n}` : p.nombre;
  if (animar) {
    img.classList.remove('cambiando');
    void img.offsetWidth;
    img.classList.add('cambiando');
  }
  $('galeria-cuenta').textContent = `${est.foto + 1} / ${n}`;
  [...$('galeria-miniaturas').children].forEach((b, k) => {
    if (k === est.foto) {
      b.setAttribute('aria-current', 'true');
      b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else {
      b.removeAttribute('aria-current');
    }
  });
  // Precarga la siguiente para que el cambio sea inmediato
  if (n > 1) new Image().src = fotoTamano(p.imagenes[(est.foto + 1) % n], 1200);
}

function pulsarOrdenar() {
  if (!est.actual) return;
  if (!est.talla) {
    $('prod-talla-error').hidden = false;
    const primera = dlgProducto.querySelector('input[name="talla"]');
    if (primera) primera.focus();
    return;
  }
  if (!est.usuario) {
    est.alIngresar = abrirPedido;
    abrirCuenta('crear', 'Crea tu cuenta (o ingresa) para hacer tu pedido. Con esos datos el asesor te contacta.');
    return;
  }
  abrirPedido();
}

/* =====================================================================
   Cuenta: ingresar, crear y recuperar
   ===================================================================== */
function mostrarError(el, mensaje) {
  el.textContent = mensaje || '';
  el.hidden = !mensaje;
}

function verPanelCuenta(cual) {
  const paneles = { ingresar: $('panel-ingresar'), crear: $('panel-crear'), recuperar: $('panel-recuperar') };
  for (const [nombre, panel] of Object.entries(paneles)) panel.hidden = nombre !== cual;
  $('tab-ingresar').setAttribute('aria-selected', cual === 'ingresar' ? 'true' : 'false');
  $('tab-crear').setAttribute('aria-selected', cual === 'crear' ? 'true' : 'false');
  dlgCuenta.querySelector('.pestanas').hidden = cual === 'recuperar';
  $('cuenta-titulo').textContent = cual === 'recuperar' ? 'Recuperar tu cuenta' : 'Tu cuenta';
  mostrarError($('in-error'), '');
  mostrarError($('cr-error'), '');
  mostrarError($('re-error'), '');
  $('re-ok').hidden = true;
  const primero = paneles[cual].querySelector('input');
  if (primero && dlgCuenta.open) primero.focus();
}

function abrirCuenta(panel = 'ingresar', intro = '') {
  $('cuenta-intro').textContent = intro;
  $('cuenta-intro').hidden = !intro;
  if (!dlgCuenta.open) dlgCuenta.showModal();
  verPanelCuenta(panel);
}

function trasIngresar() {
  if (dlgCuenta.open) dlgCuenta.close();
  const accion = est.alIngresar;
  est.alIngresar = null;
  if (accion) accion();
}

async function conBotonOcupado(form, textoOcupado, tarea) {
  const boton = form.querySelector('button[type="submit"]');
  const texto = boton.textContent;
  boton.disabled = true;
  boton.textContent = textoOcupado;
  try {
    return await tarea();
  } finally {
    boton.disabled = false;
    boton.textContent = texto;
  }
}

async function ingresar(e) {
  e.preventDefault();
  const error = $('in-error');
  const correo = limpiarCorreo($('in-correo').value);
  $('in-correo').value = correo;
  const clave = $('in-clave').value;
  if (!correoValido(correo) || !clave) {
    mostrarError(error, 'Escribe tu correo y tu contraseña.');
    return;
  }
  mostrarError(error, '');
  await conBotonOcupado(e.currentTarget, 'Ingresando…', async () => {
    try {
      const cred = await signInWithEmailAndPassword(auth, correo, clave);
      $('in-clave').value = '';
      await cargarPerfil(cred.user);
      trasIngresar();
      avisar(`Hola de nuevo, ${primerNombre(est.perfil?.nombre || cred.user.displayName) || 'bienvenido'}.`, 'ok');
    } catch (err) {
      mostrarError(error, mensajeError(err, 'No pudimos iniciar sesión. Inténtalo de nuevo.'));
    }
  });
}

function claveSegura(clave) {
  return clave.length >= 8 && clave.length <= 128 && /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(clave) && /\d/.test(clave);
}

async function crearCuenta(e) {
  e.preventDefault();
  const error = $('cr-error');
  const nombre = limpiar($('cr-nombre').value, 80);
  const telefono = celular($('cr-celular').value);
  const correo = limpiarCorreo($('cr-correo').value);
  $('cr-correo').value = correo;
  const clave = $('cr-clave').value;

  if (nombre.length < 2) return mostrarError(error, 'Escribe tu nombre y apellido.');
  if (!telefono) return mostrarError(error, 'Escribe un celular válido de 9 dígitos (empieza con 9).');
  if (!correoValido(correo)) return mostrarError(error, 'Revisa el correo: no parece válido.');
  if (!claveSegura(clave)) return mostrarError(error, 'La contraseña necesita al menos 8 caracteres, con letras y números.');
  if (!$('cr-acepto').checked) return mostrarError(error, 'Para crear tu cuenta necesitas aceptar el aviso de privacidad.');
  mostrarError(error, '');

  await conBotonOcupado(e.currentTarget, 'Creando tu cuenta…', async () => {
    try {
      const cred = await createUserWithEmailAndPassword(auth, correo, clave);
      const usuario = cred.user;
      try { await updateProfile(usuario, { displayName: nombre }); } catch (err) { console.warn(err); }
      try {
        await setDoc(doc(db, 'usuarios', usuario.uid), {
          nombre, telefono, email: usuario.email, creado: serverTimestamp(),
        });
        est.perfil = { nombre, telefono, email: usuario.email, existe: true };
      } catch (err) {
        // Si esto falla, los datos se vuelven a pedir al hacer el pedido.
        console.warn('El perfil se completará al hacer el pedido:', err);
        est.perfil = { nombre, telefono, email: usuario.email, existe: false };
      }
      sendEmailVerification(usuario).catch(() => {});
      e.target.reset();
      pintarCuenta();
      trasIngresar();
      avisar(`¡Cuenta creada! Bienvenido, ${primerNombre(nombre)}.`, 'ok');
    } catch (err) {
      mostrarError(error, mensajeError(err, 'No pudimos crear tu cuenta. Inténtalo de nuevo.'));
    }
  });
}

async function recuperar(e) {
  e.preventDefault();
  const error = $('re-error');
  const ok = $('re-ok');
  const correo = limpiarCorreo($('re-correo').value);
  $('re-correo').value = correo;
  ok.hidden = true;
  if (!correoValido(correo)) return mostrarError(error, 'Escribe el correo de tu cuenta.');
  mostrarError(error, '');
  await conBotonOcupado(e.currentTarget, 'Enviando…', async () => {
    try {
      await sendPasswordResetEmail(auth, correo);
    } catch (err) {
      // No se revela si el correo existe o no.
      if (!['auth/user-not-found', 'auth/invalid-credential'].includes(err && err.code)) {
        mostrarError(error, mensajeError(err, 'No pudimos enviar el enlace. Inténtalo de nuevo.'));
        return;
      }
    }
    ok.textContent = 'Listo. Si ese correo tiene una cuenta, en unos minutos recibirás un enlace para crear tu nueva contraseña. Revisa también la carpeta de spam.';
    ok.hidden = false;
  });
}

async function cargarPerfil(usuario) {
  if (!usuario) {
    est.perfil = null;
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'usuarios', usuario.uid));
    if (snap.exists()) est.perfil = { ...snap.data(), existe: true };
    else if (!est.perfil) est.perfil = { nombre: usuario.displayName || '', telefono: '', email: usuario.email, existe: false };
  } catch (err) {
    console.warn('No se pudo leer el perfil:', err);
  }
  return est.perfil;
}

function pintarCuenta() {
  const u = est.usuario;
  const nombre = u ? primerNombre(est.perfil?.nombre || u.displayName) : '';
  $('btn-cuenta-texto').textContent = u ? (nombre || 'Mi cuenta') : 'Ingresar';
  $('cuenta-correo').textContent = u ? u.email : '';
  if (!u) cerrarMenuCuenta();
}

function cerrarMenuCuenta() {
  $('cuenta-menu').hidden = true;
  $('btn-cuenta').setAttribute('aria-expanded', 'false');
}

/* =====================================================================
   Pedido
   ===================================================================== */
async function prepararUbigeo() {
  if (!est.ubigeo) est.ubigeo = await import('./ubigeo.js');
  return est.ubigeo;
}

function opciones(select, valores, { marcador = 'Elige', otro = false } = {}) {
  vaciar(select, h('option', { value: '', text: marcador }), valores.map((v) => h('option', { value: v, text: v })),
    otro ? h('option', { value: '__otro', text: 'Mi distrito no aparece' }) : null);
}

function alCambiarDepartamento(valorProvincia = '') {
  const u = est.ubigeo;
  const dep = $('pe-departamento').value;
  const provincias = dep ? u.provincias(dep) : [];
  opciones($('pe-provincia'), provincias);
  $('pe-provincia').disabled = !provincias.length;
  $('pe-provincia').value = provincias.includes(valorProvincia) ? valorProvincia : (provincias.length === 1 ? provincias[0] : '');
}

function alCambiarProvincia(valorDistrito = '') {
  const u = est.ubigeo;
  const dep = $('pe-departamento').value;
  const prov = $('pe-provincia').value;
  const distritos = dep && prov ? u.distritos(dep, prov) : [];
  opciones($('pe-distrito'), distritos, { otro: distritos.length > 0 });
  $('pe-distrito').disabled = !distritos.length;
  if (valorDistrito && distritos.includes(valorDistrito)) {
    $('pe-distrito').value = valorDistrito;
  } else if (valorDistrito && distritos.length) {
    $('pe-distrito').value = '__otro';
    $('pe-distrito-otro').value = valorDistrito;
  } else {
    $('pe-distrito').value = '';
  }
  alCambiarDistrito();
}

function alCambiarDistrito() {
  const otro = $('pe-distrito').value === '__otro';
  $('pe-distrito-otro-campo').hidden = !otro;
  if (!otro) $('pe-distrito-otro').value = '';
}

async function abrirPedido() {
  const p = est.actual;
  if (!p || !est.talla || !est.usuario) return;
  const talla = est.talla;

  let u;
  try {
    u = await prepararUbigeo();
  } catch (err) {
    console.error(err);
    avisar('No pudimos abrir el formulario. Revisa tu conexión e inténtalo de nuevo.', 'error');
    return;
  }
  const perfil = (await cargarPerfil(est.usuario)) || {};

  vaciar($('pedido-resumen'),
    foto(p.imagenes[0], 300, ''),
    h('div', null,
      h('p', { class: 'pedido-resumen-nombre', text: p.nombre }),
      h('p', { class: 'pedido-resumen-detalle', text: `${p.marca ? `${p.marca} · ` : ''}Talla ${talla} · ${soles(p.precio)}` })));
  $('pe-total').textContent = soles(p.precio);

  const form = $('form-pedido');
  limpiarErroresPedido();
  $('pe-nombre').value = perfil.nombre || est.usuario.displayName || '';
  $('pe-celular').value = perfil.telefono || '';
  const dir = perfil.direccion || {};
  opciones($('pe-departamento'), u.departamentos());
  $('pe-departamento').value = u.departamentos().includes(dir.departamento) ? dir.departamento : '';
  alCambiarDepartamento(dir.provincia || '');
  alCambiarProvincia(dir.distrito || '');
  $('pe-direccion').value = dir.direccion || '';
  $('pe-referencia').value = dir.referencia || '';
  $('pe-nota').value = '';
  form.dataset.producto = p.id;
  form.dataset.talla = talla;

  if (dlgProducto.open) dlgProducto.close();
  if (!dlgPedido.open) dlgPedido.showModal();
  dlgPedido.scrollTop = 0;
}

function limpiarErroresPedido() {
  mostrarError($('pe-error'), '');
  for (const el of $('form-pedido').querySelectorAll('[data-error]')) {
    el.hidden = true;
    el.textContent = '';
  }
  for (const el of $('form-pedido').querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
}

function errorCampo(id, mensaje) {
  const campo = $(id);
  const texto = $('form-pedido').querySelector(`[data-error="${id}"]`);
  campo.setAttribute('aria-invalid', 'true');
  if (texto) {
    texto.textContent = mensaje;
    texto.hidden = false;
  }
  return campo;
}

function leerPedido() {
  limpiarErroresPedido();
  let primero = null;
  const fallo = (id, mensaje) => {
    const campo = errorCampo(id, mensaje);
    if (!primero) primero = campo;
  };

  const nombre = limpiar($('pe-nombre').value, 80);
  const telefono = celular($('pe-celular').value);
  const departamento = $('pe-departamento').value;
  const provincia = $('pe-provincia').value;
  let distrito = $('pe-distrito').value;
  const direccion = limpiar($('pe-direccion').value, 200);
  const referencia = limpiar($('pe-referencia').value, 200);
  const nota = limpiar($('pe-nota').value, 300);

  if (nombre.length < 2) fallo('pe-nombre', 'Escribe tu nombre y apellido.');
  if (!telefono) fallo('pe-celular', 'Escribe un celular válido de 9 dígitos (empieza con 9).');
  if (!departamento) fallo('pe-departamento', 'Elige tu departamento.');
  if (!provincia) fallo('pe-provincia', 'Elige tu provincia.');
  if (distrito === '__otro') {
    distrito = limpiar($('pe-distrito-otro').value, 60);
    if (distrito.length < 2) fallo('pe-distrito-otro', 'Escribe el nombre de tu distrito.');
  } else if (!distrito) {
    fallo('pe-distrito', 'Elige tu distrito.');
  }
  if (direccion.length < 5) fallo('pe-direccion', 'Escribe tu dirección completa (calle y número).');

  if (primero) {
    primero.focus();
    return null;
  }
  return { nombre, telefono, entrega: { departamento, provincia, distrito, direccion, referencia }, nota };
}

async function explicarRechazo(p, talla) {
  try {
    const snap = await getDoc(doc(db, 'productos', p.id));
    if (!snap.exists() || snap.data().activo !== true) return 'Este modelo acaba de salir del catálogo. Elige otro modelo.';
    const d = snap.data();
    if (d.precio !== p.precio) return 'El precio de este modelo acaba de cambiar. Actualiza la página para ver el precio vigente.';
    if (!Array.isArray(d.tallas) || !d.tallas.includes(talla)) return `La talla ${talla} se acaba de agotar. Vuelve al modelo y elige otra talla.`;
  } catch (err) {
    if (err && err.code === 'permission-denied') return 'Este modelo acaba de salir del catálogo. Elige otro modelo.';
  }
  return 'No pudimos registrar tu pedido. Si acabas de hacer otro, espera un minuto y vuelve a intentarlo.';
}

async function realizarPedido(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const usuario = est.usuario;
  const p = est.porId.get(form.dataset.producto);
  const talla = form.dataset.talla;
  if (!usuario) {
    est.alIngresar = abrirPedido;
    abrirCuenta('ingresar', 'Tu sesión se cerró. Ingresa de nuevo para terminar tu pedido.');
    return;
  }
  if (!p || !talla) {
    mostrarError($('pe-error'), 'Este modelo ya no está disponible. Cierra y elige otro.');
    return;
  }
  const datos = leerPedido();
  if (!datos) return;

  const ultimo = aFecha(est.perfil && est.perfil.ultimoPedido);
  if (ultimo) {
    const falta = ESPERA_ENTRE_PEDIDOS_MS - (Date.now() - ultimo.getTime());
    if (falta > 0) {
      mostrarError($('pe-error'), `Acabas de hacer un pedido. Espera ${Math.ceil(falta / 1000)} segundos para hacer otro.`);
      return;
    }
  }

  await conBotonOcupado(form, 'Enviando tu pedido…', async () => {
    if (!(await tallaSigueDisponible(p, talla))) {
      mostrarError($('pe-error'), `La talla ${talla} se acaba de agotar. Cierra esta ventana y elige otra talla.`);
      return;
    }
    try {
      // Se revisa en el momento si el perfil ya existe, porque de eso depende
      // qué campos acepta la base de datos.
      const refPerfil = doc(db, 'usuarios', usuario.uid);
      const actual = await getDoc(refPerfil);

      const perfil = {
        nombre: datos.nombre,
        telefono: datos.telefono,
        email: usuario.email,
        direccion: datos.entrega,
        actualizado: serverTimestamp(),
        ultimoPedido: serverTimestamp(),
      };
      if (!actual.exists()) perfil.creado = serverTimestamp();

      const pedido = {
        uid: usuario.uid,
        cliente: { nombre: datos.nombre, telefono: datos.telefono, email: usuario.email },
        entrega: datos.entrega,
        producto: { id: p.id, nombre: p.nombre, marca: p.marca, talla, precio: p.precio, imagen: p.imagenes[0] },
        cantidad: 1,
        total: p.precio,
        estado: 'nuevo',
        creado: serverTimestamp(),
      };
      if (datos.nota) pedido.nota = datos.nota;

      const lote = writeBatch(db);
      lote.set(refPerfil, perfil, { merge: true });
      lote.set(doc(collection(db, 'pedidos')), pedido);
      await lote.commit();

      est.perfil = {
        ...(est.perfil || {}), nombre: datos.nombre, telefono: datos.telefono, email: usuario.email,
        direccion: datos.entrega, ultimoPedido: new Date(), existe: true,
      };
      pintarCuenta();
      dlgPedido.close();
      mostrarGracias(p, talla);
    } catch (err) {
      console.error('Pedido rechazado:', err);
      if (err && err.code === 'permission-denied') mostrarError($('pe-error'), await explicarRechazo(p, talla));
      else mostrarError($('pe-error'), mensajeError(err, 'No pudimos registrar tu pedido. Inténtalo de nuevo.'));
    }
  });
}

function mostrarGracias(p, talla) {
  vaciar($('gracias-texto'), 'Solicitaste ', h('strong', { text: p.nombre }), ` (talla ${talla}).`);
  const nombre = est.perfil && est.perfil.nombre ? est.perfil.nombre.split(' ')[0] : '';
  const mensaje = `Hola${nombre ? `, soy ${nombre}` : ''}. Acabo de solicitar en la web las ${p.marca} ${p.nombre} en talla ${talla}.`;
  $('btn-gracias-whatsapp').href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(mensaje)}`;
  quitarHashProducto();
  if (!dlgGracias.open) dlgGracias.showModal();
}

/* =====================================================================
   Mis pedidos
   ===================================================================== */
async function abrirMisPedidos() {
  cerrarMenuCuenta();
  if (!est.usuario) {
    est.alIngresar = abrirMisPedidos;
    abrirCuenta('ingresar');
    return;
  }
  const caja = $('mis-pedidos-lista');
  vaciar(caja, h('p', { class: 'lista-vacia', text: 'Cargando tus pedidos…' }));
  if (!dlgMisPedidos.open) dlgMisPedidos.showModal();
  try {
    const snap = await getDocs(query(collection(db, 'pedidos'), where('uid', '==', est.usuario.uid), limit(40)));
    const lista = [];
    snap.forEach((d) => lista.push(d.data()));
    lista.sort((a, b) => (aFecha(b.creado)?.getTime() || 0) - (aFecha(a.creado)?.getTime() || 0));
    if (!lista.length) {
      vaciar(caja, h('p', { class: 'lista-vacia', text: 'Todavía no has hecho pedidos. Cuando hagas uno, aquí verás cómo va.' }));
      return;
    }
    vaciar(caja, lista.map((x) => {
      const prod = x.producto || {};
      const info = ESTADOS[x.estado] || ESTADOS.nuevo;
      const clase = ESTADOS[x.estado] ? x.estado : 'nuevo';
      return h('div', { class: 'mi-pedido' },
        imagenSegura(prod.imagen) ? foto(prod.imagen, 135, '') : h('div'),
        h('div', null,
          h('p', { class: 'mi-pedido-nombre', text: String(prod.nombre || 'Pedido') }),
          h('p', { class: 'mi-pedido-detalle', text: `Talla ${prod.talla || '—'} · ${soles(x.total)} · ${fechaCorta(x.creado)}` })),
        h('span', { class: `estado estado-${clase}`, text: info.cliente }));
    }));
  } catch (err) {
    console.error(err);
    vaciar(caja, h('p', { class: 'lista-vacia', text: 'No pudimos cargar tus pedidos. Inténtalo de nuevo en un momento.' }));
  }
}

/* =====================================================================
   Opiniones
   ===================================================================== */
async function cargarOpiniones() {
  let lista = [];
  try {
    const snap = await getDocs(query(collection(db, 'resenas'), where('estado', '==', 'aprobada'), limit(100)));
    snap.forEach((d) => {
      const o = d.data();
      const n = Number(o.estrellas);
      if (typeof o.nombre === 'string' && n >= 1 && n <= 5) {
        lista.push({
          nombre: limpiar(o.nombre, 40),
          estrellas: Math.round(n),
          comentario: typeof o.comentario === 'string' ? limpiar(o.comentario, 600) : '',
          fecha: aFecha(o.fecha),
        });
      }
    });
  } catch (err) {
    console.warn('No se pudieron cargar las opiniones:', err);
    lista = [];
  }
  lista.sort((a, b) => (b.fecha?.getTime() || 0) - (a.fecha?.getTime() || 0));

  const resumen = $('opiniones-promedio');
  const caja = $('opiniones-lista');
  if (!lista.length) {
    vaciar(resumen, h('p', { class: 'opiniones-vacio', text: 'Todavía no hay opiniones publicadas. Si ya compraste con nosotros, cuéntanos cómo te fue.' }));
    vaciar(caja);
    return;
  }
  const promedio = lista.reduce((s, o) => s + o.estrellas, 0) / lista.length;
  vaciar(resumen,
    h('p', { class: 'opiniones-nota', text: promedio.toFixed(1) }),
    estrellas(promedio),
    h('p', { class: 'opiniones-total', text: lista.length === 1 ? '1 opinión' : `${lista.length} opiniones` }));
  vaciar(caja, lista.map((o) => h('article', { class: 'opinion' },
    h('div', { class: 'opinion-cabeza' },
      h('span', { class: 'opinion-nombre', text: o.nombre }),
      estrellas(o.estrellas),
      h('span', { class: 'opinion-fecha', text: fechaCorta(o.fecha) })),
    o.comentario ? h('p', { class: 'opinion-texto', text: o.comentario }) : null)));
}

async function cargarMiOpinion() {
  est.miOpinion = null;
  if (est.usuario) {
    try {
      const snap = await getDoc(doc(db, 'resenas', est.usuario.uid));
      if (snap.exists()) est.miOpinion = snap.data();
    } catch (err) {
      console.warn(err);
    }
  }
  pintarMiOpinion();
}

function pintarMiOpinion() {
  const nota = $('opiniones-mia');
  const o = est.miOpinion;
  $('btn-opinar').textContent = o ? 'Editar mi opinión' : 'Escribir una opinión';
  if (!o) {
    nota.hidden = true;
    return;
  }
  const textos = {
    pendiente: 'Recibimos tu opinión. Se publicará apenas la revisemos.',
    aprobada: 'Tu opinión ya está publicada. ¡Gracias!',
    oculta: 'Tu opinión no está publicada. Puedes editarla y enviarla de nuevo.',
  };
  nota.textContent = textos[o.estado] || textos.pendiente;
  nota.hidden = false;
}

function marcarEstrellas(valor) {
  const etiquetas = [...$('calificar-estrellas').querySelectorAll('label')];
  etiquetas.forEach((label, i) => label.classList.toggle('activa', i < valor));
}

function estrellasElegidas() {
  const marcado = $('form-opinion').querySelector('input[name="estrellas"]:checked');
  return marcado ? Number(marcado.value) : 0;
}

function abrirOpinion() {
  if (!est.usuario) {
    est.alIngresar = abrirOpinion;
    abrirCuenta('ingresar', 'Ingresa o crea tu cuenta para dejar tu opinión.');
    return;
  }
  const form = $('form-opinion');
  form.reset();
  mostrarError($('op-error'), '');
  const o = est.miOpinion;
  if (o) {
    const radio = form.querySelector(`input[name="estrellas"][value="${Math.round(Number(o.estrellas)) || 0}"]`);
    if (radio) radio.checked = true;
    $('op-comentario').value = typeof o.comentario === 'string' ? o.comentario : '';
  }
  marcarEstrellas(estrellasElegidas());
  const firma = nombrePublico(est.perfil?.nombre || est.usuario.displayName || '');
  $('op-firma').textContent = `Se publicará como “${firma}” después de una revisión rápida.`;
  $('btn-enviar-opinion').textContent = o ? 'Actualizar mi opinión' : 'Enviar opinión';
  if (!dlgOpinion.open) dlgOpinion.showModal();
}

async function enviarOpinion(e) {
  e.preventDefault();
  const error = $('op-error');
  const usuario = est.usuario;
  if (!usuario) return;
  const valor = estrellasElegidas();
  if (valor < 1) return mostrarError(error, 'Elige de 1 a 5 estrellas.');
  mostrarError(error, '');
  let firma = nombrePublico(est.perfil?.nombre || usuario.displayName || '');
  if (firma.length < 2) firma = 'Cliente';
  const datos = {
    uid: usuario.uid,
    nombre: firma.slice(0, 40),
    estrellas: valor,
    comentario: limpiar($('op-comentario').value, 600),
    estado: 'pendiente',
    fecha: serverTimestamp(),
  };
  await conBotonOcupado(e.currentTarget, 'Enviando…', async () => {
    try {
      await setDoc(doc(db, 'resenas', usuario.uid), datos);
      est.miOpinion = { ...datos, fecha: new Date() };
      pintarMiOpinion();
      dlgOpinion.close();
      avisar('¡Gracias! Tu opinión se publicará apenas la revisemos.', 'ok');
    } catch (err) {
      console.error(err);
      if (err && err.code === 'permission-denied') {
        mostrarError(error, 'No pudimos guardar tu opinión. Si la acabas de editar, espera un minuto y vuelve a intentarlo.');
      } else {
        mostrarError(error, mensajeError(err, 'No pudimos guardar tu opinión. Inténtalo de nuevo.'));
      }
    }
  });
}

/* =====================================================================
   Eventos
   ===================================================================== */
function conectar() {
  // Cerrar diálogos
  for (const dlg of document.querySelectorAll('dialog')) {
    for (const b of dlg.querySelectorAll('[data-cerrar]')) b.addEventListener('click', () => dlg.close());
  }
  // Los diálogos con formulario no se cierran al tocar fuera, para no perder lo escrito.
  for (const dlg of [dlgProducto, dlgMisPedidos, dlgGracias]) cerrarAlClicFuera(dlg);
  dlgProducto.addEventListener('close', quitarHashProducto);
  dlgCuenta.addEventListener('close', () => {
    // Si cerró sin ingresar, se descarta lo que estaba pendiente.
    if (!est.usuario) est.alIngresar = null;
  });

  // Vitrina: pasa sola cada 3.5 s; flechas en los bordes y deslizar en celular.
  $('vitrina-anterior').addEventListener('click', () => { irAVitrina(est.indice - 1); reiniciarVitrina(); });
  $('vitrina-siguiente').addEventListener('click', () => { irAVitrina(est.indice + 1); reiniciarVitrina(); });
  const vitrina = $('vitrina');
  vitrina.addEventListener('focusin', () => { est.focoEnVitrina = vitrina.matches(':focus-within:has(:focus-visible)'); reiniciarVitrina(); });
  vitrina.addEventListener('focusout', (e) => {
    if (!vitrina.contains(e.relatedTarget)) { est.focoEnVitrina = false; reiniciarVitrina(); }
  });
  vitrina.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); irAVitrina(est.indice - 1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); irAVitrina(est.indice + 1); }
  });
  alDeslizar($('vitrina-visor'), {
    izquierda: () => { irAVitrina(est.indice + 1); reiniciarVitrina(); },
    derecha: () => { irAVitrina(est.indice - 1); reiniciarVitrina(); },
  });
  document.addEventListener('visibilitychange', () => reiniciarVitrina());

  // Cabecera con sombra al bajar
  const cabecera = document.querySelector('.cabecera');
  const marcarCabecera = () => cabecera.classList.toggle('con-sombra', window.scrollY > 8);
  window.addEventListener('scroll', marcarCabecera, { passive: true });
  marcarCabecera();

  // Elementos que aparecen al hacer scroll
  for (const el of document.querySelectorAll('.revelar')) {
    if (observadorRevelar) observadorRevelar.observe(el); else el.classList.add('visible');
  }
  [...document.querySelectorAll('.pasos .revelar')].forEach((el, i) => el.style.setProperty('--i', String(i)));

  // Catálogo
  $('orden').addEventListener('change', (e) => {
    est.orden = e.target.value;
    pintarGrilla();
  });
  // Panel lateral de filtros
  $('btn-filtros').addEventListener('click', abrirPanelFiltros);
  $('panel-cerrar').addEventListener('click', cerrarPanelFiltros);
  $('panel-ver').addEventListener('click', () => {
    cerrarPanelFiltros();
    const cat = $('catalogo');
    if (cat.getBoundingClientRect().top < 0) cat.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('panel-limpiar').addEventListener('click', limpiarFiltrosPanel);
  panelFiltros.addEventListener('cancel', (e) => { e.preventDefault(); cerrarPanelFiltros(); });
  panelFiltros.addEventListener('click', (e) => {
    if (e.target !== panelFiltros) return;
    const r = panelFiltros.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cerrarPanelFiltros();
  });
  panelFiltros.addEventListener('close', () => document.documentElement.classList.remove('con-panel'));
  window.addEventListener('hashchange', leerHash);

  // Galería del producto
  $('galeria-anterior').addEventListener('click', () => mostrarFoto(est.foto - 1));
  $('galeria-siguiente').addEventListener('click', () => mostrarFoto(est.foto + 1));
  const galeria = $('galeria-visor');
  galeria.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); mostrarFoto(est.foto - 1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); mostrarFoto(est.foto + 1); }
  });
  alDeslizar(galeria, {
    izquierda: () => mostrarFoto(est.foto + 1),
    derecha: () => mostrarFoto(est.foto - 1),
  });
  $('btn-ordenar').addEventListener('click', pulsarOrdenar);

  // Cuenta
  $('btn-cuenta').addEventListener('click', () => {
    if (!est.usuario) {
      abrirCuenta('ingresar');
      return;
    }
    const menu = $('cuenta-menu');
    menu.hidden = !menu.hidden;
    $('btn-cuenta').setAttribute('aria-expanded', menu.hidden ? 'false' : 'true');
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.cuenta')) cerrarMenuCuenta();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cerrarMenuCuenta();
  });
  $('btn-mis-pedidos').addEventListener('click', abrirMisPedidos);
  $('btn-salir').addEventListener('click', async () => {
    cerrarMenuCuenta();
    await signOut(auth);
    avisar('Cerraste sesión.', 'info');
  });

  $('tab-ingresar').addEventListener('click', () => verPanelCuenta('ingresar'));
  $('tab-crear').addEventListener('click', () => verPanelCuenta('crear'));
  $('btn-olvide').addEventListener('click', () => {
    $('re-correo').value = limpiarCorreo($('in-correo').value);
    verPanelCuenta('recuperar');
  });
  $('btn-volver-ingresar').addEventListener('click', () => verPanelCuenta('ingresar'));
  $('panel-ingresar').addEventListener('submit', ingresar);
  $('panel-crear').addEventListener('submit', crearCuenta);
  $('panel-recuperar').addEventListener('submit', recuperar);
  for (const b of document.querySelectorAll('[data-ver]')) {
    b.addEventListener('click', () => {
      const campo = $(b.dataset.ver);
      const ver = campo.type === 'password';
      campo.type = ver ? 'text' : 'password';
      b.textContent = ver ? 'Ocultar' : 'Ver';
      b.setAttribute('aria-pressed', ver ? 'true' : 'false');
    });
  }

  // Pedido
  $('pe-departamento').addEventListener('change', () => { alCambiarDepartamento(); alCambiarProvincia(); });
  $('pe-provincia').addEventListener('change', () => alCambiarProvincia());
  $('pe-distrito').addEventListener('change', alCambiarDistrito);
  $('form-pedido').addEventListener('submit', realizarPedido);
  $('btn-gracias-seguir').addEventListener('click', () => dlgGracias.close());
  $('btn-gracias-pedidos').addEventListener('click', () => {
    dlgGracias.close();
    abrirMisPedidos();
  });

  // Opiniones
  $('btn-opinar').addEventListener('click', abrirOpinion);
  $('form-opinion').addEventListener('submit', enviarOpinion);
  const cajaEstrellas = $('calificar-estrellas');
  cajaEstrellas.addEventListener('change', () => marcarEstrellas(estrellasElegidas()));
  [...cajaEstrellas.querySelectorAll('label')].forEach((label, i) => {
    label.addEventListener('mouseenter', () => marcarEstrellas(i + 1));
  });
  cajaEstrellas.addEventListener('mouseleave', () => marcarEstrellas(estrellasElegidas()));
}

/* =====================================================================
   Arranque
   ===================================================================== */
conectar();
cargarCatalogo();
cargarOpiniones();

onAuthStateChanged(auth, async (usuario) => {
  est.usuario = usuario;
  if (!usuario) {
    est.perfil = null;
    est.miOpinion = null;
    pintarCuenta();
    pintarMiOpinion();
    return;
  }
  pintarCuenta();
  await cargarPerfil(usuario);
  pintarCuenta();
  cargarMiOpinion();
});
