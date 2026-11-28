// Kicks al Toque — panel de administración (admin.html)
// Pedidos en tiempo real, productos, opiniones y diagnóstico de seguridad.
// Aunque alguien abra esta página, sin una cuenta administradora las reglas
// de Firestore no le dejan leer ni cambiar nada.

import {
  auth, db, firebaseConfig, conexionAnonima,
  onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail,
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, limit, onSnapshot,
  writeBatch, serverTimestamp,
} from './firebase-init.js';
import {
  noEnmarcar, h, vaciar, icono, estrellas, limpiar, limpiarParrafos, soles, correoValido, limpiarCorreo, aFecha,
  fechaHora, fechaCorta, ESTADOS, avisar, mensajeError, copiarTexto, confirmar, fotoTamano,
  imagenSegura, enlaceSeguro, primerNombre,
} from './util.js?v=2';

noEnmarcar();

const $ = (id) => document.getElementById(id);
const VISTAS = ['pedidos', 'productos', 'opiniones', 'seguridad'];
const CONSOLA = `https://console.firebase.google.com/project/${encodeURIComponent(firebaseConfig.projectId)}`;

const est = {
  usuario: null,
  esAdmin: false,
  vista: 'pedidos',
  pedidos: new Map(),
  pedidosListos: false,
  filtro: 'todos',
  dejarDeEscuchar: null,
  productos: [],
  privados: new Map(),
  disponibilidad: null,
  productosListos: false,
  cargandoProductos: false,
  opiniones: [],
  opinionesListas: false,
  editando: null,
  fotos: [],
  audio: null,
};

/* =====================================================================
   Sesión y permisos
   ===================================================================== */
function mostrarError(el, mensaje) {
  el.textContent = mensaje || '';
  el.hidden = !mensaje;
}

function soloVista(id) {
  for (const s of ['vista-cargando', 'vista-ingreso', 'vista-sin-permiso', ...VISTAS.map((v) => `vista-${v}`)]) {
    $(s).hidden = s !== id;
  }
}

function detenerPedidos() {
  if (est.dejarDeEscuchar) est.dejarDeEscuchar();
  est.dejarDeEscuchar = null;
  est.pedidos = new Map();
  est.pedidosListos = false;
}

async function comprobarAdmin(usuario) {
  try {
    const snap = await getDoc(doc(db, 'admins', usuario.uid));
    return { esAdmin: snap.exists(), motivo: '' };
  } catch (err) {
    return { esAdmin: false, motivo: (err && err.code) || 'error' };
  }
}

async function alCambiarSesion(usuario) {
  detenerPedidos();
  est.usuario = usuario;
  est.esAdmin = false;
  est.productosListos = false;
  est.opinionesListas = false;
  $('panel-sesion').hidden = !usuario;
  $('panel-correo').textContent = usuario ? usuario.email : '';
  $('panel-pestanas').hidden = true;
  document.title = 'Panel — Kicks al Toque';

  if (!usuario) {
    soloVista('vista-ingreso');
    return;
  }
  soloVista('vista-cargando');
  const { esAdmin, motivo } = await comprobarAdmin(usuario);
  if (est.usuario !== usuario) return;
  if (!esAdmin) {
    $('sp-uid').textContent = usuario.uid;
    $('sp-consola').href = `${CONSOLA}/firestore`;
    $('sp-reglas').hidden = motivo !== 'permission-denied';
    soloVista('vista-sin-permiso');
    return;
  }
  est.esAdmin = true;
  $('panel-pestanas').hidden = false;
  escucharPedidos();
  irAVista(vistaDelHash());
}

async function ingresar(e) {
  e.preventDefault();
  const error = $('ad-error');
  $('ad-ok').hidden = true;
  const correo = limpiarCorreo($('ad-correo').value);
  $('ad-correo').value = correo;
  const clave = $('ad-clave').value;
  if (!correoValido(correo) || !clave) return mostrarError(error, 'Escribe tu correo y tu contraseña.');
  mostrarError(error, '');
  const boton = e.currentTarget.querySelector('button[type="submit"]');
  boton.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, correo, clave);
    $('ad-clave').value = '';
  } catch (err) {
    mostrarError(error, mensajeError(err, 'No pudimos iniciar sesión. Inténtalo de nuevo.'));
  } finally {
    boton.disabled = false;
  }
}

async function olvideClave() {
  const error = $('ad-error');
  const ok = $('ad-ok');
  ok.hidden = true;
  const correo = limpiarCorreo($('ad-correo').value);
  $('ad-correo').value = correo;
  if (!correo) return mostrarError(error, 'Escribe arriba tu correo y vuelve a pulsar "Olvidé mi contraseña".');
  if (!correoValido(correo)) return mostrarError(error, 'Revisa tu correo: parece que no está bien escrito.');
  mostrarError(error, '');
  try {
    await sendPasswordResetEmail(auth, correo);
  } catch (err) {
    if (!['auth/user-not-found', 'auth/invalid-credential'].includes(err && err.code)) {
      return mostrarError(error, mensajeError(err, 'No pudimos enviar el enlace. Inténtalo de nuevo.'));
    }
  }
  ok.textContent = 'Si ese correo tiene una cuenta, recibirás un enlace para crear una contraseña nueva. Revisa también el spam.';
  ok.hidden = false;
}

/* =====================================================================
   Navegación entre vistas
   ===================================================================== */
function vistaDelHash() {
  const v = window.location.hash.replace('#', '');
  return VISTAS.includes(v) ? v : 'pedidos';
}

