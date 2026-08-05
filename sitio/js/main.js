/* ==========================================================================
   synkraos.es
   Nada de esto es imprescindible: si este archivo no cargara, la página se
   sigue leyendo entera, el menú del móvil es el único que dejaría de abrirse
   y el formulario seguiría teniendo el correo escrito debajo.
   ========================================================================== */

const EMAIL = 'rodrigorodrigoalvaro723@gmail.com';

/*
   A dónde se manda el formulario.

   Hasta ahora esto abría el programa de correo del visitante y ahí se acababa
   nuestro control. En el móvil —que es desde donde se mira una web así— mucha
   gente no tiene configurado el correo nativo: usa Gmail en el navegador. Para
   toda esa gente el botón no hacía nada visible. Y aun cuando se abría, no
   había forma de saber si llegó a darle a enviar.

   Es la única vía de entrada de clientes que tiene la empresa, así que ahora
   se manda de verdad a un servicio de formularios. El correo se queda como
   respaldo para dos casos: que no haya dirección configurada todavía, y que el
   envío falle (sin línea, servicio caído). Antes de perder un cliente, se abre
   el correo.

   Para activarlo: crear un formulario en formspree.io (el plan gratuito llega
   para el volumen de ahora) y pegar aquí su dirección. Mientras esté vacío, la
   página funciona igual que antes, avisando de lo que va a pasar.
*/
const ENVIO = '';

/* ------------------------------------------------------------------ NAV -- */

function initNav() {
  const nav = document.getElementById('nav');
  const boton = document.getElementById('menu-btn');
  const menu = document.getElementById('mobile-menu');
  if (!nav || !boton || !menu) return;

  window.addEventListener('scroll', () => {
    nav.classList.toggle('scrolled', window.scrollY > 40);
  }, { passive: true });

  const abrir = (si) => {
    menu.hidden = !si;
    boton.setAttribute('aria-expanded', String(si));
    boton.setAttribute('aria-label', si ? 'Cerrar menú' : 'Abrir menú');
    boton.textContent = si ? '✕' : '☰';
    // Con el menú abierto, la página de detrás no debe moverse.
    document.body.style.overflow = si ? 'hidden' : '';
  };

  boton.addEventListener('click', () => abrir(menu.hidden));

  // Al elegir una sección el menú se cierra solo; si no, tapa lo que acabas
  // de pedir ver.
  menu.addEventListener('click', (e) => {
    if (e.target.closest('a')) abrir(false);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      abrir(false);
      boton.focus();
    }
  });

  // Si se ensancha la pantalla con el menú abierto, se queda un panel negro
  // colgado encima de la web.
  window.addEventListener('resize', () => {
    if (window.innerWidth > 768 && !menu.hidden) abrir(false);
  });
}

/* -------------------------------------------------------------- ENTRADAS -- */

function initReveal() {
  const bloques = document.querySelectorAll('.reveal');
  if (!bloques.length) return;

  // Sin soporte para IntersectionObserver, se enseña todo y ya está.
  if (!('IntersectionObserver' in window)) {
    bloques.forEach((el) => el.classList.add('visible'));
    return;
  }

  const observador = new IntersectionObserver((entradas) => {
    entradas.forEach((entrada) => {
      if (!entrada.isIntersecting) return;
      entrada.target.classList.add('visible');
      observador.unobserve(entrada.target); // una vez visto, no hace falta seguir mirándolo
    });
  }, { threshold: 0.12 });

  bloques.forEach((el) => observador.observe(el));
}

/* ----------------------------------------------------------- FORMULARIO -- */

function datosDelFormulario() {
  const valor = (id) => (document.getElementById(id)?.value || '').trim();
  return {
    nombre: valor('c-name'),
    email: valor('c-email'),
    telefono: valor('c-phone'),
    tipo: valor('c-type'),
    mensaje: valor('c-msg'),
    consiento: Boolean(document.getElementById('c-consent')?.checked),
  };
}

function textoDelMensaje(d) {
  return [
    `Nombre: ${d.nombre}`,
    `Email: ${d.email}`,
    d.telefono ? `Teléfono: ${d.telefono}` : null,
    d.tipo ? `Tipo de negocio: ${d.tipo}` : null,
    '',
    'Qué necesita gestionar:',
    d.mensaje,
  ].filter(Boolean).join('\n');
}

function faltaAlgo(d) {
  if (!d.nombre) return 'Falta tu nombre.';
  if (!d.email) return 'Falta tu email.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return 'Ese email no parece correcto. Revísalo.';
  if (!d.mensaje) return 'Cuéntanos qué necesitas gestionar.';
  if (!d.consiento) return 'Marca la casilla para que podamos responderte.';
  return null;
}

/** Abre el correo del visitante con el mensaje escrito. Último recurso. */
function abrirCorreo(datos) {
  const asunto = encodeURIComponent(`Presupuesto Synkra — ${datos.nombre}`);
  const cuerpo = encodeURIComponent(textoDelMensaje(datos));
  window.location.href = `mailto:${EMAIL}?subject=${asunto}&body=${cuerpo}`;
}

function initForm() {
  const form = document.getElementById('contact-form');
  if (!form) return;

  const ok = document.getElementById('c-msg-ok');
  const err = document.getElementById('c-msg-err');
  const boton = form.querySelector('button[type="submit"]');
  const etiquetaBoton = boton ? boton.textContent : '';

  const avisar = (elemento, texto) => {
    ok.classList.remove('show');
    err.classList.remove('show');
    elemento.textContent = texto;
    elemento.classList.add('show');
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const datos = datosDelFormulario();
    const problema = faltaAlgo(datos);
    if (problema) return avisar(err, problema);

    // Sin dirección de envío configurada todavía, se hace lo de antes, pero
    // diciendo la verdad sobre lo que va a pasar.
    if (!ENVIO) {
      abrirCorreo(datos);
      return avisar(ok, `Se abrirá tu programa de correo con el mensaje escrito. Si no se abre, escríbenos a ${EMAIL}.`);
    }

    if (boton) {
      boton.disabled = true;
      boton.textContent = 'Enviando…';
    }

    try {
      const respuesta = await fetch(ENVIO, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: datos.nombre,
          email: datos.email,
          telefono: datos.telefono,
          tipo: datos.tipo,
          mensaje: datos.mensaje,
          _subject: `Presupuesto Synkra — ${datos.nombre}`,
        }),
      });
      if (!respuesta.ok) throw new Error(String(respuesta.status));

      form.reset();
      avisar(ok, '¡Recibido! Te respondemos en menos de 24 horas.');
    } catch (_) {
      // Un fallo de red no puede acabar en un cliente perdido: se le ofrece el
      // correo con el mensaje ya escrito, que es lo que había antes.
      abrirCorreo(datos);
      avisar(err, `No hemos podido enviarlo. Se abrirá tu correo con el mensaje escrito; si no, escríbenos a ${EMAIL}.`);
    } finally {
      if (boton) {
        boton.disabled = false;
        boton.textContent = etiquetaBoton;
      }
    }
  });
}

/* --------------------------------------------------------------- RELOJ --- */

function initReloj() {
  const el = document.getElementById('mock-time');
  if (!el) return;
  const poner = () => {
    el.textContent = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  };
  poner();
  setInterval(poner, 30000);
}

/* ---------------------------------------------------------------- INIT --- */

initNav();
initReveal();
initForm();
initReloj();
