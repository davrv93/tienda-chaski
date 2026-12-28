// Tienda del comprador: catálogo, carrito, pedido y pago (Checkout v4 de Culqi o pasarela simulada).
import { el, api, soles, fechaHora, hora, nombreMedio, etiquetaEstado, avisar, abrirDialogo, confirmar, pintar, cargando, vacio, fallo } from './comun.js';

const $ = s => document.querySelector(s);
const leer = (almacen, llave, porDefecto) => {
  try { return JSON.parse(almacen.getItem(llave)) ?? porDefecto; } catch { return porDefecto; }
};

let config = null;
let productos = null;                                   // null mientras no cargan
let carrito = leer(localStorage, 'carrito', []);        // [{id, cantidad}]
let referencia = leer(sessionStorage, 'pedido', null);  // {id, clave} del pedido sin terminar
let pedido = null;                                      // pedido pendiente tal como lo ve el servidor
let pagando = false;
let textoPago = '';
let errorPago = '';
let dispositivo = '';
let reloj = null;

const guardarCarrito = () => localStorage.setItem('carrito', JSON.stringify(carrito));
const enCarrito = id => carrito.find(l => l.id === id);
const producto = id => (productos || []).find(p => p.id === id);
const unidades = () => carrito.reduce((t, l) => t + l.cantidad, 0);
const totalCarrito = () => carrito.reduce((t, l) => t + (producto(l.id)?.precio_centimos || 0) * l.cantidad, 0);
const bloqueado = () => referencia !== null; // con un pedido creado, el carrito ya no se edita

/* ---------- Catálogo ---------- */

async function cargarCatalogo() {
  const caja = $('#catalogo');
  if (productos === null) cargando(caja, 'Cargando productos…');
  try {
    productos = await api('/api/productos');
  } catch (x) {
    if (productos === null) fallo(caja, x.message, cargarCatalogo);
    else avisar(x.message, 'error');
    return;
  }
  ajustarCarrito();
  pintarTodo();
}

/** Si el stock cambió desde la última visita, el carrito se recorta y se avisa. */
function ajustarCarrito() {
  if (bloqueado()) return;
  let cambio = false;
  carrito = carrito.flatMap(l => {
    const p = producto(l.id);
    const cantidad = p ? Math.min(l.cantidad, p.stock, 99) : 0;
    if (cantidad !== l.cantidad) cambio = true;
    return cantidad > 0 ? [{ id: l.id, cantidad }] : [];
  });
  if (cambio) {
    guardarCarrito();
    avisar('Actualizamos tu carrito porque cambió el stock.');
  }
}

function pintarCatalogo() {
  if (productos === null) return;
  const caja = $('#catalogo');
  if (!productos.length) return vacio(caja, 'Todavía no hay productos a la venta. Agrégalos desde el panel.');
  const foco = document.activeElement?.dataset?.agregar;
  pintar(caja, el('ul', { class: 'catalogo' }, productos.map(p => {
    const enEl = enCarrito(p.id)?.cantidad || 0;
    const agotado = p.stock === 0;
    const tope = !agotado && enEl >= Math.min(p.stock, 99);
    const poco = !agotado && p.stock <= Math.max(p.stock_minimo, 5);
    const texto = agotado ? 'Agotado' : tope ? 'No hay más' : enEl ? `Agregar (llevas ${enEl})` : 'Agregar';
    return el('li', { class: 'producto' },
      el('div', { class: 'ficha', style: `--h:${(p.id * 67 + 190) % 360}`, 'aria-hidden': 'true' },
        el('b', {}, (p.sku.match(/[A-Za-zÑñ]+/)?.[0] || p.sku).slice(0, 3).toUpperCase()),
        el('span', {}, p.sku)),
      el('div', { class: 'detalle' },
        el('h3', {}, p.nombre),
        el('p', { class: 'descripcion' }, p.descripcion),
        agotado ? el('p', {}, etiquetaEstado('agotado', 'Agotado'))
          : poco ? el('p', {}, etiquetaEstado('bajo', p.stock === 1 ? 'Queda 1' : `Quedan ${p.stock}`)) : null,
        el('div', { class: 'compra' },
          el('span', { class: 'precio' }, soles(p.precio_centimos)),
          el('button', {
            type: 'button', class: 'boton chico' + (enEl ? ' secundario' : ''), 'data-agregar': p.id,
            'aria-label': `${texto}: ${p.nombre}`, disabled: agotado || tope || bloqueado(),
            onclick: () => cambiar(p.id, 1),
          }, texto))));
  })));
  if (foco) caja.querySelector(`[data-agregar="${foco}"]`)?.focus();
}

