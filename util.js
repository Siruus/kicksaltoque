// Kicks al Toque — utilidades compartidas por la tienda y el panel.
// Regla de oro de seguridad: los datos que vienen de la base de datos o de un
// formulario NUNCA se insertan como HTML. Todo pasa por h(), que crea nodos de
// texto y filtra enlaces e imágenes.

/* ------------------------------------------------------------------ */
/* Protección contra "clickjacking"                                    */
/* ------------------------------------------------------------------ */
// Si alguien intenta mostrar la página dentro de un marco ajeno, no se pinta.
export function noEnmarcar() {
  if (window.top !== window.self) {
    document.documentElement.hidden = true;
    throw new Error('Esta página no puede mostrarse dentro de otra.');
  }
}

/* ------------------------------------------------------------------ */
/* Enlaces e imágenes seguras                                          */
/* ------------------------------------------------------------------ */
const RUTA_LOCAL = /^(?![a-z][a-z0-9+.-]*:)(?!\/\/)[A-Za-z0-9_.~%/#?=&+@,()\-]+$/i;

// Imágenes: solo https o un archivo del propio sitio (por ejemplo img/foto.jpg).
export function imagenSegura(url) {
  if (typeof url !== 'string') return '';
  const u = url.trim();
  if (!u || u.length > 600) return '';
  if (/^https:\/\/[^\s"'<>\\]+$/i.test(u)) return u;
  if (RUTA_LOCAL.test(u) && !u.startsWith('/')) return u;
  return '';
}

// Enlaces: https, anclas, rutas del propio sitio, teléfono y correo.
export function enlaceSeguro(url) {
  if (typeof url !== 'string') return '';
  const u = url.trim();
  if (!u || u.length > 1000) return '';
  if (/^https:\/\/[^\s"'<>\\]+$/i.test(u)) return u;
  if (/^(tel:\+?[0-9]{6,15}|mailto:[^\s"'<>\\]+)$/i.test(u)) return u;
  if (u.startsWith('#')) return u;
  if (RUTA_LOCAL.test(u) && !u.startsWith('/')) return u;
  return '';
}

// Las fotos alojadas en media.falabella.com aceptan el tamaño en la dirección.
// Para cualquier otro servidor se usa la dirección tal cual.
const FOTO_ESCALABLE = /^(https:\/\/media\.falabella\.com\/falabellaPE\/[A-Za-z0-9_]+)\/[^/]+$/;
export function fotoTamano(url, lado) {
  const segura = imagenSegura(url);
  const m = FOTO_ESCALABLE.exec(segura);
  return m ? `${m[1]}/w=${lado},h=${lado},fit=pad` : segura;
}

/* ------------------------------------------------------------------ */
/* Construcción de elementos sin innerHTML                             */
/* ------------------------------------------------------------------ */
export function h(etiqueta, props, ...hijos) {
  const el = document.createElement(etiqueta);
  if (props) {
    for (const [clave, valor] of Object.entries(props)) {
      if (valor === null || valor === undefined || valor === false) continue;
      if (clave === 'class') el.className = valor;
      else if (clave === 'text') el.textContent = String(valor);
      else if (clave === 'dataset') Object.assign(el.dataset, valor);
      else if (clave === 'style') Object.assign(el.style, valor);
      else if (clave.startsWith('on') && typeof valor === 'function') {
        el.addEventListener(clave.slice(2).toLowerCase(), valor);
      } else if (clave === 'src') {
        const s = imagenSegura(String(valor));
        if (s) el.setAttribute('src', s);
      } else if (clave === 'href') {
        const s = enlaceSeguro(String(valor));
        if (s) el.setAttribute('href', s);
      } else if (typeof valor === 'boolean') {
        if (clave in el) el[clave] = valor;
        else el.setAttribute(clave, '');
      } else {
        el.setAttribute(clave, String(valor));
      }
    }
  }
  agregar(el, hijos);
  return el;
}

function agregar(el, hijos) {
  for (const hijo of hijos.flat(Infinity)) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    el.append(hijo instanceof Node ? hijo : document.createTextNode(String(hijo)));
  }
}

export function vaciar(el, ...hijos) {
  el.replaceChildren();
  agregar(el, hijos);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONOS = {
  izquierda: 'M15 5l-7 7 7 7',
  derecha: 'M9 5l7 7-7 7',
  cerrar: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  usuario: 'M12 12a4 4 0 100-8 4 4 0 000 8zm-7 8a7 7 0 0114 0',
  flecha: 'M5 12h14M13 6l6 6-6 6',
  caja: 'M4 8l8-4 8 4v8l-8 4-8-4V8zm0 0l8 4 8-4M12 12v8',
  campana: 'M6 17h12l-1.5-2.5V11a4.5 4.5 0 00-9 0v3.5L6 17zm4.5 2.5a1.5 1.5 0 003 0',
  copiar: 'M9 9h10v11H9zM5 15V4h10',
  editar: 'M4 20h4l10-10-4-4L4 16v4zM13 7l4 4',
  basura: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  arriba: 'M6 15l6-6 6 6',
  abajo: 'M6 9l6 6 6-6',
  escudo: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z',
};
export function icono(nombre, tam = 20) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(tam));
  svg.setAttribute('height', String(tam));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONOS[nombre] || '');
  svg.append(path);
  return svg;
}

// Estrellas de calificación (1 a 5) como texto accesible.
export function estrellas(n, clase = 'estrellas') {
  const valor = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
  return h('span', { class: clase, role: 'img', 'aria-label': `${valor} de 5 estrellas` },
    h('span', { class: 'llenas', 'aria-hidden': 'true', text: '★'.repeat(valor) }),
    h('span', { class: 'vacias', 'aria-hidden': 'true', text: '★'.repeat(5 - valor) }));
}

/* ------------------------------------------------------------------ */
/* Texto, números y fechas                                             */
/* ------------------------------------------------------------------ */
// Quita caracteres de control, recorta espacios y limita el largo.
export function limpiar(valor, max = 200) {
  return String(valor ?? '')
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u2028-\u202F\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

// Igual que limpiar(), pero conserva los saltos de línea (descripciones).
export function limpiarParrafos(valor, max = 3000) {
  return String(valor ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u2028-\u202F\uFEFF]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

const FORMATO_ENTERO = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 });
const FORMATO_DECIMAL = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function soles(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 'S/ —';
  return 'S/ ' + (Number.isInteger(v) ? FORMATO_ENTERO.format(v) : FORMATO_DECIMAL.format(v));
}

// Celular peruano: 9 dígitos y empieza en 9. Acepta que lo escriban con +51,
// espacios o guiones y devuelve solo los 9 dígitos (o '' si no es válido).
export function celular(valor) {
  let d = String(valor ?? '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('51')) d = d.slice(2);
  return /^9\d{8}$/.test(d) ? d : '';
}

export function correoValido(valor) {
  const v = String(valor ?? '').trim();
  return v.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}

// Quita los espacios que a veces mete el teclado del celular (por ejemplo
// "nombre @hotmail.com") y pasa el correo a minúsculas.
export function limpiarCorreo(valor) {
  return String(valor ?? '').replace(/\s+/g, '').toLowerCase();
}

// Convierte Timestamp de Firestore, Date, número o texto ISO a Date (o null).
export function aFecha(valor) {
  if (!valor) return null;
  if (typeof valor.toDate === 'function') return valor.toDate();
  if (valor instanceof Date) return valor;
  if (typeof valor.seconds === 'number') return new Date(valor.seconds * 1000);
  const f = new Date(valor);
  return Number.isNaN(f.getTime()) ? null : f;
}

const FECHA_CORTA = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short', year: 'numeric' });
const FECHA_HORA = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export function fechaCorta(valor) {
  const f = aFecha(valor);
  return f ? FECHA_CORTA.format(f) : '';
}
export function fechaHora(valor) {
  const f = aFecha(valor);
  return f ? FECHA_HORA.format(f) : '';
}

export function primerNombre(nombre) {
  return limpiar(nombre, 80).split(' ')[0] || '';
}

// "Gonzalo Aranda Pérez" -> "Gonzalo A." (así se firma una opinión pública).
export function nombrePublico(nombre) {
  const partes = limpiar(nombre, 80).split(' ').filter(Boolean);
  if (!partes.length) return 'Cliente';
  const primero = (partes[0][0].toUpperCase() + partes[0].slice(1)).slice(0, 30);
  return partes.length > 1 ? `${primero} ${partes[1][0].toUpperCase()}.` : primero;
}

/* ------------------------------------------------------------------ */
/* Tallas                                                              */
/* ------------------------------------------------------------------ */
// Una talla se guarda como "US 9 · EU 42.5". Se separa para mostrarla en dos líneas.
export function partesTalla(talla) {
  const [principal, ...resto] = String(talla).split(' · ');
  return { principal: principal.trim(), secundaria: resto.join(' · ').trim() };
}

/* ------------------------------------------------------------------ */
/* Estados de un pedido                                                */
/* ------------------------------------------------------------------ */
export const ESTADOS = {
  nuevo: { panel: 'Nuevo', cliente: 'Recibido' },
  contactado: { panel: 'Contactado', cliente: 'En contacto' },
  confirmado: { panel: 'Pagado / confirmado', cliente: 'Confirmado' },
  enviado: { panel: 'En camino', cliente: 'En camino' },
  entregado: { panel: 'Entregado', cliente: 'Entregado' },
  cancelado: { panel: 'Cancelado', cliente: 'Cancelado' },
};

/* ------------------------------------------------------------------ */
/* Avisos breves (zona con aria-live)                                  */
/* ------------------------------------------------------------------ */
export function avisar(mensaje, tipo = 'info', ms = 5000) {
  let zona = document.getElementById('avisos');
  if (!zona) {
    zona = h('div', { id: 'avisos', class: 'avisos', role: 'status', 'aria-live': 'polite' });
    document.body.append(zona);
  }
  // Los diálogos modales viven en la capa superior del navegador: para que el
  // aviso no quede tapado, se muestra dentro del diálogo que esté abierto.
  const abiertos = document.querySelectorAll('dialog[open]');
  const destino = abiertos.length ? abiertos[abiertos.length - 1] : document.body;
  if (zona.parentElement !== destino) destino.append(zona);

  const aviso = h('div', { class: `aviso aviso-${tipo}` }, mensaje);
  zona.append(aviso);
  setTimeout(() => {
    aviso.classList.add('saliendo');
    setTimeout(() => aviso.remove(), 300);
  }, ms);
}

// Traduce los errores de Firebase a un mensaje claro para la persona.
export function mensajeError(error, porDefecto = 'Algo salió mal. Inténtalo de nuevo.') {
  const codigo = (error && error.code) || '';
  const mapa = {
    'auth/invalid-credential': 'El correo o la contraseña no coinciden.',
    'auth/wrong-password': 'El correo o la contraseña no coinciden.',
    'auth/user-not-found': 'El correo o la contraseña no coinciden.',
    'auth/invalid-email': 'Revisa el correo: no parece válido.',
    'auth/email-already-in-use': 'Ese correo ya tiene una cuenta. Ingresa o recupera tu contraseña.',
    'auth/weak-password': 'La contraseña es muy débil. Usa al menos 8 caracteres con letras y números.',
    'auth/password-does-not-meet-requirements': 'La contraseña no cumple los requisitos de seguridad. Usa al menos 8 caracteres con letras y números.',
    'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos y vuelve a probar.',
    'auth/network-request-failed': 'No hay conexión. Revisa tu internet e inténtalo de nuevo.',
    'auth/user-disabled': 'Esta cuenta está deshabilitada. Escríbenos por Instagram para ayudarte.',
    'auth/operation-not-allowed': 'El registro con correo no está habilitado todavía.',
    'unavailable': 'No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.',
    'deadline-exceeded': 'La conexión tardó demasiado. Inténtalo de nuevo.',
    'resource-exhausted': 'Hay demasiadas solicitudes en este momento. Inténtalo en unos minutos.',
  };
  return mapa[codigo] || porDefecto;
}

/* ------------------------------------------------------------------ */
/* Varios                                                              */
/* ------------------------------------------------------------------ */
export async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    const area = h('textarea', { class: 'solo-lectores', readonly: true });
    area.value = texto;
    document.body.append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    return ok;
  }
}

// Diálogo de confirmación propio (devuelve true o false).
export function confirmar(mensaje, textoSi = 'Sí, continuar', textoNo = 'Cancelar') {
  return new Promise((resolver) => {
    const dlg = h('dialog', { class: 'dialogo dialogo-chico', 'aria-label': 'Confirmación' },
      h('p', { class: 'confirmar-texto', text: mensaje }),
      h('div', { class: 'fila-botones' },
        h('button', { type: 'button', class: 'btn btn-linea', value: 'no', onclick: () => dlg.close('no') }, textoNo),
        h('button', { type: 'button', class: 'btn btn-negro', value: 'si', onclick: () => dlg.close('si') }, textoSi)));
    dlg.addEventListener('close', () => {
      const si = dlg.returnValue === 'si';
      dlg.remove();
      resolver(si);
    });
    document.body.append(dlg);
    dlg.showModal();
  });
}

// Cierra un <dialog> al hacer clic en el fondo oscuro.
export function cerrarAlClicFuera(dlg) {
  dlg.addEventListener('click', (e) => {
    if (e.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    const dentro = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!dentro) dlg.close();
  });
}

// Deslizar con el dedo (o el mouse) hacia los lados.
export function alDeslizar(el, { izquierda, derecha }) {
  let x0 = null;
  let y0 = null;
  let anularClic = false;
  el.addEventListener('pointerdown', (e) => { x0 = e.clientX; y0 = e.clientY; anularClic = false; });
  el.addEventListener('pointerup', (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    anularClic = true;
    setTimeout(() => { anularClic = false; }, 350);
    if (dx < 0) izquierda(); else derecha();
  });
  el.addEventListener('pointercancel', () => { x0 = null; });
  // Arrastrar con el mouse termina en un clic: se cancela para no abrir el enlace.
  el.addEventListener('click', (e) => {
    if (!anularClic) return;
    anularClic = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);
}
