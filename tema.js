// Kicks al Toque — modo claro / nocturno.
// Se carga en el <head> (sin "defer") para aplicar el modo antes de pintar
// la página y evitar el parpadeo. Si la persona no eligió nada, se sigue el
// modo del sistema (y cambia solo si el sistema cambia).
(function () {
  var CLAVE = 'kat-tema';
  var raiz = document.documentElement;
  var sistema = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var eleccion = null;
  try {
    var v = localStorage.getItem(CLAVE);
    if (v === 'claro' || v === 'oscuro') eleccion = v;
  } catch (e) { /* sin almacenamiento: se sigue al sistema */ }

  function delSistema() { return sistema && sistema.matches ? 'oscuro' : 'claro'; }
  function actual() { return eleccion || delSistema(); }

  function aplicar() {
    if (eleccion) raiz.setAttribute('data-tema', eleccion); else raiz.removeAttribute('data-tema');
    var a = actual();
    raiz.setAttribute('data-tema-actual', a);
    var btn = document.getElementById('btn-tema');
    if (btn) {
      btn.setAttribute('aria-pressed', a === 'oscuro' ? 'true' : 'false');
      btn.setAttribute('aria-label', a === 'oscuro' ? 'Modo nocturno activado. Cambiar a modo claro' : 'Modo claro activado. Cambiar a modo nocturno');
      var t = btn.querySelector('.tema-texto');
      if (t) t.textContent = a === 'oscuro' ? 'Nocturno' : 'Claro';
    }
  }

  aplicar();
  if (sistema && sistema.addEventListener) sistema.addEventListener('change', aplicar);

  document.addEventListener('DOMContentLoaded', function () {
    aplicar();
    var btn = document.getElementById('btn-tema');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var nuevo = actual() === 'oscuro' ? 'claro' : 'oscuro';
      // Si coincide con el sistema se olvida la elección y se vuelve a seguirlo.
      eleccion = nuevo === delSistema() ? null : nuevo;
      try {
        if (eleccion) localStorage.setItem(CLAVE, eleccion); else localStorage.removeItem(CLAVE);
      } catch (e) { /* se aplica solo en esta visita */ }
      raiz.classList.add('cambiando-tema');
      aplicar();
      setTimeout(function () { raiz.classList.remove('cambiando-tema'); }, 520);
    });
  });
})();