/* ---------- Carrito ---------- */

function cambiar(id, delta) {
  if (bloqueado()) return;
  const p = producto(id);
  const linea = enCarrito(id);
  const cantidad = (linea?.cantidad || 0) + delta;
  if (delta > 0 && (!p || cantidad > Math.min(p.stock, 99))) return;
  if (delta > 0 && !linea && carrito.length >= 20) return avisar('Un pedido admite hasta 20 productos distintos.', 'error');
  if (cantidad <= 0) carrito = carrito.filter(l => l.id !== id);
  else if (linea) linea.cantidad = cantidad;
  else carrito.push({ id, cantidad });
  errorPago = '';
  guardarCarrito();
  const foco = document.activeElement?.dataset?.paso;
  pintarTodo();
  if (foco) (document.querySelector(`[data-paso="${foco}"]:not(:disabled)`) || $('#carrito')).focus();
}

function lineaCarrito(nombre, unitario, cantidad, id) {
  const p = id === undefined ? null : producto(id);
  return el('li', { class: 'linea' },
    el('span', { class: 'nombre' }, nombre),
    el('span', { class: 'importe num' }, soles(unitario * cantidad)),
    id === undefined
      ? el('span', { class: 'chico suave num' }, `${cantidad} × ${soles(unitario)}`)
      : el('div', { class: 'cantidad' },
        el('button', { type: 'button', 'data-paso': `menos-${id}`, 'aria-label': `Quitar uno de ${nombre}`, onclick: () => cambiar(id, -1) }, '−'),
        el('output', { 'aria-label': `Cantidad de ${nombre}` }, String(cantidad)),
        el('button', { type: 'button', 'data-paso': `mas-${id}`, 'aria-label': `Agregar uno de ${nombre}`, disabled: cantidad >= Math.min(p.stock, 99), onclick: () => cambiar(id, 1) }, '+')),
    id === undefined ? null : el('span', { class: 'chico suave num', style: 'text-align:right;align-self:center' }, `${soles(unitario)} c/u`));
}

const totales = total => [
  el('p', { class: 'fila-total' }, el('span', {}, 'Total'), el('strong', {}, soles(total))),
];

function pintarCarrito() {
  const resumen = $('#resumen');
  const cierre = $('#cierre');
  const form = $('#comprador');
  clearInterval(reloj);
  $('#t-carrito').textContent = pedido ? `Pedido ${pedido.codigo}` : 'Tu carrito';

  if (bloqueado() && !pedido) {
    form.hidden = true;
    pintar(cierre);
    return fallo(resumen, errorPago || 'Recuperando tu pedido…', errorPago ? retomarPedido : null);
  }

  if (pedido) {
    form.hidden = true;
    pintar(resumen, el('ul', { class: 'lineas' }, pedido.items.map(i => lineaCarrito(i.nombre, i.precio_centimos, i.cantidad))), totales(pedido.total_centimos));
    const resta = el('span', { class: 'num' });
    const contar = () => {
      const s = Math.round((new Date(pedido.vence_en) - Date.now()) / 1000);
      resta.textContent = s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '0:00';
      if (s <= 0) { clearInterval(reloj); if (!pagando) retomarPedido(); }
    };
    pintar(cierre,
      el('p', { class: 'reserva' }, `Tu stock está reservado hasta las ${hora(pedido.vence_en)}. Quedan `, resta, ` para pagar. Pedido a nombre de ${pedido.cliente.nombre}.`),
      botonPagar(pedido.total_centimos),
      el('p', { style: 'text-align:center;margin-top:0.5rem' },
        el('button', { type: 'button', class: 'enlace', disabled: pagando, onclick: cancelarPedido }, 'Cancelar pedido')));
    contar();
    reloj = setInterval(contar, 1000);
    return;
  }

  if (!carrito.length) {
    form.hidden = true;
    pintar(resumen, el('p', { class: 'vacia' }, errorPago || 'Está vacío. Agrega un producto para empezar.'));
    return pintar(cierre);
  }
  if (productos === null) {
    form.hidden = true;
    pintar(cierre);
    return pintar(resumen, el('p', { class: 'vacia' }, 'Cargando tu carrito…'));
  }
  pintar(resumen,
    el('ul', { class: 'lineas' }, carrito.map(l => lineaCarrito(producto(l.id).nombre, producto(l.id).precio_centimos, l.cantidad, l.id))),
    el('p', { class: 'fila-total menor' }, el('span', {}, `Subtotal (${unidades()} ${unidades() === 1 ? 'unidad' : 'unidades'})`), el('span', { class: 'num' }, soles(totalCarrito()))),
    totales(totalCarrito()));
  form.hidden = false;
  pintar(cierre, botonPagar(totalCarrito()));
}