function irAVista(vista) {
  if (!est.esAdmin) return;
  est.vista = vista;
  soloVista(`vista-${vista}`);
  for (const a of $('panel-pestanas').querySelectorAll('a')) {
    if (a.dataset.vista === vista) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  // Los productos también se usan en Pedidos (enlace del proveedor y notas).
  if (!est.productosListos && !est.cargandoProductos) cargarProductos();
  if (vista === 'opiniones' || !est.opinionesListas) cargarOpiniones();
  if (vista === 'seguridad') pintarListaControl();
}

/* =====================================================================
   Pedidos (en tiempo real)
   ===================================================================== */
function escucharPedidos() {
  $('pedidos-vivo').textContent = 'Conectando…';
  est.dejarDeEscuchar = onSnapshot(query(collection(db, 'pedidos'), limit(500)), (snap) => {
    const nuevos = [];
    for (const cambio of snap.docChanges()) {
      if (cambio.type === 'removed') {
        est.pedidos.delete(cambio.doc.id);
      } else {
        const datos = { id: cambio.doc.id, ...cambio.doc.data() };
        if (cambio.type === 'added' && est.pedidosListos) nuevos.push(datos);
        est.pedidos.set(cambio.doc.id, datos);
      }
    }
    est.pedidosListos = true;
    $('pedidos-vivo').textContent = 'En vivo: los pedidos nuevos aparecen aquí solos, sin recargar la página.';
    pintarPedidos();
    if (nuevos.length) anunciarPedidos(nuevos);
  }, (err) => {
    console.error(err);
    $('pedidos-vivo').textContent = 'Se perdió la conexión con los pedidos. Recarga la página.';
  });
}

function fechaPedido(x) {
  return aFecha(x.creado) || aFecha(x.fecha) || null;
}

function esPedidoCompleto(x) {
  return x && typeof x.producto === 'object' && x.producto !== null && typeof x.cliente === 'object' && x.cliente !== null;
}

function estadoDe(x) {
  if (!esPedidoCompleto(x)) return 'antiguo';
  return ESTADOS[x.estado] ? x.estado : 'nuevo';
}

function pintarPedidos() {
  const todos = [...est.pedidos.values()].sort((a, b) => (fechaPedido(b)?.getTime() || 0) - (fechaPedido(a)?.getTime() || 0));
  const cuenta = (estado) => todos.filter((x) => estadoDe(x) === estado).length;
  const nuevos = cuenta('nuevo');

  const insignia = $('insignia-pedidos');
  insignia.textContent = String(nuevos);
  insignia.hidden = nuevos === 0;
  document.title = `${nuevos ? `(${nuevos}) ` : ''}Panel — Kicks al Toque`;

  const boton = (valor, texto, n) => h('button', {
    type: 'button', class: 'filtro', 'aria-pressed': est.filtro === valor ? 'true' : 'false',
    onclick: () => { est.filtro = valor; pintarPedidos(); },
  }, n === undefined ? texto : `${texto} (${n})`);
  vaciar($('pedidos-filtros'),
    boton('todos', 'Todos', todos.length),
    Object.entries(ESTADOS).map(([clave, info]) => boton(clave, info.panel, cuenta(clave))));

  const lista = todos.filter((x) => est.filtro === 'todos' || estadoDe(x) === est.filtro);
  const caja = $('pedidos-lista');
  if (!lista.length) {
    vaciar(caja, h('p', { class: 'panel-vacio', text: todos.length ? 'No hay pedidos en este estado.' : 'Todavía no hay pedidos. Cuando un cliente haga uno, aparecerá aquí al instante.' }));
    return;
  }
  vaciar(caja, lista.map(tarjetaPedido));
}

function textoPedido(x) {
  const c = x.cliente || {};
  const e = x.entrega || {};
  const p = x.producto || {};
  return [
    `Pedido Kicks al Toque — ${fechaHora(fechaPedido(x))}`,
    `Producto: ${p.marca ? `${p.marca} ` : ''}${p.nombre || ''} — Talla ${p.talla || ''} — ${soles(x.total)}`,
    `Cliente: ${c.nombre || ''} — Cel. ${c.telefono || ''} — ${c.email || ''}`,
    `Entrega: ${e.direccion || ''}, ${e.distrito || ''}, ${e.provincia || ''}, ${e.departamento || ''}`,
    e.referencia ? `Referencia: ${e.referencia}` : '',
    x.nota ? `Mensaje del cliente: ${x.nota}` : '',
  ].filter(Boolean).join('\n');
}

function tarjetaPedido(x) {
  const fecha = fechaHora(fechaPedido(x)) || 'Sin fecha';

  // Pedidos de las pruebas antiguas (otro formato): solo se pueden revisar y borrar.
  if (!esPedidoCompleto(x)) {
    const items = Array.isArray(x.productos) ? x.productos.map((i) => `${String(i && i.nombre)} (${soles(i && i.precio)})`).join(', ') : '';
    return h('article', { class: 'pedido pedido-antiguo' },
      h('div', { class: 'pedido-cabeza' },
        h('div', null,
          h('p', { class: 'pedido-producto', text: 'Pedido de prueba (formato anterior)' }),
          h('p', { class: 'pedido-linea', text: `${fecha}${items ? ` · ${items}` : ''}${x.total !== undefined ? ` · Total ${soles(x.total)}` : ''}` })),
        h('button', { type: 'button', class: 'btn btn-linea btn-chico', onclick: () => borrarPedido(x) }, 'Eliminar')));
  }

  const c = x.cliente;
  const e = x.entrega || {};
  const p = x.producto;
  const estado = estadoDe(x);
  const privado = est.privados.get(p.id);
  const saludo = `Hola ${primerNombre(c.nombre)}, te escribo de Kicks al Toque por tu pedido de ${p.nombre} talla ${p.talla}.`;
  const tel = /^9\d{8}$/.test(String(c.telefono)) ? String(c.telefono) : '';

  const selector = h('select', {
    class: `pedido-estado estado-${estado}`, 'aria-label': 'Estado del pedido',
    onchange: (ev) => cambiarEstado(x, ev.target.value, ev.target),
  }, Object.entries(ESTADOS).map(([clave, info]) => h('option', { value: clave, text: info.panel, selected: clave === estado })));

  return h('article', { class: `pedido${estado === 'nuevo' ? ' pedido-nuevo' : ''}` },
    h('div', { class: 'pedido-cabeza' },
      imagenSegura(p.imagen) ? h('img', { src: fotoTamano(p.imagen, 135), alt: '', width: 72, height: 72, loading: 'lazy', referrerpolicy: 'no-referrer' }) : null,
      h('div', { class: 'pedido-titulo' },
        h('p', { class: 'pedido-producto', text: `${p.marca ? `${p.marca} · ` : ''}${p.nombre}` }),
        h('p', { class: 'pedido-linea' }, h('strong', { text: `Talla ${p.talla}` }), ` · ${soles(x.total)} · ${fecha}`)),
      selector),
    h('dl', { class: 'pedido-datos' },
      h('dt', { text: 'Cliente' }),
      h('dd', null,
        h('strong', { text: String(c.nombre || '') }), ' · ', tel ? `${tel.slice(0, 3)} ${tel.slice(3, 6)} ${tel.slice(6)}` : String(c.telefono || ''),
        ' · ', String(c.email || '')),
      h('dt', { text: 'Entrega' }),
      h('dd', { text: `${e.direccion || ''}, ${e.distrito || ''}, ${e.provincia || ''}, ${e.departamento || ''}${e.referencia ? ` · Ref.: ${e.referencia}` : ''}` }),
      x.nota ? [h('dt', { text: 'Mensaje' }), h('dd', { text: String(x.nota) })] : null,
      privado && privado.nota ? [h('dt', { text: 'Tu nota' }), h('dd', { class: 'pedido-nota-interna', text: privado.nota })] : null),
    h('div', { class: 'pedido-acciones' },
      tel ? h('a', { class: 'btn btn-negro btn-chico', href: `https://wa.me/51${tel}?text=${encodeURIComponent(saludo).replace(/'/g, '%27')}`, target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp') : null,
      tel ? h('a', { class: 'btn btn-linea btn-chico', href: `tel:+51${tel}` }, 'Llamar') : null,
      h('button', {
        type: 'button', class: 'btn btn-linea btn-chico',
        onclick: async () => avisar((await copiarTexto(textoPedido(x))) ? 'Datos del pedido copiados.' : 'No se pudo copiar.', 'ok', 2500),
      }, 'Copiar datos'),
      privado && enlaceSeguro(privado.proveedorUrl)
        ? h('a', { class: 'btn btn-linea btn-chico', href: privado.proveedorUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Ver en proveedor')
        : null,
      h('button', { type: 'button', class: 'btn-enlace pedido-borrar', onclick: () => borrarPedido(x) }, 'Eliminar')));
}

async function cambiarEstado(x, estado, selector) {
  if (!ESTADOS[estado]) return;
  selector.disabled = true;
  try {
    await updateDoc(doc(db, 'pedidos', x.id), { estado, actualizado: serverTimestamp() });
    avisar(`Pedido marcado como "${ESTADOS[estado].panel}".`, 'ok', 2500);
  } catch (err) {
    console.error(err);
    avisar(mensajeError(err, 'No se pudo cambiar el estado.'), 'error');
    pintarPedidos();
  } finally {
    selector.disabled = false;
  }
}

async function borrarPedido(x) {
  const nombre = esPedidoCompleto(x) ? `el pedido de ${x.cliente.nombre}` : 'este pedido de prueba';
  if (!(await confirmar(`¿Eliminar ${nombre}? No se puede deshacer.`, 'Sí, eliminar'))) return;
  try {
    await deleteDoc(doc(db, 'pedidos', x.id));
    avisar('Pedido eliminado.', 'ok', 2500);
  } catch (err) {
    console.error(err);
    avisar(mensajeError(err, 'No se pudo eliminar el pedido.'), 'error');
  }
}

/* ---------- Avisos de pedido nuevo ---------- */
function prepararAudio() {
  if (est.audio) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (Ctx) est.audio = new Ctx();
}

function sonar() {
  if (!$('chk-sonido').checked || !est.audio) return;
  try {
    if (est.audio.state === 'suspended') est.audio.resume();
    const t0 = est.audio.currentTime;
    [880, 1175].forEach((frecuencia, i) => {
      const osc = est.audio.createOscillator();
      const gan = est.audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = frecuencia;
      gan.gain.setValueAtTime(0.0001, t0 + i * 0.18);
      gan.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.18 + 0.02);
      gan.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.18 + 0.32);
      osc.connect(gan).connect(est.audio.destination);
      osc.start(t0 + i * 0.18);
      osc.stop(t0 + i * 0.18 + 0.35);
    });
  } catch (err) {
    console.warn(err);
  }
}

function anunciarPedidos(nuevos) {
  sonar();
  const primero = nuevos[0];
  const detalle = esPedidoCompleto(primero)
    ? `${primero.cliente.nombre}: ${primero.producto.nombre}, talla ${primero.producto.talla}`
    : 'Revisa el panel.';
  avisar(nuevos.length === 1 ? `Pedido nuevo de ${detalle}` : `${nuevos.length} pedidos nuevos`, 'ok', 8000);
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      const n = new Notification(nuevos.length === 1 ? 'Pedido nuevo — Kicks al Toque' : `${nuevos.length} pedidos nuevos — Kicks al Toque`, {
        body: detalle, icon: 'img/favicon-192.png', tag: 'kat-pedido',
      });
      n.onclick = () => { window.focus(); window.location.hash = '#pedidos'; n.close(); };
    } catch (err) {
      console.warn(err);
    }
  }
}

function pintarBotonAvisos() {
  const b = $('btn-avisos-escritorio');
  if (!('Notification' in window)) {
    b.hidden = true;
    return;
  }
  if (Notification.permission === 'granted') {
    b.textContent = 'Avisos de escritorio activos';
    b.disabled = true;
  } else if (Notification.permission === 'denied') {
    b.textContent = 'Avisos bloqueados en el navegador';
    b.disabled = true;
  }
}

/* ---------- Exportar a Excel (CSV) ---------- */
function celdaCsv(valor) {
  let s = String(valor ?? '');
  // Evita que Excel interprete como fórmula un texto escrito por un cliente.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function exportarPedidos() {
  const filas = [['Fecha', 'Estado', 'Cliente', 'Celular', 'Correo', 'Departamento', 'Provincia', 'Distrito', 'Dirección', 'Referencia', 'Marca', 'Producto', 'Talla', 'Total (S/)', 'Mensaje']];
  const todos = [...est.pedidos.values()].filter(esPedidoCompleto)
    .sort((a, b) => (fechaPedido(b)?.getTime() || 0) - (fechaPedido(a)?.getTime() || 0));
  if (!todos.length) {
    avisar('Todavía no hay pedidos para descargar.');
    return;
  }
  for (const x of todos) {
    const e = x.entrega || {};
    filas.push([fechaHora(fechaPedido(x)), (ESTADOS[x.estado] || ESTADOS.nuevo).panel, x.cliente.nombre, x.cliente.telefono, x.cliente.email,
      e.departamento, e.provincia, e.distrito, e.direccion, e.referencia, x.producto.marca, x.producto.nombre, x.producto.talla, x.total, x.nota]);
  }
  // La marca inicial (BOM) hace que Excel lea bien las tildes.
  const csv = String.fromCharCode(0xFEFF) + filas.map((f) => f.map(celdaCsv).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `pedidos-kat-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* =====================================================================
   Productos
   ===================================================================== */
function productoCompleto(d) {
  return d && typeof d.nombre === 'string' && typeof d.marca === 'string' && typeof d.precio === 'number'
    && Array.isArray(d.imagenes) && d.imagenes.length > 0 && Array.isArray(d.tallas)
    && typeof d.activo === 'boolean' && typeof d.destacado === 'boolean';
}

async function cargarProductos() {
  const caja = $('productos-lista');
  vaciar(caja, h('p', { class: 'panel-vacio', text: 'Cargando productos…' }));
  est.cargandoProductos = true;
  try {
    const [snapProd, snapPriv, disp] = await Promise.all([
      getDocs(collection(db, 'productos')),
      getDocs(collection(db, 'productosPrivado')),
      fetch(`disponibilidad.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    est.disponibilidad = disp && typeof disp === 'object' && disp.productos ? disp : null;
    const lista = [];
    snapProd.forEach((d) => lista.push({ id: d.id, ...d.data() }));
    lista.sort((a, b) => ((a.orden ?? 9999) - (b.orden ?? 9999)) || String(a.nombre).localeCompare(String(b.nombre), 'es'));
    est.productos = lista;
    est.privados = new Map();
    snapPriv.forEach((d) => est.privados.set(d.id, d.data()));
    est.productosListos = true;
    pintarProductos();
    if (est.pedidosListos) pintarPedidos();
  } catch (err) {
    console.error(err);
    vaciar(caja, h('p', { class: 'panel-vacio', text: mensajeError(err, 'No se pudieron cargar los productos. Recarga la página.') }));
  } finally {
    est.cargandoProductos = false;
  }
}

// Lo que dice la última revisión automática de la tienda del proveedor.
function hace(fecha) {
  const min = Math.round((Date.now() - fecha) / 60000);
  if (min < 2) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const horas = Math.round(min / 60);
  if (horas < 48) return `hace ${horas} h`;
  return `hace ${Math.round(horas / 24)} días`;
}

function estadoProveedor(p) {
  const d = est.disponibilidad && est.disponibilidad.productos ? est.disponibilidad.productos[p.id] : null;
  if (!d) {
    return h('p', { class: 'producto-fila-fv', text: 'Proveedor: aún sin revisión automática (se usan las tallas cargadas aquí).' });
  }
  const fecha = Date.parse(d.revisado || '');
  const partes = [];
  const alertas = [];
  partes.push(d.agotado ? 'agotado' : `${(d.tallas || []).length} tallas disponibles`);
  if (typeof d.precio === 'number') {
    partes.push(`precio ${soles(d.precio)}${d.oferta ? ' (en oferta)' : ''}`);
    if (d.precio <= p.precio) alertas.push(`En el proveedor cuesta ${soles(d.precio)}, igual o menos que tu precio: la tienda lo muestra como "No disponible" hasta que lo ajustes.`);
    else {
      const oficial = (est.privados.get(p.id) || {}).precioOficial;
      if (typeof oficial === 'number' && Math.abs(d.precio - oficial) >= 1) alertas.push(`El precio en el proveedor cambió: ahora es ${soles(d.precio)} (tenías anotado ${soles(oficial)}).`);
    }
  }
  if (Number.isFinite(fecha)) partes.push(`revisado ${hace(fecha)}`);
  return h('div', null,
    h('p', { class: `producto-fila-fv${d.agotado ? ' fv-agotado' : ''}`, text: `Proveedor: ${partes.join(' · ')}` }),
    alertas.map((x) => h('p', { class: 'producto-fila-alerta', text: x })));
}

// Lista que usa la sincronización automática (se guarda como secreto en GitHub).
async function copiarMapaProveedor() {
  if (!est.productosListos) await cargarProductos();
  const mapa = {};
  for (const p of est.productos) {
    const priv = est.privados.get(p.id) || {};
    const m = /\/product\/([0-9]{5,12})(?:[/?#]|$)/.exec(String(priv.proveedorUrl || ''));
    if (!m) continue;
    mapa[p.id] = [m[1], typeof priv.fvColor === 'string' ? priv.fvColor : ''];
  }
  const n = Object.keys(mapa).length;
  if (!n) {
    avisar('Ningún producto tiene enlace del proveedor.', 'error');
    return;
  }
  const ok = await copiarTexto(JSON.stringify(mapa));
  avisar(ok
    ? `Copiada la lista de ${n} modelos. Pégala en GitHub → kicksaltoque → Settings → Secrets and variables → Actions → FV_MAPA → Update.`
    : 'No se pudo copiar. Inténtalo de nuevo.', ok ? 'ok' : 'error', 12000);
}

function pintarProductos() {
  const caja = $('productos-lista');
  const lista = est.productos;
  const visibles = lista.filter((p) => productoCompleto(p) && p.activo).length;
  $('productos-resumen').textContent = lista.length
    ? `${lista.length} productos en total · ${visibles} visibles en la tienda · ${lista.filter((p) => p.destacado === true).length} destacados.`
    : '';
  if (!lista.length) {
    vaciar(caja, h('div', { class: 'panel-vacio' },
      h('p', { text: 'Tu catálogo está vacío.' }),
      h('p', { text: 'Pulsa "Importar catálogo inicial" para cargar de una vez los modelos de tu hoja de precios, o "Nuevo producto" para crear uno a mano.' })));
    return;
  }
  vaciar(caja, lista.map((p) => {
    if (!productoCompleto(p)) {
      return h('article', { class: 'producto-fila producto-incompleto' },
        h('div', { class: 'producto-fila-foto' }),
        h('div', { class: 'producto-fila-texto' },
          h('p', { class: 'producto-fila-nombre', text: String(p.nombre || p.id) }),
          h('p', { class: 'producto-fila-detalle', text: 'Producto de las pruebas anteriores (le faltan datos). No se muestra en la tienda.' })),
        h('div', { class: 'producto-fila-acciones' },
          h('button', { type: 'button', class: 'btn btn-linea btn-chico', onclick: () => borrarProducto(p) }, 'Eliminar')));
    }
    const privado = est.privados.get(p.id);
    return h('article', { class: `producto-fila${p.activo ? '' : ' producto-oculto'}` },
      h('div', { class: 'producto-fila-foto' },
        imagenSegura(p.imagenes[0]) ? h('img', { src: fotoTamano(p.imagenes[0], 135), alt: '', width: 72, height: 72, loading: 'lazy', referrerpolicy: 'no-referrer' }) : null),
      h('div', { class: 'producto-fila-texto' },
        h('p', { class: 'producto-fila-nombre', text: `${p.marca} · ${p.nombre}` }),
        h('p', { class: 'producto-fila-detalle' },
          h('strong', { text: soles(p.precio) }),
          typeof p.precioTienda === 'number' ? ` (en tienda ${soles(p.precioTienda)})` : '',
          ` · ${p.tallas.length} ${p.tallas.length === 1 ? 'talla' : 'tallas'} · ${p.imagenes.length} ${p.imagenes.length === 1 ? 'foto' : 'fotos'}`,
          p.activo ? '' : ' · OCULTO'),
        estadoProveedor(p),
        privado && privado.nota ? h('p', { class: 'producto-fila-nota', text: `Nota: ${privado.nota}` }) : null),
      h('div', { class: 'producto-fila-acciones' },
        h('label', { class: 'interruptor' },
          h('input', { type: 'checkbox', checked: p.activo, onchange: (ev) => alternar(p, 'activo', ev.target) }),
          h('span', { text: 'Visible' })),
        h('label', { class: 'interruptor' },
          h('input', { type: 'checkbox', checked: p.destacado, onchange: (ev) => alternar(p, 'destacado', ev.target) }),
          h('span', { text: 'Destacado' })),
        h('button', { type: 'button', class: 'btn btn-linea btn-chico', onclick: () => abrirEditor(p) }, 'Editar'),
        h('button', { type: 'button', class: 'btn-enlace', onclick: () => borrarProducto(p) }, 'Eliminar')));
  }));
}

async function alternar(p, campo, casilla) {
  casilla.disabled = true;
  try {
    await updateDoc(doc(db, 'productos', p.id), { [campo]: casilla.checked, actualizado: serverTimestamp() });
    p[campo] = casilla.checked;
    pintarProductos();
  } catch (err) {
    console.error(err);
    casilla.checked = !casilla.checked;
    avisar(mensajeError(err, 'No se pudo guardar el cambio.'), 'error');
  } finally {
    casilla.disabled = false;
  }
}

async function borrarProducto(p) {
  if (!(await confirmar(`¿Eliminar "${p.nombre || p.id}" del catálogo? No se puede deshacer.`, 'Sí, eliminar'))) return;
  try {
    const lote = writeBatch(db);
    lote.delete(doc(db, 'productos', p.id));
    lote.delete(doc(db, 'productosPrivado', p.id));
    await lote.commit();
    est.productos = est.productos.filter((x) => x.id !== p.id);
    est.privados.delete(p.id);
    pintarProductos();
    avisar('Producto eliminado.', 'ok', 2500);
  } catch (err) {
    console.error(err);
    avisar(mensajeError(err, 'No se pudo eliminar el producto.'), 'error');
  }
}

/* ---------- Editor ---------- */
function pintarFotos() {
  const caja = $('ed-fotos');
  vaciar(caja, est.fotos.map((url, i) => {
    const vista = h('div', { class: 'foto-vista' });
    const pintarVista = () => {
      const segura = imagenSegura(est.fotos[i]);
      vaciar(vista, segura ? h('img', { src: fotoTamano(segura, 135), alt: '', width: 56, height: 56, referrerpolicy: 'no-referrer' }) : null);
    };
    pintarVista();
    const mover = (delta) => {
      const j = i + delta;
      if (j < 0 || j >= est.fotos.length) return;
      [est.fotos[i], est.fotos[j]] = [est.fotos[j], est.fotos[i]];
      pintarFotos();
    };
    return h('div', { class: 'foto-fila' },
      vista,
      h('div', { class: 'foto-campo' },
        i === 0 ? h('span', { class: 'foto-principal', text: 'Principal' }) : null,
        h('input', {
          type: 'url', value: url, placeholder: 'https://…', maxlength: 600, 'aria-label': `Dirección de la foto ${i + 1}`,
          oninput: (ev) => { est.fotos[i] = ev.target.value; pintarVista(); },
        })),
      h('button', { type: 'button', class: 'btn-icono', 'aria-label': `Subir la foto ${i + 1}`, disabled: i === 0, onclick: () => mover(-1) }, icono('arriba', 18)),
      h('button', { type: 'button', class: 'btn-icono', 'aria-label': `Bajar la foto ${i + 1}`, disabled: i === est.fotos.length - 1, onclick: () => mover(1) }, icono('abajo', 18)),
      h('button', {
        type: 'button', class: 'btn-icono', 'aria-label': `Quitar la foto ${i + 1}`,
        onclick: () => { est.fotos.splice(i, 1); if (!est.fotos.length) est.fotos.push(''); pintarFotos(); },
      }, icono('cerrar', 18)));
  }));
  $('btn-agregar-foto').disabled = est.fotos.length >= 12;
}

function abrirEditor(p = null) {
  est.editando = p;
  const privado = p ? (est.privados.get(p.id) || {}) : {};
  $('editor-titulo').textContent = p ? 'Editar producto' : 'Nuevo producto';
  $('ed-nombre').value = p ? p.nombre : '';
  $('ed-marca').value = p ? p.marca : '';
  $('ed-orden').value = p && typeof p.orden === 'number' ? p.orden : (est.productos.length + 1);
  $('ed-precio').value = p ? p.precio : '';
  $('ed-precio-tienda').value = p && typeof p.precioTienda === 'number' ? p.precioTienda : '';
  $('ed-descripcion').value = p && typeof p.descripcion === 'string' ? p.descripcion : '';
  $('ed-detalles').value = p && Array.isArray(p.detalles) ? p.detalles.join('\n') : '';
  $('ed-tallas').value = p ? p.tallas.join('\n') : '';
  $('ed-activo').checked = p ? p.activo : true;
  $('ed-destacado').checked = p ? p.destacado : false;
  $('ed-proveedor').value = typeof privado.proveedorUrl === 'string' ? privado.proveedorUrl : '';
  $('ed-nota').value = typeof privado.nota === 'string' ? privado.nota : '';
  est.fotos = p ? [...p.imagenes] : [''];
  pintarFotos();
  vaciar($('ed-marcas'), [...new Set(est.productos.map((x) => x.marca).filter((m) => typeof m === 'string'))].map((m) => h('option', { value: m })));
  mostrarError($('ed-error'), '');
  const dlg = $('dlg-editor');
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}

function lineas(texto, maxLineas, maxLargo) {
  return [...new Set(String(texto).split('\n').map((x) => limpiar(x, maxLargo)).filter(Boolean))].slice(0, maxLineas);
}

function numero(valor) {
  const n = Number(String(valor).replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

function identificador(nombre, existentes) {
  const base = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'producto';
  if (!existentes.has(base)) return base;
  let id;
  do { id = `${base}-${Math.random().toString(36).slice(2, 6)}`; } while (existentes.has(id));
  return id;
}

// Convierte lo escrito en el formulario (o en el archivo de importación) en el
// documento exacto que aceptan las reglas. Devuelve { datos } o { error }.
function prepararProducto(entrada) {
  const nombre = limpiar(entrada.nombre, 120);
  const marca = limpiar(entrada.marca, 40);
  const precio = numero(entrada.precio);
  const precioTienda = entrada.precioTienda === '' || entrada.precioTienda === null || entrada.precioTienda === undefined ? null : numero(entrada.precioTienda);
  const imagenes = [...new Set((entrada.imagenes || []).map((u) => imagenSegura(String(u || ''))).filter(Boolean))];
  const tallas = lineas((entrada.tallas || []).join('\n'), 40, 30);
  const detalles = lineas((entrada.detalles || []).join('\n'), 20, 120);
  const descripcion = limpiarParrafos(entrada.descripcion || '', 3000);
  const orden = Number.isFinite(Number(entrada.orden)) && Number(entrada.orden) > 0 ? Math.round(Number(entrada.orden)) : 999;

  if (nombre.length < 2) return { error: 'Escribe el nombre del modelo.' };
  if (!marca) return { error: 'Escribe la marca.' };
  if (!(precio > 0) || precio > 100000) return { error: 'Escribe tu precio de venta en soles (mayor que 0).' };
  if (precioTienda !== null && (!(precioTienda > 0) || precioTienda > 100000)) return { error: 'El precio en tienda no es válido.' };
  if (precioTienda !== null && precioTienda <= precio) return { error: 'El precio en tienda debe ser mayor que tu precio de venta. Si no lo es, déjalo vacío.' };
  if (!imagenes.length) return { error: 'Agrega al menos una foto (la dirección debe empezar con https://).' };
  if ((entrada.imagenes || []).filter((u) => String(u || '').trim()).length !== imagenes.length) {
    return { error: 'Hay una dirección de foto repetida o que no es válida. Revisa que empiecen con https://.' };
  }
  if (imagenes.length > 12) return { error: 'Máximo 12 fotos por producto.' };

  const datos = {
    nombre, marca, precio, imagenes, tallas, detalles, descripcion, orden,
    destacado: entrada.destacado === true,
    activo: entrada.activo === true,
  };
  if (precioTienda !== null) datos.precioTienda = precioTienda;
  return { datos };
}

async function guardarProducto(e) {
  e.preventDefault();
  const error = $('ed-error');
  const { datos, error: problema } = prepararProducto({
    nombre: $('ed-nombre').value,
    marca: $('ed-marca').value,
    precio: $('ed-precio').value,
    precioTienda: '', // el precio de tienda ya no se guarda ni se muestra
    imagenes: est.fotos,
    tallas: $('ed-tallas').value.split('\n'),
    detalles: $('ed-detalles').value.split('\n'),
    descripcion: $('ed-descripcion').value,
    orden: $('ed-orden').value,
    destacado: $('ed-destacado').checked,
    activo: $('ed-activo').checked,
  });
  if (problema) return mostrarError(error, problema);

  const proveedor = $('ed-proveedor').value.trim();
  if (proveedor && !/^https:\/\//i.test(enlaceSeguro(proveedor))) return mostrarError(error, 'El enlace del proveedor debe empezar con https://');
  mostrarError(error, '');

  const previo = est.editando;
  const id = previo ? previo.id : identificador(datos.nombre, new Set(est.productos.map((x) => x.id)));
  datos.creado = previo && previo.creado ? previo.creado : serverTimestamp();
  datos.actualizado = serverTimestamp();
  const privado = { proveedorUrl: proveedor.slice(0, 600), nota: limpiar($('ed-nota').value, 500), actualizado: serverTimestamp() };
  const anterior = est.privados.get(id) || {};
  if (typeof anterior.precioOficial === 'number') privado.precioOficial = anterior.precioOficial;
  if (typeof anterior.revisado === 'string') privado.revisado = anterior.revisado;
  if (typeof anterior.fvColor === 'string') privado.fvColor = anterior.fvColor;

  const boton = $('btn-guardar-producto');
  boton.disabled = true;
  try {
    const lote = writeBatch(db);
    lote.set(doc(db, 'productos', id), datos);
    lote.set(doc(db, 'productosPrivado', id), privado);
    await lote.commit();
    $('dlg-editor').close();
    avisar(previo ? 'Cambios guardados.' : 'Producto creado.', 'ok', 3000);
    await cargarProductos();
  } catch (err) {
    console.error(err);
    mostrarError(error, err && err.code === 'permission-denied'
      ? 'La base de datos rechazó el producto. Revisa los datos; si todo se ve bien, recarga la página e inténtalo otra vez.'
      : mensajeError(err, 'No se pudo guardar el producto. Inténtalo de nuevo.'));
  } finally {
    boton.disabled = false;
  }
}

/* ---------- Importar el catálogo inicial ---------- */
// El archivo vive en la carpeta "privado" (trae tus notas y enlaces de
// proveedor), que NO se publica en internet. En tu computadora se lee solo;
// si no está disponible, se pide elegirlo a mano.
async function leerCatalogoInicial() {
  try {
    const r = await fetch('privado/catalogo-inicial.json', { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } catch {
    return new Promise((resolver) => {
      const selector = $('archivo-catalogo');
      selector.value = '';
      selector.onchange = async () => {
        const archivo = selector.files && selector.files[0];
        if (!archivo || archivo.size > 2 * 1024 * 1024) return resolver(null);
        try { resolver(JSON.parse(await archivo.text())); } catch { resolver(null); }
      };
      avisar('Elige el archivo catalogo-inicial.json (está en la carpeta "privado" de tu proyecto).', 'info', 7000);
      selector.click();
    });
  }
}

async function importarCatalogo() {
  const catalogo = await leerCatalogoInicial();
  if (!catalogo || typeof catalogo !== 'object') {
    avisar('No se pudo leer el archivo del catálogo.', 'error');
    return;
  }
  if (!est.productosListos) await cargarProductos();
  const porId = new Map(est.productos.map((x) => [x.id, x]));
  const idValido = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(id);
  const candidatos = (Array.isArray(catalogo.productos) ? catalogo.productos : [])
    .filter((x) => x && idValido(x.id) && !porId.has(x.id));
  // Cambios a modelos que ya están: solo tallas, precios y visibilidad.
  let cambios = (Array.isArray(catalogo.actualizar) ? catalogo.actualizar : [])
    .filter((x) => x && idValido(x.id) && porId.has(x.id));
  // "quitarPrecioTienda": borra el precio de tienda de TODOS los productos.
  const quitarPrecio = catalogo.quitarPrecioTienda === true;
  if (quitarPrecio) {
    const yaListados = new Set(cambios.map((c) => c.id));
    for (const x of est.productos) {
      if (typeof x.precioTienda === 'number' && !yaListados.has(x.id)) cambios.push({ id: x.id });
    }
  }
  if (!candidatos.length && !cambios.length) {
    avisar('No hay nada nuevo: todos los productos del archivo ya están cargados.');
    return;
  }
  const partes = [];
  if (candidatos.length) partes.push(`se agregarán ${candidatos.length} productos nuevos`);
  if (cambios.length) partes.push(`se actualizarán ${cambios.length} existentes (tallas, precios y visibilidad${quitarPrecio ? '; se quita el precio de tienda' : ''})`);
  if (!(await confirmar(`Con este archivo ${partes.join(' y ')}. ¿Continuar?`, 'Sí, continuar'))) return;

  const lote = writeBatch(db);
  let nuevos = 0;
  let actualizados = 0;
  const fallidos = [];
  for (const x of candidatos) {
    const { datos, error } = prepararProducto(x.publico || {});
    if (error) {
      fallidos.push(`${x.id}: ${error}`);
      continue;
    }
    const priv = x.privado || {};
    lote.set(doc(db, 'productos', x.id), { ...datos, creado: serverTimestamp(), actualizado: serverTimestamp() });
    const privado = {
      proveedorUrl: /^https:\/\//i.test(enlaceSeguro(String(priv.proveedorUrl || ''))) ? String(priv.proveedorUrl).slice(0, 600) : '',
      nota: limpiar(priv.nota, 500),
      actualizado: serverTimestamp(),
    };
    if (typeof priv.precioOficial === 'number') privado.precioOficial = priv.precioOficial;
    if (typeof priv.revisado === 'string') privado.revisado = limpiar(priv.revisado, 20);
    if (typeof priv.fvColor === 'string') privado.fvColor = limpiar(priv.fvColor, 40);
    lote.set(doc(db, 'productosPrivado', x.id), privado);
    nuevos += 1;
  }
  for (const c of cambios) {
    const actual = porId.get(c.id);
    const entrada = {
      nombre: actual.nombre,
      marca: actual.marca,
      precio: 'precio' in c ? c.precio : actual.precio,
      precioTienda: quitarPrecio ? null : ('precioTienda' in c ? c.precioTienda : actual.precioTienda),
      imagenes: actual.imagenes,
      tallas: Array.isArray(c.tallas) ? c.tallas : actual.tallas,
      detalles: actual.detalles || [],
      descripcion: actual.descripcion || '',
      orden: actual.orden,
      destacado: actual.destacado === true,
      activo: typeof c.activo === 'boolean' ? c.activo : actual.activo === true,
    };
    const { datos, error } = prepararProducto(entrada);
    if (error) {
      fallidos.push(`${c.id}: ${error}`);
      continue;
    }
    if (quitarPrecio && typeof actual.precioTienda === 'number') {
      // Se reescribe el documento completo, ya sin el precio de tienda.
      lote.set(doc(db, 'productos', c.id), { ...datos, creado: actual.creado || serverTimestamp(), actualizado: serverTimestamp() });
    } else {
      const cambio = { tallas: datos.tallas, precio: datos.precio, activo: datos.activo, actualizado: serverTimestamp() };
      if ('precioTienda' in datos) cambio.precioTienda = datos.precioTienda;
      lote.update(doc(db, 'productos', c.id), cambio);
    }
    if (typeof c.fvColor === 'string') lote.set(doc(db, 'productosPrivado', c.id), { fvColor: limpiar(c.fvColor, 40) }, { merge: true });
    actualizados += 1;
  }
  if (fallidos.length) console.warn('Productos no importados:', fallidos);
  if (!nuevos && !actualizados) {
    avisar('Ningún producto del archivo es válido.', 'error');
    return;
  }
  try {
    await lote.commit();
    const hecho = [];
    if (nuevos) hecho.push(`${nuevos} nuevos`);
    if (actualizados) hecho.push(`${actualizados} actualizados`);
    avisar(`Listo: ${hecho.join(' y ')}.${fallidos.length ? ` ${fallidos.length} con datos inválidos (no se tocaron).` : ''}`, 'ok', 6000);
    await cargarProductos();
  } catch (err) {
    console.error(err);
    avisar(mensajeError(err, 'No se pudo importar el catálogo.'), 'error');
  }
}

/* =====================================================================
   Opiniones
   ===================================================================== */
async function cargarOpiniones() {
  if (!est.esAdmin) return;
  try {
    const snap = await getDocs(collection(db, 'resenas'));
    const lista = [];
    snap.forEach((d) => lista.push({ id: d.id, ...d.data() }));
    const peso = { pendiente: 0, aprobada: 1, oculta: 2 };
    lista.sort((a, b) => ((peso[a.estado] ?? 0) - (peso[b.estado] ?? 0)) || ((aFecha(b.fecha)?.getTime() || 0) - (aFecha(a.fecha)?.getTime() || 0)));
    est.opiniones = lista;
    est.opinionesListas = true;
    pintarOpiniones();
  } catch (err) {
    console.error(err);
    vaciar($('opiniones-lista'), h('p', { class: 'panel-vacio', text: mensajeError(err, 'No se pudieron cargar las opiniones.') }));
  }
}

function pintarOpiniones() {
  const pendientes = est.opiniones.filter((o) => o.estado === 'pendiente').length;
  const insignia = $('insignia-opiniones');
  insignia.textContent = String(pendientes);
  insignia.hidden = pendientes === 0;

  const caja = $('opiniones-lista');
  if (!est.opiniones.length) {
    vaciar(caja, h('p', { class: 'panel-vacio', text: 'Todavía no hay opiniones. Cuando un cliente escriba una, aparecerá aquí para que la apruebes.' }));
    return;
  }
  const etiquetas = { pendiente: 'Pendiente de revisar', aprobada: 'Publicada', oculta: 'Oculta' };
  vaciar(caja, est.opiniones.map((o) => {
    const estado = etiquetas[o.estado] ? o.estado : 'pendiente';
    return h('article', { class: `opinion-fila opinion-${estado}` },
      h('div', { class: 'opinion-cabeza' },
        h('span', { class: 'opinion-nombre', text: String(o.nombre || 'Cliente') }),
        estrellas(o.estrellas),
        h('span', { class: `estado estado-${estado === 'aprobada' ? 'confirmado' : estado === 'oculta' ? 'cancelado' : 'nuevo'}`, text: etiquetas[estado] }),
        h('span', { class: 'opinion-fecha', text: fechaCorta(o.fecha) })),
      o.comentario ? h('p', { class: 'opinion-texto', text: String(o.comentario) }) : h('p', { class: 'opinion-texto opinion-sin-texto', text: 'Sin comentario.' }),
      h('div', { class: 'pedido-acciones' },
        estado !== 'aprobada' ? h('button', { type: 'button', class: 'btn btn-negro btn-chico', onclick: () => moderar(o, 'aprobada') }, 'Aprobar y publicar') : null,
        estado !== 'oculta' ? h('button', { type: 'button', class: 'btn btn-linea btn-chico', onclick: () => moderar(o, 'oculta') }, 'Ocultar') : null,
        h('button', { type: 'button', class: 'btn-enlace', onclick: () => borrarOpinion(o) }, 'Eliminar')));
  }));
}

async function moderar(o, estado) {
  try {
    await updateDoc(doc(db, 'resenas', o.id), { estado });
    o.estado = estado;
    pintarOpiniones();
    avisar(estado === 'aprobada' ? 'Opinión publicada en la tienda.' : 'Opinión oculta.', 'ok', 2500);
  } catch (err) {
    console.error(err);
    avisar(mensajeError(err, 'No se pudo actualizar la opinión.'), 'error');
  }
}

async function borrarOpinion(o) {
  if (!(await confirmar(`¿Eliminar la opinión de ${o.nombre || 'este cliente'}? No se puede deshacer.`, 'Sí, eliminar'))) return;
  try {
    await deleteDoc(doc(db, 'resenas', o.id));
    est.opiniones = est.opiniones.filter((x) => x.id !== o.id);
    pintarOpiniones();
    avisar('Opinión eliminada.', 'ok', 2500);
  } catch (err) {
    console.error(err);
    avisar(mensajeError(err, 'No se pudo eliminar la opinión.'), 'error');
  }
}

/* =====================================================================
   Seguridad: diagnóstico y lista de control
   ===================================================================== */
// Cada prueba intenta algo que un extraño NO debería poder hacer.
async function rechazado(tarea) {
  try {
    await tarea();
    return false;
  } catch (err) {
    if (err && err.code === 'permission-denied') return true;
    throw err;
  }
}

async function diagnosticar() {
  const caja = $('diagnostico-resultado');
  const boton = $('btn-diagnostico');
  boton.disabled = true;
  vaciar(caja, h('p', { class: 'panel-vacio', text: 'Probando…' }));
  const anon = conexionAnonima();
  const marca = `diagnostico-${Date.now()}`;

  const pruebas = [
    { nombre: 'Un visitante puede ver el catálogo', debe: 'permitir',
      tarea: () => getDocs(query(collection(anon, 'productos'), where('activo', '==', true), limit(1))) },
    { nombre: 'Un visitante no puede ver productos ocultos', debe: 'rechazar',
      tarea: () => getDocs(query(collection(anon, 'productos'), limit(1))) },
    { nombre: 'Un visitante no puede leer los pedidos', debe: 'rechazar',
      tarea: () => getDocs(query(collection(anon, 'pedidos'), limit(1))) },
    { nombre: 'Un visitante no puede leer los datos de los clientes', debe: 'rechazar',
      tarea: () => getDocs(query(collection(anon, 'usuarios'), limit(1))) },
    { nombre: 'Un visitante no puede ver tus notas ni tu proveedor', debe: 'rechazar',
      tarea: () => getDocs(query(collection(anon, 'productosPrivado'), limit(1))) },
    { nombre: 'Un visitante no puede leer opiniones sin aprobar', debe: 'rechazar',
      tarea: () => getDocs(query(collection(anon, 'resenas'), limit(1))) },
    { nombre: 'Un visitante no puede crear ni cambiar productos', debe: 'rechazar', limpiar: ['productos', marca],
      tarea: () => setDoc(doc(anon, 'productos', marca), { nombre: 'Prueba', marca: 'Prueba', precio: 1, imagenes: ['https://example.com/x.jpg'], tallas: [], destacado: false, activo: false }) },
    { nombre: 'Un visitante no puede crear pedidos sin cuenta', debe: 'rechazar', limpiar: ['pedidos', marca],
      tarea: () => setDoc(doc(anon, 'pedidos', marca), { estado: 'nuevo', total: 1 }) },
    { nombre: 'Nadie puede volverse administrador desde la página', debe: 'rechazar', limpiar: ['admins', marca],
      tarea: () => setDoc(doc(db, 'admins', marca), { rol: 'admin' }) },
    { nombre: 'Un visitante no puede escribir en otras colecciones', debe: 'rechazar', limpiar: ['otros', marca],
      tarea: () => setDoc(doc(anon, 'otros', marca), { a: 1 }) },
  ];

  const filas = [];
  let fallas = 0;
  for (const p of pruebas) {
    let bien = false;
    let detalle = '';
    try {
      const fueRechazado = await rechazado(p.tarea);
      bien = p.debe === 'rechazar' ? fueRechazado : !fueRechazado;
      if (!bien) detalle = p.debe === 'rechazar' ? 'Se permitió y debía rechazarse.' : 'Se rechazó y debía permitirse.';
      if (!fueRechazado && p.limpiar) {
        try { await deleteDoc(doc(db, p.limpiar[0], p.limpiar[1])); } catch (err) { console.warn(err); }
      }
    } catch (err) {
      detalle = `No se pudo probar (${(err && err.code) || 'sin conexión'}).`;
    }
    if (!bien) fallas += 1;
    filas.push(h('li', { class: bien ? 'diag-bien' : 'diag-mal' },
      h('span', { class: 'diag-marca', 'aria-hidden': 'true' }, icono(bien ? 'check' : 'cerrar', 18)),
      h('span', null, h('strong', { text: p.nombre }), detalle ? ` — ${detalle}` : '')));
  }

  vaciar(caja,
    h('p', { class: fallas ? 'campo-error diag-resumen' : 'campo-ok diag-resumen' },
      fallas
        ? `Atención: ${fallas} de ${pruebas.length} pruebas fallaron. Lo más probable es que las reglas de firestore.rules no estén publicadas. Publícalas (paso 1 de LEEME.md) y vuelve a probar.`
        : `Todo en orden: las ${pruebas.length} pruebas pasaron. La base de datos rechaza lo que debe rechazar.`),
    h('ul', { class: 'diag-lista' }, filas));
  boton.disabled = false;
}

function pintarListaControl() {
  const proyecto = encodeURIComponent(firebaseConfig.projectId);
  const puntos = [
    ['Restringe la clave web a tus dominios',
      'En Google Cloud, edita la clave "Browser key" y en "Restricciones de sitios web" deja solo tus dominios (y localhost / 127.0.0.1 para tus pruebas). Así nadie puede usar tu clave desde otra página.',
      `https://console.cloud.google.com/apis/credentials?project=${proyecto}`],
    ['Exige contraseñas fuertes en el servidor',
      'En Authentication › Configuración › Política de contraseñas, activa "Exigir" con mínimo 8 caracteres, letras y números. La página ya lo pide, pero así también lo exige Firebase.',
      `${CONSOLA}/authentication/settings`],
    ['Protección contra enumeración de correos',
      'En Authentication › Configuración › Acciones del usuario, deja activada la "Protección de enumeración de correos electrónicos".',
      `${CONSOLA}/authentication/settings`],
    ['Activa App Check cuando publiques la tienda',
      'App Check (con reCAPTCHA) hace que solo tu página pueda hablar con tu base de datos, y frena robots y abuso. Actívalo cuando ya tengas tu dominio definitivo.',
      `${CONSOLA}/appcheck`],
    ['Verificación en dos pasos en tu cuenta de Google',
      'Quien entra a tu cuenta de Google controla todo el proyecto. Activa la verificación en dos pasos.',
      'https://myaccount.google.com/security'],
    ['Revisa el uso una vez por semana',
      'En Firestore › Uso verás lecturas y escrituras. Un salto raro puede ser señal de abuso.',
      `${CONSOLA}/firestore/usage`],
  ];
  vaciar($('lista-control'), puntos.map(([titulo, texto, enlace]) => h('li', null,
    h('strong', { text: titulo }),
    h('p', { text: texto }),
    h('a', { href: enlace, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir ese ajuste'))));
}

/* =====================================================================
   Eventos y arranque
   ===================================================================== */
function conectar() {
  $('form-ingreso').addEventListener('submit', ingresar);
  $('btn-ad-olvide').addEventListener('click', olvideClave);
  $('btn-salir').addEventListener('click', () => signOut(auth));
  $('btn-sp-salir').addEventListener('click', () => signOut(auth));
  $('btn-sp-comprobar').addEventListener('click', () => alCambiarSesion(auth.currentUser));
  $('btn-copiar-uid').addEventListener('click', async () => {
    avisar((await copiarTexto($('sp-uid').textContent)) ? 'Código copiado.' : 'No se pudo copiar: selecciónalo a mano.', 'ok', 2500);
  });

  window.addEventListener('hashchange', () => irAVista(vistaDelHash()));

  $('btn-exportar').addEventListener('click', exportarPedidos);
  $('btn-avisos-escritorio').addEventListener('click', async () => {
    try { await Notification.requestPermission(); } catch (err) { console.warn(err); }
    pintarBotonAvisos();
  });
  // El navegador solo permite sonido después de un clic del usuario.
  document.addEventListener('click', prepararAudio, { once: true });

  $('btn-nuevo-producto').addEventListener('click', () => abrirEditor(null));
  $('btn-importar').addEventListener('click', importarCatalogo);
  $('btn-mapa-fv').addEventListener('click', copiarMapaProveedor);
  $('btn-agregar-foto').addEventListener('click', () => {
    if (est.fotos.length < 12) est.fotos.push('');
    pintarFotos();
    const campos = $('ed-fotos').querySelectorAll('input');
    if (campos.length) campos[campos.length - 1].focus();
  });
  $('form-producto').addEventListener('submit', guardarProducto);
  for (const b of $('dlg-editor').querySelectorAll('[data-cerrar]')) b.addEventListener('click', () => $('dlg-editor').close());

  $('btn-diagnostico').addEventListener('click', diagnosticar);
  pintarBotonAvisos();
}

conectar();
onAuthStateChanged(auth, alCambiarSesion);
