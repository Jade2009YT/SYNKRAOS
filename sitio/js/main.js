/* ==========================================================================
   synkraos.es
   Nada de esto es imprescindible: si este archivo no cargara, la página se
   sigue leyendo entera, el menú del móvil es el único que dejaría de abrirse
   y el formulario seguiría teniendo el correo escrito debajo.
   ========================================================================== */

/* ⚠️ CAMBIA ESTE NÚMERO por el tuyo, con prefijo y sin espacios ni signos.
   España: 34 + los nueve dígitos. Mientras esté así, el botón de WhatsApp
   no aparece: prefiero que no salga a que salga y no escriba a nadie. */
const WHATSAPP = '';

const EMAIL = 'synkraos@gmail.com';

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
  return null;
}

function initForm() {
  const form = document.getElementById('contact-form');
  if (!form) return;

  const ok = document.getElementById('c-msg-ok');
  const err = document.getElementById('c-msg-err');
  const botonWa = document.getElementById('c-wa');

  const avisar = (elemento, texto) => {
    ok.classList.remove('show');
    err.classList.remove('show');
    elemento.textContent = texto;
    elemento.classList.add('show');
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const datos = datosDelFormulario();
    const problema = faltaAlgo(datos);
    if (problema) return avisar(err, problema);

    const asunto = encodeURIComponent(`Presupuesto Synkra — ${datos.nombre}`);
    const cuerpo = encodeURIComponent(textoDelMensaje(datos));
    window.location.href = `mailto:${EMAIL}?subject=${asunto}&body=${cuerpo}`;

    // Ojo con lo que se promete aquí: mailto abre el programa de correo del
    // visitante, y no hay forma de saber si llegó a enviarlo. Antes ponía
    // «enviado», que era mentira la mitad de las veces.
    avisar(ok, `Se abrirá tu programa de correo con el mensaje escrito. Si no se abre, escríbenos a ${EMAIL}.`);
  });

  if (botonWa) {
    if (!WHATSAPP) {
      botonWa.remove();
      return;
    }
    botonWa.addEventListener('click', () => {
      const datos = datosDelFormulario();
      const problema = faltaAlgo(datos);
      if (problema) return avisar(err, problema);

      const texto = encodeURIComponent(`Hola, quiero un presupuesto para Synkra.\n\n${textoDelMensaje(datos)}`);
      window.open(`https://wa.me/${WHATSAPP}?text=${texto}`, '_blank', 'noopener');
      avisar(ok, 'Se abre WhatsApp con el mensaje preparado. Solo tienes que darle a enviar.');
    });
  }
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