/** Sitio estático: el formulario es el de Culqi (llave pública de prueba) y el cargo lo aprueba la pasarela simulada. */
const conCulqiSimulado = () => Boolean(config?.culqi_publica) && config.pasarela === 'simulada';

function botonPagar(total) {
  return [
    el('p', { class: 'mensaje-error', role: 'alert', style: 'margin-top:0.75rem', hidden: !errorPago }, errorPago),
    el('button', { type: 'button', class: 'boton ancho', style: 'margin-top:0.9rem', disabled: pagando || !config, onclick: iniciarPago },
      pagando ? textoPago : `Pagar ${soles(total)}`),
    // Con el formulario de Culqi delante de la pasarela simulada, los casos que no
    // son «aprobado» se prueban aparte: una tarjeta de prueba siempre pasaría.
    conCulqiSimulado() && el('p', { style: 'margin-top:0.6rem; text-align:center' },
      el('button', { type: 'button', class: 'enlace', disabled: pagando, onclick: () => iniciarPago(true) }, 'Probar un rechazo o la verificación del banco')),
  ];
}

function pintarBarra() {
  const barra = $('#ir-carrito');
  const hayQueMostrar = !$('#vista-tienda').hidden && (bloqueado() || carrito.length > 0) && !carritoVisible;
  barra.hidden = !hayQueMostrar;
  if (!hayQueMostrar) return;
  pintar(barra,
    el('span', {}, pedido ? `Ver pedido ${pedido.codigo}` : `Ver carrito (${unidades()})`),
    el('span', { class: 'num' }, soles(pedido ? pedido.total_centimos : totalCarrito())));
}

let carritoVisible = false;
new IntersectionObserver(([e]) => { carritoVisible = e.isIntersecting; pintarBarra(); }, { rootMargin: '0px 0px -120px 0px' }).observe($('#carrito'));
$('#ir-carrito').addEventListener('click', () => { $('#carrito').scrollIntoView(); $('#carrito').focus({ preventScroll: true }); });

function pintarTodo() { pintarCatalogo(); pintarCarrito(); pintarBarra(); }

/* ---------- Datos del comprador ---------- */

const REGLAS = {
  // Igual que el servidor: dos palabras o más; la primera y la última con 2 letras o más.
  nombre: v => {
    const palabras = v.split(' ');
    const dosLetras = p => /\p{L}.*\p{L}/u.test(p);
    const bien = v.length >= 3 && v.length <= 80 && /^[\p{L}\p{M}'’. -]+$/u.test(v) && palabras.length >= 2
      && palabras.every(p => /\p{L}/u.test(p)) && dosLetras(palabras[0]) && dosLetras(palabras[palabras.length - 1]);
    return bien ? '' : 'Escribe tu nombre y apellido, solo letras.';
  },
  email: v => (v.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) ? '' : 'Escribe un correo como nombre@correo.pe.',
  telefono: v => /^9\d{8}$/.test(v) ? '' : 'El celular tiene 9 dígitos y empieza en 9.',
};
const valorDe = nombre => {
  const v = $('#' + nombre).value.trim();
  return nombre === 'telefono' ? v.replace(/\s/g, '') : v.replace(/\s+/g, ' ');
};
function revisar(nombre) {
  const mensaje = REGLAS[nombre](valorDe(nombre));
  const entrada = $('#' + nombre);
  const caja = $('#e-' + nombre);
  caja.textContent = mensaje;
  caja.hidden = !mensaje;
  entrada.setAttribute('aria-invalid', String(Boolean(mensaje)));
  if (mensaje) entrada.setAttribute('aria-describedby', 'e-' + nombre);
  else entrada.removeAttribute('aria-describedby');
  return !mensaje;
}
const datosGuardados = leer(sessionStorage, 'comprador', {});
for (const nombre of Object.keys(REGLAS)) {
  const entrada = $('#' + nombre);
  entrada.value = datosGuardados[nombre] || '';
  entrada.addEventListener('blur', () => { if (entrada.value) revisar(nombre); });
  entrada.addEventListener('input', () => {
    if (entrada.getAttribute('aria-invalid') === 'true') revisar(nombre);
    datosGuardados[nombre] = entrada.value;
    sessionStorage.setItem('comprador', JSON.stringify(datosGuardados));
  });
}
$('#comprador').addEventListener('submit', e => { e.preventDefault(); iniciarPago(); });
$('#comprador').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); iniciarPago(); } });

/* ---------- Pedido ---------- */

function soltarPedido(mensaje) {
  referencia = pedido = null;
  sessionStorage.removeItem('pedido');
  errorPago = '';
  clearInterval(reloj);
  if (mensaje) avisar(mensaje, 'error');
}

/** Consulta el pedido guardado y deja la pantalla como corresponde a su estado. */
async function retomarPedido() {
  if (!referencia) return;
  errorPago = '';
  try {
    const p = await api(`/api/pedidos/${referencia.id}?clave=${encodeURIComponent(referencia.clave)}`);
    if (p.estado === 'pendiente') {
      pedido = p;
    } else if (p.estado === 'anulado') {
      soltarPedido(`El pedido ${p.codigo} venció o fue anulado. Tu carrito sigue aquí para que lo intentes otra vez.`);
      return cargarCatalogo();
    } else {
      return mostrarComprobante(p);
    }
  } catch (x) {
    if (x.estado === 404) { soltarPedido('No encontramos tu pedido anterior.'); return cargarCatalogo(); }
    errorPago = x.message;
  }
  pintarTodo();
}

async function crearPedido() {
  const creado = await api('/api/pedidos', {
    metodo: 'POST',
    cuerpo: {
      cliente: { nombre: valorDe('nombre'), email: valorDe('email'), telefono: valorDe('telefono') },
      items: carrito.map(l => ({ producto_id: l.id, cantidad: l.cantidad })),
    },
  });
  referencia = { id: creado.id, clave: creado.clave };
  sessionStorage.setItem('pedido', JSON.stringify(referencia));
  delete creado.clave;
  pedido = creado;
}

async function cancelarPedido() {
  const si = await confirmar({
    titulo: 'Cancelar el pedido', texto: `Se libera el stock reservado del pedido ${pedido.codigo}. Tu carrito se conserva.`,
    aceptar: 'Cancelar pedido', cancelar: 'Seguir con el pedido', peligro: true,
  });
  if (!si || !referencia || pagando) return;
  ocupar('Cancelando…');
  try {
    await api(`/api/pedidos/${referencia.id}/anular`, { metodo: 'POST', cuerpo: { clave: referencia.clave } });
    soltarPedido();
    avisar('Pedido cancelado.');
    await cargarCatalogo();
  } catch (x) {
    avisar(x.message, 'error');
    await retomarPedido();
  } finally { liberar(); }
}

/* ---------- Pago ---------- */

function ocupar(texto) { pagando = true; textoPago = texto; pintarCarrito(); }
function liberar() { pagando = false; pintarTodo(); }

async function iniciarPago(sinFormulario) {
  if (pagando || !config) return;
  errorPago = '';
  if (!pedido) {
    if (!carrito.length) return;
    const malos = Object.keys(REGLAS).filter(n => !revisar(n));
    if (malos.length) return $('#' + malos[0]).focus();
    ocupar('Reservando tu pedido…');
    try {
      await crearPedido();
    } catch (x) {
      errorPago = x.message;
      liberar();
      if (x.estado === 409) await cargarCatalogo();
      return;
    }
    liberar();
    cargarCatalogo(); // el stock reservado ya no está disponible
  }
  // `sinFormulario` llega como `true` solo desde el enlace de casos de prueba (un clic normal trae el evento).
  if (config.culqi_publica && sinFormulario !== true) await abrirCulqi();
  else pagoSimulado();
}

/** Manda el token al servidor. Si el banco pide verificación, se corre el paso 3DS y se vuelve a mandar. */
async function enviarPago(token, auth3ds) {
  if (!referencia) return;
  errorPago = '';
  ocupar('Procesando tu pago…');
  try {
    const r = await api(`/api/pedidos/${referencia.id}/pagar`, {
      metodo: 'POST',
      cuerpo: { clave: referencia.clave, token, auth3ds, dispositivo: dispositivo || undefined },
    });
    if (r.necesita_3ds) {
      liberar();
      if (auth3ds) { errorPago = 'Tu banco no confirmó el pago. Intenta con otra tarjeta.'; return pintarCarrito(); }
      return config.pasarela === 'simulada' ? confirmarBancoSimulado(token) : await autenticar3DS(token);
    }
    mostrarComprobante(r.pedido);
    liberar();
  } catch (x) {
    liberar();
    if (x.estado === 409) {
      // Pedido vencido, anulado o ya cobrado: el estado real decide la pantalla.
      avisar(x.message, 'error');
      await retomarPedido();
      if (pedido) { errorPago = x.message; pintarCarrito(); }
      return;
    }
    errorPago = x.message;
    // Sin respuesta clara puede que el cobro sí haya entrado: se consulta antes de ofrecer pagar otra vez.
    if (x.estado === 0 || x.estado >= 500) await retomarPedido();
    if (referencia) { errorPago = x.message; pintarCarrito(); $('#carrito').focus(); }
  }
}

function pagoSimulado() {
  const opcion = (texto, token, clase) => el('button', {
    type: 'button', class: clase,
    onclick: ev => { if (ev.currentTarget.disabled) return; ev.currentTarget.disabled = true; dlg.close(); enviarPago(token); },
  }, texto);
  const dlg = abrirDialogo('Pago de prueba', [
    el('p', {}, `Vas a pagar ${soles(pedido.total_centimos)}. Esta pasarela es simulada: no se mueve dinero ni se piden datos de tarjeta. Elige qué quieres que pase.`),
    el('div', { class: 'opciones' },
      opcion('Aprobar', 'tkn_test_SIMULADA00000001', 'boton'),
      opcion('Aprobar como Yape', 'ype_test_SIMULADA00000001', 'boton secundario'),
      opcion('Rechazar', 'tkn_test_RECHAZO000000001', 'boton secundario'),
      opcion('Pedir verificación del banco', 'tkn_test_3DS0000000000001', 'boton secundario')),
    el('div', { class: 'dialogo-pie' }, el('button', { type: 'button', class: 'enlace', onclick: () => dlg.close() }, 'Cerrar sin pagar')),
  ]);
}

async function confirmarBancoSimulado(token) {
  const si = await confirmar({
    titulo: 'Confirmar con el banco',
    texto: 'Aquí tu banco te pediría un código para confirmar que eres tú. En esta prueba basta con confirmar.',
    aceptar: 'Confirmar pago', cancelar: 'No confirmar',
  });
  if (si) return enviarPago(token, { simulado: true });
  errorPago = 'No confirmaste el pago con tu banco. No se hizo ningún cobro.';
  pintarCarrito();
}

/* Culqi real: flujo tomado de una integración ya validada. Los scripts externos solo se cargan con llave pública. */
function cargarScript(src) {
  return new Promise((ok, mal) => {
    const previo = document.querySelector(`script[src="${src}"]`);
    if (previo?.dataset.listo) return ok();
    previo?.remove();
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => { s.dataset.listo = '1'; ok(); };
    s.onerror = () => { s.remove(); mal(new Error('No se pudo cargar ' + src)); };
    document.head.append(s);
  });
}

async function abrirCulqi() {
  ocupar('Abriendo el pago…');
  try { await cargarScript('https://checkout.culqi.com/js/v4'); }
  catch {
    errorPago = 'No se pudo abrir el pago en línea. Revisa tu conexión e intenta de nuevo.';
    return liberar();
  }
  liberar();
  if (!pedido) return;
  Culqi.publicKey = config.culqi_publica;
  Culqi.settings({ title: config.negocio, currency: 'PEN', amount: pedido.total_centimos });
  Culqi.options({
    lang: 'es', installments: false,
    paymentMethods: { tarjeta: true, yape: true, bancaMovil: false, agente: false, billetera: false, cuotealo: false },
  });
  window.culqi = () => {
    if (Culqi.token) { const t = Culqi.token.id; Culqi.close(); enviarPago(t); }
    else if (Culqi.error) { errorPago = Culqi.error.user_message || 'No se pudo procesar el pago.'; pintarCarrito(); }
  };
  Culqi.open();
}

async function autenticar3DS(token) {
  try { await cargarScript('https://3ds.culqi.com'); }
  catch {
    errorPago = 'No se pudo cargar la verificación de tu banco. No se hizo ningún cobro.';
    return pintarCarrito();
  }
  ocupar('Confirma el pago con tu banco…');
  Culqi3DS.publicKey = config.culqi_publica;
  Culqi3DS.settings = { charge: { totalAmount: pedido.total_centimos, returnUrl: location.href, currency: 'PEN' }, card: { email: pedido.cliente.email } };
  const respuesta = await new Promise(resolver => {
    let respondido = false;
    const terminar = valor => {
      if (respondido) return;
      respondido = true;
      window.removeEventListener('message', alRecibir);
      resolver(valor);
    };
    const alRecibir = ev => {
      if (ev.origin !== location.origin || !ev.data || typeof ev.data !== 'object') return;
      if (ev.data.parameters3DS) terminar({ parametros: ev.data.parameters3DS });
      else if (ev.data.error) terminar({ error: 'Tu banco no confirmó el pago: ' + ev.data.error });
    };
    window.addEventListener('message', alRecibir);
    Culqi3DS.options = {
      showModal: true, showLoading: true, showIcon: true,
      // Si cierran la ventana del banco sin responder, se libera el botón (con margen para un mensaje en camino).
      closeModalAction: () => setTimeout(() => terminar({ error: 'Cerraste la verificación de tu banco. No se hizo ningún cobro.' }), 4000),
      style: { btnColor: '#1f46b4', btnTextColor: '#ffffff' },
    };
    Culqi3DS.initAuthentication(token);
  });
  liberar();
  if (respuesta.parametros) return enviarPago(token, respuesta.parametros);
  errorPago = respuesta.error;
  pintarCarrito();
}

/* ---------- Comprobante ---------- */

function mostrarComprobante(p) {
  const v = p.venta;
  carrito = [];
  guardarCarrito();
  referencia = pedido = null;
  sessionStorage.removeItem('pedido');
  errorPago = '';
  clearInterval(reloj);

  const dato = (nombre, valor, clase) => valor ? [el('dt', {}, nombre), el('dd', { class: clase }, valor)] : null;
  const titulo = el('h1', { tabindex: '-1' }, 'Pago aprobado');
  const caja = $('#vista-comprobante');
  pintar(caja, el('div', { class: 'boleta comprobante' },
    el('p', { class: 'sello', 'aria-hidden': 'true' }, 'PAGADO'),
    titulo,
    el('p', { class: 'suave' }, `Gracias, ${p.cliente.nombre}. Guarda el código de tu pedido.`),
    el('dl', {},
      dato('Pedido', p.codigo, 'codigo'),
      dato('Fecha', fechaHora(v?.creado_en || p.creado_en)),
      dato('Medio de pago', v && nombreMedio(v.medio)),
      dato('Código de cargo', v?.cargo_id, 'codigo'),
      dato('Cargo', v?.pasarela === 'simulada' && v.medio !== 'simulado' && 'Simulado: no se movió dinero'),
      dato('Correo', p.cliente.email)),
    el('ul', { class: 'lineas' }, p.items.map(i => lineaCarrito(i.nombre, i.precio_centimos, i.cantidad))),
    totales(p.total_centimos),
    el('div', { class: 'dialogo-pie', style: 'margin-top:1.25rem' },
      el('button', { type: 'button', class: 'boton secundario', onclick: () => window.print() }, 'Imprimir'),
      el('button', { type: 'button', class: 'boton', onclick: seguirComprando }, 'Seguir comprando'))));
  $('#vista-tienda').hidden = true;
  caja.hidden = false;
  pintarBarra();
  window.scrollTo(0, 0);
  titulo.focus({ preventScroll: true });
}

function seguirComprando() {
  $('#vista-comprobante').hidden = true;
  $('#vista-tienda').hidden = false;
  pintarTodo();
  cargarCatalogo();
  window.scrollTo(0, 0);
}

/* ---------- Arranque ---------- */

async function cargarConfig() {
  try {
    config = await api('/api/config');
  } catch (x) {
    avisar(x.message, 'error');
    setTimeout(cargarConfig, 8000);
    return;
  }
  $('#negocio').textContent = config.negocio;
  document.title = config.negocio;
  const cinta = $('#cinta');
  cinta.textContent = config.pasarela === 'simulada'
    ? 'Modo de prueba con pagos simulados: no se cobra dinero real.'
    : 'Modo de prueba: no se cobra dinero real.';
  cinta.hidden = !config.modo_prueba;
  if (config.culqi_publica && config.pasarela !== 'simulada') {
    // Huella del dispositivo para el 3DS; si no carga, se cobra sin ella.
    cargarScript('https://3ds.culqi.com')
      .then(() => { Culqi3DS.publicKey = config.culqi_publica; return Culqi3DS.generateDevice(); })
      .then(d => { dispositivo = String(d || ''); })
      .catch(() => {});
  }
  pintarCarrito();
}

pintarTodo();
cargarConfig();
cargarCatalogo().then(retomarPedido);
