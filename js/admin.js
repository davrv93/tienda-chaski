// Panel: stock, pedidos, ventas, reportes y sistema. La clave viaja en X-Admin-Clave.
import { el, api, soles, fechaHora, diaLima, nombreMedio, mayuscula, etiquetaEstado, avisar, abrirDialogo, confirmar, formulario, campo, pintar, cargando, vacio, fallo, ocupado, duracion, oyentesSistema, ultimoSistema, enNavegador } from './comun.js';

const $ = s => document.querySelector(s);
let clave = sessionStorage.getItem('claveAdmin') || '';
let turno = 0; // descarta respuestas de una pestaña que ya no está a la vista

const rangoVentas = { desde: diaLima(29), hasta: diaLima() };
const rangoReportes = { desde: diaLima(13), hasta: diaLima() };
let estadoPedidos = '';

/* ---------- Sesión ---------- */

function mostrarEntrada(mensaje) {
  clave = '';
  sessionStorage.removeItem('claveAdmin');
  turno++;
  document.querySelectorAll('dialog').forEach(d => d.close());
  $('#panel').hidden = $('#pestanas').hidden = $('#salir').hidden = true;
  $('#panel').replaceChildren();
  $('#entrada').hidden = false;
  const error = $('#error-entrada');
  error.textContent = mensaje || '';
  error.hidden = !mensaje;
  $('#clave').value = '';
  $('#clave').focus();
}

// En el sitio estático la clave es fija y se muestra: los datos son de quien abre la página.
if (enNavegador) $('#entrada p').textContent = 'En esta demostración la clave es: demo';

/** Llamada con clave. Un 401 devuelve al formulario de entrada. */
async function admin(ruta, opciones = {}) {
  try {
    return await api(ruta, { ...opciones, clave });
  } catch (x) {
    if (x.estado === 401) mostrarEntrada(x.message);
    throw x;
  }
}

$('#entrada').addEventListener('submit', async ev => {
  ev.preventDefault();
  const boton = $('#entrar');
  if (boton.disabled) return;
  const escrita = $('#clave').value;
  if (!escrita) return $('#clave').focus();
  boton.disabled = true;
  $('#error-entrada').hidden = true;
  try {
    await api('/api/admin/entrar', { metodo: 'POST', cuerpo: { clave: escrita } });
    // Las cabeceras HTTP solo admiten caracteres Latin-1.
    if (/[^\u0000-\u00ff]/.test(escrita)) throw new Error('La clave tiene caracteres que no se pueden enviar. Usa letras, números y signos comunes.');
    clave = escrita;
    sessionStorage.setItem('claveAdmin', clave);
    abrirPanel();
  } catch (x) {
    $('#error-entrada').textContent = x.message;
    $('#error-entrada').hidden = false;
    $('#clave').select();
  } finally { boton.disabled = false; }
});
$('#salir').addEventListener('click', () => mostrarEntrada());

function abrirPanel() {
  $('#entrada').hidden = true;
  $('#panel').hidden = $('#pestanas').hidden = $('#salir').hidden = false;
  navegar();
}

/* ---------- Pestañas ---------- */

const PESTANAS = { stock: vistaStock, pedidos: vistaPedidos, ventas: vistaVentas, reportes: vistaReportes, sistema: vistaSistema };
const pestanaActual = () => (PESTANAS[location.hash.slice(1)] ? location.hash.slice(1) : 'stock');

function navegar() {
  if (!clave) return;
  const actual = pestanaActual();
  document.querySelectorAll('#pestanas a').forEach(a => {
    if (a.hash === '#' + actual) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  turno++;
  observador.disconnect();
  PESTANAS[actual]();
}
window.addEventListener('hashchange', navegar);

function armazon(titulo, ...controles) {
  const cuerpo = el('div', {});
  pintar($('#panel'), el('div', { class: 'barra' }, el('h1', {}, titulo), ...controles.filter(Boolean)), cuerpo);
  return cuerpo;
}

/** Carga datos en una caja con sus estados de carga y error. */
async function cargar(caja, pedir, dibujar) {
  const mio = turno;
  const marca = (caja.marca = (caja.marca || 0) + 1);
  cargando(caja);
  try {
    const datos = await pedir();
    if (mio === turno && marca === caja.marca) dibujar(datos);
  } catch (x) {
    if (mio === turno && marca === caja.marca && x.estado !== 401) fallo(caja, x.message, () => cargar(caja, pedir, dibujar));
  }
}

/** Tabla densa; en celular cada fila se apila usando el título de la columna. */
function tabla(columnas, filas, claseFila, etiqueta) {
  return el('div', { class: 'marco-tabla' },
    el('table', { class: 'apilable', 'aria-label': etiqueta },
      el('thead', {}, el('tr', {}, columnas.map(c => el('th', { scope: 'col', class: c.der ? 'der' : null }, c.t || el('span', { class: 'solo-lector' }, 'Acciones'))))),
      el('tbody', {}, filas.map(f => el('tr', { class: claseFila?.(f) || null },
        columnas.map(c => el('td', { class: [c.der && 'der', !c.t && 'acciones-celda'].filter(Boolean).join(' ') || null, 'data-etiqueta': c.t }, el('span', {}, c.v(f)))))))));
}
const botonFila = (texto, accion, clase = 'secundario', descripcion) =>
  el('button', { type: 'button', class: `boton chico ${clase}`, 'aria-label': descripcion, onclick: ev => accion(ev.currentTarget) }, texto);

function filtroFechas(rango, alFiltrar) {
  const desde = el('input', { type: 'date', value: rango.desde, max: diaLima(), required: true });
  const hasta = el('input', { type: 'date', value: rango.hasta, max: diaLima(), required: true });
  return el('form', { class: 'filtros', novalidate: true, onsubmit: ev => {
    ev.preventDefault();
    if (!desde.value || !hasta.value) return avisar('Completa las dos fechas.', 'error');
    if (desde.value > hasta.value) return avisar('La fecha «Desde» no puede ser posterior a «Hasta».', 'error');
    rango.desde = desde.value;
    rango.hasta = hasta.value;
    alFiltrar();
  } }, campo('Desde', desde), campo('Hasta', hasta), el('button', { type: 'submit', class: 'boton secundario' }, 'Ver'));
}
const consulta = rango => `desde=${rango.desde}&hasta=${rango.hasta}`;

/* ---------- Stock ---------- */

function vistaStock() {
  const cuerpo = armazon('Stock', el('button', { type: 'button', class: 'boton', onclick: () => editarProducto(null, recargar) }, 'Nuevo producto'));
  const recargar = () => cargar(cuerpo, () => admin('/api/productos?todos=1'), lista => {
    if (!lista.length) return vacio(cuerpo, 'No hay productos. Crea el primero con «Nuevo producto».');
    const bajos = lista.filter(p => p.activo && p.stock <= p.stock_minimo).length;
    pintar(cuerpo,
      el('p', { class: 'suave chico', style: 'margin-bottom:0.6rem' },
        `${lista.length} productos. ${bajos ? `${bajos} en el mínimo o por debajo (filas marcadas).` : 'Ninguno está en el mínimo.'}`),
      tabla([
        { t: 'SKU', v: p => el('span', { class: 'codigo' }, p.sku) },
        { t: 'Nombre', v: p => el('strong', {}, p.nombre) },
        { t: 'Precio', der: true, v: p => soles(p.precio_centimos) },
        { t: 'Stock', der: true, v: p => String(p.stock) },
        { t: 'Mínimo', der: true, v: p => String(p.stock_minimo) },
        { t: 'Estado', v: p => !p.activo ? etiquetaEstado('inactivo', 'Inactivo') : p.stock === 0 ? etiquetaEstado('agotado', 'Agotado') : p.stock <= p.stock_minimo ? etiquetaEstado('bajo', 'Stock bajo') : etiquetaEstado('', 'Activo') },
        { t: '', v: p => el('div', { class: 'acciones' },
          botonFila('Movimiento', () => moverStock(p, recargar), 'secundario', `Registrar movimiento de ${p.nombre}`),
          botonFila('Kárdex', () => verKardex(p), 'secundario', `Ver kárdex de ${p.nombre}`),
          botonFila('Editar', () => editarProducto(p, recargar), 'secundario', `Editar ${p.nombre}`),
          botonFila(p.activo ? 'Desactivar' : 'Activar', b => activar(p, b, recargar), p.activo ? 'peligro' : 'secundario', `${p.activo ? 'Desactivar' : 'Activar'} ${p.nombre}`)) },
      ], lista, p => !p.activo ? 'apagado' : p.stock <= p.stock_minimo ? 'alerta' : '', 'Productos'));
  });
  recargar();
}

async function activar(p, boton, recargar) {
  if (p.activo && !await confirmar({ titulo: 'Desactivar producto', texto: `«${p.nombre}» dejará de verse en la tienda. Puedes activarlo cuando quieras.`, aceptar: 'Desactivar', peligro: true })) return;
  await ocupado(boton, async () => {
    await admin(`/api/productos/${p.id}`, { metodo: 'PUT', cuerpo: { activo: !p.activo } });
    avisar(p.activo ? 'Producto desactivado.' : 'Producto activado.');
    recargar();
  });
}

/** «189», «189.5» o «189,50» a céntimos, sin pasar por decimales binarios. */
function aCentimos(texto) {
  const m = texto.trim().replace(',', '.').match(/^(\d{1,7})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
}
function entero(texto, etiqueta, minimo = 0) {
  if (!/^\d{1,7}$/.test(texto.trim()) || Number(texto) < minimo) throw new Error(`${etiqueta}: escribe un número entero desde ${minimo}.`);
  return Number(texto);
}

async function editarProducto(p, recargar) {
  const entrada = atributos => el('input', atributos);
  const sku = entrada({ value: p?.sku || '', disabled: Boolean(p), maxlength: 30, autocomplete: 'off' });
  const nombre = entrada({ value: p?.nombre || '', maxlength: 120, autocomplete: 'off' });
  const descripcion = el('textarea', { maxlength: 500 }, p?.descripcion || '');
  const precio = entrada({ value: p ? (p.precio_centimos / 100).toFixed(2) : '', inputmode: 'decimal', autocomplete: 'off' });
  const minimo = entrada({ value: p ? p.stock_minimo : 3, inputmode: 'numeric' });
  const inicial = p ? null : entrada({ value: 0, inputmode: 'numeric' });
  const listo = await formulario({
    titulo: p ? `Editar ${p.nombre}` : 'Nuevo producto',
    aceptar: p ? 'Guardar cambios' : 'Crear producto',
    campos: [
      el('div', { class: 'rejilla' }, campo('SKU', sku, p ? 'El SKU no se cambia.' : 'Por ejemplo, TEC-002.'), campo('Precio en soles', precio)),
      campo('Nombre', nombre),
      campo('Descripción', descripcion),
      el('div', { class: 'rejilla' }, campo('Stock mínimo', minimo, 'Desde aquí se marca como bajo.'), inicial && campo('Stock inicial', inicial)),
    ],
    enviar: async () => {
      if (!sku.value.trim()) throw new Error('Escribe el SKU.');
      if (!nombre.value.trim()) throw new Error('Escribe el nombre.');
      const centimos = aCentimos(precio.value);
      if (!centimos) throw new Error('Precio: escribe un monto mayor que cero, por ejemplo 189.90.');
      const cuerpo = { nombre: nombre.value.trim(), descripcion: descripcion.value.trim(), precio_centimos: centimos, stock_minimo: entero(minimo.value, 'Stock mínimo') };
      if (p) return admin(`/api/productos/${p.id}`, { metodo: 'PUT', cuerpo });
      return admin('/api/productos', { metodo: 'POST', cuerpo: { sku: sku.value.trim(), ...cuerpo, stock_inicial: entero(inicial.value, 'Stock inicial') } });
    },
  });
  if (listo) { avisar(p ? 'Cambios guardados.' : 'Producto creado.'); recargar(); }
}

async function moverStock(p, recargar) {
  const tipo = el('select', {},
    el('option', { value: 'entrada' }, 'Entrada (compra)'),
    el('option', { value: 'salida' }, 'Salida (merma)'),
    el('option', { value: 'ajuste' }, 'Ajuste (conteo físico)'));
  const cantidad = el('input', { inputmode: 'numeric', autocomplete: 'off' });
  const nota = el('input', { maxlength: 200, autocomplete: 'off' });
  const cajaCantidad = campo('Unidades que entran', cantidad, 'Se suman al stock.');
  tipo.addEventListener('change', () => {
    const [etiqueta, ayuda] = {
      entrada: ['Unidades que entran', 'Se suman al stock.'],
      salida: ['Unidades que salen', 'Se restan del stock.'],
      ajuste: ['Stock final contado', 'Es el total que queda, no la diferencia.'],
    }[tipo.value];
    cajaCantidad.querySelector('label').textContent = etiqueta;
    cajaCantidad.querySelector('.ayuda').textContent = ayuda;
  });
  const listo = await formulario({
    titulo: `Movimiento de ${p.nombre}`,
    aceptar: 'Registrar movimiento',
    campos: [el('p', {}, `Stock actual: ${p.stock}.`),
      el('p', { class: 'suave chico' }, 'Las unidades de pedidos pendientes ya están descontadas de esta cifra.'), campo('Tipo', tipo), cajaCantidad, campo('Nota (opcional)', nota)],
    enviar: () => admin(`/api/productos/${p.id}/movimientos`, {
      metodo: 'POST',
      cuerpo: { tipo: tipo.value, cantidad: entero(cantidad.value, 'Cantidad', tipo.value === 'ajuste' ? 0 : 1), nota: nota.value.trim() },
    }),
  });
  if (listo) { avisar(`Movimiento registrado. Quedan ${listo.stock_resultante}.`); recargar(); }
}

const MOTIVOS = { inicial: 'Inicial', compra: 'Compra', merma: 'Merma', ajuste: 'Ajuste', pedido: 'Pedido', anulacion: 'Anulación', reembolso: 'Reembolso' };

function verKardex(p) {
  const caja = el('div', {});
  const dlg = abrirDialogo(`Kárdex de ${p.nombre}`, [caja,
    el('div', { class: 'dialogo-pie' }, el('button', { type: 'button', class: 'boton secundario', onclick: () => dlg.close() }, 'Cerrar'))], { amplio: true });
  cargar(caja, () => admin(`/api/movimientos?producto_id=${p.id}&limite=100`), lista => {
    if (!lista.length) return vacio(caja, 'Este producto todavía no tiene movimientos.');
    pintar(caja, tabla([
      { t: 'Fecha', v: m => fechaHora(m.creado_en) },
      { t: 'Motivo', v: m => MOTIVOS[m.motivo] || m.motivo },
      { t: 'Cantidad', der: true, v: m => el('strong', {}, (m.cantidad > 0 ? '+' : '') + m.cantidad) },
      { t: 'Queda', der: true, v: m => String(m.stock_resultante) },
      { t: 'Referencia o nota', v: m => [m.referencia, m.nota].filter(Boolean).join(', ') || '—' },
    ], lista, null, 'Movimientos'));
  });
}

/* ---------- Pedidos ---------- */

function vistaPedidos() {
  const filtro = el('select', {},
    [['', 'Todos'], ['pendiente', 'Pendientes'], ['pagado', 'Pagados'], ['entregado', 'Entregados'], ['anulado', 'Anulados']]
      .map(([v, t]) => el('option', { value: v }, t)));
  filtro.value = estadoPedidos;
  const cuerpo = armazon('Pedidos', el('div', { class: 'filtros' }, campo('Estado', filtro),
    el('button', { type: 'button', class: 'boton secundario', onclick: () => recargar() }, 'Actualizar')));
  const recargar = () => cargar(cuerpo, () => admin(`/api/pedidos?limite=100${estadoPedidos ? '&estado=' + estadoPedidos : ''}`), lista => {
    if (!lista.length) return vacio(cuerpo, estadoPedidos ? 'No hay pedidos con ese estado.' : 'Todavía no hay pedidos. Haz uno desde la tienda.');
    pintar(cuerpo, tabla([
      { t: 'Pedido', v: p => el('span', { class: 'codigo' }, p.codigo) },
      { t: 'Fecha', v: p => fechaHora(p.creado_en) },
      { t: 'Cliente', v: p => p.cliente.nombre },
      { t: 'Total', der: true, v: p => soles(p.total_centimos) },
      { t: 'Estado', v: p => etiquetaEstado(p.estado) },
      { t: '', v: p => el('div', { class: 'acciones' }, botonFila('Ver detalle', () => verPedido(p, recargar), 'secundario', `Ver detalle del pedido ${p.codigo}`)) },
    ], lista, null, 'Pedidos'));
  });
  filtro.addEventListener('change', () => { estadoPedidos = filtro.value; recargar(); });
  recargar();
}

function verPedido(p, recargar) {
  const hacer = (ruta, pregunta, hecho) => async boton => {
    if (!await confirmar(pregunta)) return;
    await ocupado(boton, async () => {
      try {
        await admin(`/api/pedidos/${p.id}/${ruta}`, { metodo: 'POST' });
        avisar(hecho);
      } finally {
        dlg.close();
        if (clave) recargar();
      }
    });
  };
  const acciones = [];
  if (p.estado === 'pendiente') {
    acciones.push(
      botonFila('Anular pedido', hacer('anular', { titulo: 'Anular pedido', texto: `Se anula ${p.codigo} y el stock vuelve al almacén.`, aceptar: 'Anular pedido', peligro: true }, 'Pedido anulado.'), 'peligro'),
      botonFila('Cobrar en efectivo', hacer('pagar-efectivo', { titulo: 'Cobrar en efectivo', texto: `Confirma que recibiste ${soles(p.total_centimos)} de ${p.cliente.nombre}.`, aceptar: 'Registrar cobro' }, 'Cobro registrado.'), ''));
  }
  if (p.estado === 'pagado') {
    acciones.push(botonFila('Marcar como entregado', hacer('entregar', { titulo: 'Entregar pedido', texto: `Confirma que ${p.cliente.nombre} recibió el pedido ${p.codigo}.`, aceptar: 'Marcar entregado' }, 'Pedido entregado.'), ''));
  }
  const nota = p.estado === 'pagado' || p.estado === 'entregado' ? 'Para anular un pedido cobrado, reembolsa su venta en la pestaña Ventas.'
    : p.estado === 'pendiente' ? `Stock reservado hasta ${fechaHora(p.vence_en)}.` : '';
  const dlg = abrirDialogo(`Pedido ${p.codigo}`, [
    el('p', {}, etiquetaEstado(p.estado), ' ', el('span', { class: 'suave chico' }, fechaHora(p.creado_en))),
    el('p', {}, el('strong', {}, p.cliente.nombre), el('br'), `${p.cliente.email}, celular ${p.cliente.telefono}`),
    tabla([
      { t: 'Producto', v: i => i.nombre },
      { t: 'Cantidad', der: true, v: i => String(i.cantidad) },
      { t: 'Precio', der: true, v: i => soles(i.precio_centimos) },
      { t: 'Subtotal', der: true, v: i => soles(i.subtotal_centimos) },
    ], p.items, null, 'Productos del pedido'),
    el('p', { style: 'text-align:right' }, 'Total ', el('strong', { class: 'num' }, soles(p.total_centimos))),
    p.venta && el('p', { class: 'chico' }, `Venta ${p.venta.estado} con ${nombreMedio(p.venta.medio).toLowerCase()}. `,
      p.venta.cargo_id && el('span', { class: 'codigo' }, p.venta.cargo_id)),
    nota && el('p', { class: 'suave chico' }, nota),
    el('div', { class: 'dialogo-pie' }, el('button', { type: 'button', class: 'boton secundario', onclick: () => dlg.close() }, 'Cerrar'), acciones),
  ], { amplio: true });
}

/* ---------- Ventas ---------- */

function vistaVentas() {
  const cuerpo = armazon('Ventas', filtroFechas(rangoVentas, () => recargar()));
  const recargar = () => cargar(cuerpo, () => admin(`/api/ventas?${consulta(rangoVentas)}&limite=200`), lista => {
    if (!lista.length) return vacio(cuerpo, 'No hay ventas en esas fechas.');
    const pagadas = lista.filter(v => v.estado === 'pagada');
    pintar(cuerpo,
      el('p', { class: 'suave chico', style: 'margin-bottom:0.6rem' },
        `${pagadas.length} ${pagadas.length === 1 ? 'venta pagada' : 'ventas pagadas'} por ${soles(pagadas.reduce((t, v) => t + v.total_centimos, 0))}${lista.length >= 200 ? '. Se muestran las 200 más recientes' : ''}.`),
      tabla([
        { t: 'Fecha', v: v => fechaHora(v.creado_en) },
        { t: 'Pedido', v: v => el('span', { class: 'codigo' }, v.pedido_codigo) },
        { t: 'Cliente', v: v => v.cliente_nombre },
        { t: 'Medio', v: v => [nombreMedio(v.medio),
          v.pasarela && el('span', { class: 'suave chico', style: 'display:block' }, v.pasarela === 'culqi' ? 'Culqi' : 'Simulada')] },
        { t: 'Cargo', v: v => v.cargo_id ? el('span', { class: 'codigo' }, v.cargo_id) : '—' },
        { t: 'Total', der: true, v: v => soles(v.total_centimos) },
        { t: 'Estado', v: v => etiquetaEstado(v.estado) },
        { t: '', v: v => v.estado === 'pagada'
          ? el('div', { class: 'acciones' },
            botonFila('Reembolsar', () => reembolsar(v, recargar), 'peligro', `Reembolsar la venta del pedido ${v.pedido_codigo}`),
            // Solo tiene sentido en cobros de Culqi: es su panel donde se comprueba.
            v.pasarela === 'culqi' && botonFila('Ya se reembolsó en CulqiPanel', () => marcarReembolsada(v, recargar), 'secundario', `Marcar como reembolsada la venta del pedido ${v.pedido_codigo}`))
          : el('span', { class: 'suave chico' }, fechaHora(v.reembolsado_en)) },
      ], lista, null, 'Ventas'));
  });
  recargar();
}

async function reembolsar(v, recargar) {
  const motivo = el('select', {},
    el('option', { value: 'solicitud_comprador' }, 'Lo pidió el comprador'),
    el('option', { value: 'duplicado' }, 'Cobro duplicado'),
    el('option', { value: 'fraudulento' }, 'Cobro fraudulento'));
  const listo = await formulario({
    titulo: `Reembolsar ${v.pedido_codigo}`,
    aceptar: `Reembolsar ${soles(v.total_centimos)}`,
    peligro: true,
    campos: [
      el('p', {}, v.cargo_id
        ? `Se devuelve ${soles(v.total_centimos)} a ${v.cliente_nombre} por la pasarela, el pedido queda anulado y los productos regresan al stock.`
        : `Fue un cobro en efectivo: entrega ${soles(v.total_centimos)} a ${v.cliente_nombre}. El pedido queda anulado y los productos regresan al stock.`),
      campo('Motivo', motivo),
      el('p', { class: 'suave chico' }, 'Esta acción no se puede deshacer.'),
    ],
    enviar: () => admin(`/api/ventas/${v.id}/reembolsar`, { metodo: 'POST', cuerpo: { motivo: motivo.value } }),
  });
  if (listo) { avisar('Venta reembolsada. El stock volvió al almacén.'); recargar(); }
}

/** Para regularizar: el dinero ya se devolvió por fuera y aquí solo se anota. */
async function marcarReembolsada(v, recargar) {
  const codigo = el('input', { maxlength: 60, autocomplete: 'off', placeholder: 'ref_…' });
  const listo = await formulario({
    titulo: `Ya se reembolsó ${v.pedido_codigo}`,
    aceptar: 'Marcar como reembolsada',
    campos: [
      el('p', {}, 'Úsalo solo si en CulqiPanel el reembolso de este cargo ya figura como hecho, por ejemplo cuando aquí salió «No pudimos confirmar». No devuelve dinero: anota el reembolso, anula el pedido y regresa los productos al stock.'),
      el('p', { class: 'codigo' }, v.cargo_id),
      campo('Código del reembolso', codigo, 'Cópialo de CulqiPanel.'),
    ],
    enviar: () => {
      if (codigo.value.trim().length < 4) throw new Error('Escribe el código del reembolso.');
      return admin(`/api/ventas/${v.id}/marcar-reembolsada`, { metodo: 'POST', cuerpo: { reembolso_id: codigo.value.trim() } });
    },
  });
  if (listo) { avisar('Venta marcada como reembolsada. El stock volvió al almacén.'); recargar(); }
}

/* ---------- Reportes ---------- */

const observador = new ResizeObserver(entradas => entradas.forEach(e => e.target.redibujar?.()));
const SVG = 'http://www.w3.org/2000/svg';
const svg = (etiqueta, atributos, texto) => {
  const n = document.createElementNS(SVG, etiqueta);
  for (const [k, v] of Object.entries(atributos)) n.setAttribute(k, v);
  if (texto !== undefined) n.textContent = texto;
  return n;
};
const fechaCorta = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const miles = n => new Intl.NumberFormat('en-US', { maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);

/** Paso «redondo» para el eje: 1, 2, 2.5 o 5 por una potencia de diez. */
function paso(maximo) {
  const bruto = maximo / 4;
  const base = 10 ** Math.floor(Math.log10(bruto));
  return [1, 2, 2.5, 5, 10].find(m => m * base >= bruto) * base;
}

/** Barras de ingresos por día, dibujadas al ancho real de la caja para que el texto se lea en celular. */
function grafico(caja, dias) {
  const dibujar = () => {
    const ancho = Math.max(260, caja.clientWidth - 16);
    if (ancho === caja.anchoDibujado) return;
    caja.anchoDibujado = ancho;
    const alto = ancho < 520 ? 220 : 260;
    const m = { izq: 48, der: 6, arr: 20, aba: 26 };
    const w = ancho - m.izq - m.der;
    const h = alto - m.arr - m.aba;
    const maximo = Math.max(...dias.map(d => d.total_centimos / 100), 0);
    const salto = maximo ? paso(maximo) : 25;
    const tope = maximo ? salto * Math.ceil(maximo / salto) : salto * 4;
    const y = v => m.arr + h - (v / tope) * h;
    const lienzo = svg('svg', { viewBox: `0 0 ${ancho} ${alto}`, role: 'img', 'aria-label': `Ingresos por día en soles, de ${fechaCorta(dias[0].fecha)} a ${fechaCorta(dias.at(-1).fecha)}. La tabla de abajo tiene las cifras.` });
    lienzo.append(svg('text', { x: 0, y: 11 }, 'S/'));
    for (let v = 0; v <= tope + salto / 2; v += salto) {
      lienzo.append(svg('line', { class: v ? 'guia' : 'base', x1: m.izq, x2: ancho - m.der, y1: y(v), y2: y(v) }),
        svg('text', { x: m.izq - 6, y: y(v) + 4, 'text-anchor': 'end' }, miles(v)));
    }
    const hueco = w / dias.length;
    const barra = Math.max(1.5, Math.min(48, hueco * 0.68));
    const cada = Math.ceil(dias.length / Math.max(1, Math.floor(w / 42)));
    const mayor = dias.findIndex(d => d.total_centimos / 100 === maximo);
    dias.forEach((d, i) => {
      const x = m.izq + hueco * i + hueco / 2;
      const v = d.total_centimos / 100;
      const g = svg('g', {});
      g.append(svg('title', {}, `${fechaCorta(d.fecha)}: ${soles(d.total_centimos)}, ${d.ventas} ${d.ventas === 1 ? 'venta' : 'ventas'}`),
        svg('rect', { class: 'zona', x: m.izq + hueco * i, y: m.arr, width: hueco, height: h }),
        svg('rect', { class: 'columna', x: x - barra / 2, y: y(v), width: barra, height: v ? Math.max(1.5, m.arr + h - y(v)) : 0 }));
      // El valor va sobre cada barra si hay espacio; si no, solo en el día más alto.
      const cabe = hueco >= 40;
      if (v && (cabe || i === mayor)) {
        const posicion = Math.min(Math.max(x, m.izq + 20), ancho - m.der - 20);
        g.append(svg('text', { class: 'valor', x: cabe ? x : posicion, y: y(v) - 5, 'text-anchor': 'middle' }, miles(Math.round(v))));
      }
      if ((dias.length - 1 - i) % cada === 0) g.append(svg('text', { x: Math.min(x, ancho - 16), y: alto - 8, 'text-anchor': 'middle' }, fechaCorta(d.fecha)));
      lienzo.append(g);
    });
    pintar(caja, lienzo);
  };
  caja.redibujar = dibujar;
  dibujar();
  observador.observe(caja);
}

function vistaReportes() {
  const csv = el('button', { type: 'button', class: 'boton secundario', onclick: ev => descargarCsv(ev.currentTarget) }, 'Descargar CSV');
  const filtros = filtroFechas(rangoReportes, () => recargar());
  filtros.append(csv);
  const cuerpo = armazon('Reportes', filtros);
  const recargar = () => cargar(cuerpo, () => {
    // ventas-por-dia cuenta hacia atrás desde hoy: se piden los días hasta «desde» y se recorta por «hasta».
    const dias = Math.round((Date.parse(diaLima()) - Date.parse(rangoReportes.desde)) / 86400e3) + 1;
    return Promise.all([
      admin(`/api/reportes/resumen?${consulta(rangoReportes)}`),
      admin(`/api/reportes/ventas-por-dia?dias=${Math.max(1, dias)}`),
      admin(`/api/reportes/productos-top?limite=5&${consulta(rangoReportes)}`),
      admin('/api/reportes/stock-bajo'),
    ]);
  }, ([r, porDia, top, bajo]) => pintarReportes(cuerpo, r, porDia.filter(d => d.fecha >= rangoReportes.desde && d.fecha <= rangoReportes.hasta), top, bajo));
  recargar();
}

function pintarReportes(cuerpo, r, dias, top, bajo) {
  observador.disconnect();
  const cifra = (nombre, valor) => el('div', {}, el('dt', {}, nombre), el('dd', {}, valor));
  const bloque = (titulo, ...contenido) => el('section', { class: 'bloque' }, el('h3', {}, titulo), ...contenido);
  const sinDatos = texto => el('div', { class: 'aviso-lista' }, el('p', {}, texto));
  const cajaGrafico = el('div', { class: 'grafico' });
  const mayorTop = Math.max(...top.map(t => t.unidades), 1);

  pintar(cuerpo,
    el('dl', { class: 'cifras cuatro' },
      cifra('Ventas', String(r.ventas)),
      cifra('Ingresos', soles(r.ingresos_centimos)),
      cifra('Ticket promedio', soles(r.ticket_promedio_centimos)),
      cifra('Unidades vendidas', String(r.unidades))),
    el('p', { class: 'suave chico', style: 'margin-top:0.5rem' },
      r.reembolsos ? `Aparte: ${r.reembolsos} ${r.reembolsos === 1 ? 'reembolso' : 'reembolsos'} por ${soles(r.reembolsado_centimos)}, que no cuentan como ingreso.` : 'Sin reembolsos en el periodo.'),
    bloque('Ingresos por día', dias.length ? [cajaGrafico,
      el('details', {}, el('summary', {}, 'Ver las cifras en tabla'), tabla([
        { t: 'Día', v: d => fechaCorta(d.fecha) },
        { t: 'Ventas', der: true, v: d => String(d.ventas) },
        { t: 'Total', der: true, v: d => soles(d.total_centimos) },
      ], dias, null, 'Ingresos por día'))] : sinDatos('No hay días para mostrar en ese rango.')),
    el('div', { class: 'dos' },
      bloque('Productos más vendidos', top.length ? tabla([
        { t: 'Producto', v: t => [t.nombre, el('span', { class: 'proporcion', style: `width:${(t.unidades / mayorTop) * 100}%`, 'aria-hidden': 'true' })] },
        { t: 'Unidades', der: true, v: t => String(t.unidades) },
        { t: 'Total', der: true, v: t => soles(t.total_centimos) },
      ], top, null, 'Productos más vendidos') : sinDatos('Todavía no se vendió nada en esas fechas.')),
      bloque('Stock bajo', bajo.length ? tabla([
        { t: 'Producto', v: p => p.nombre },
        { t: 'Stock', der: true, v: p => String(p.stock) },
        { t: 'Mínimo', der: true, v: p => String(p.stock_minimo) },
      ], bajo, () => 'alerta', 'Stock bajo') : sinDatos('Ningún producto está en el mínimo.'),
        el('p', { class: 'chico', style: 'margin-top:0.5rem' }, el('a', { href: '#stock' }, 'Ir a Stock'))),
      bloque('Pedidos por estado', tabla([
        { t: 'Estado', v: ([estado]) => etiquetaEstado(estado) },
        { t: 'Pedidos', der: true, v: ([, n]) => String(n) },
      ], Object.entries(r.pedidos), null, 'Pedidos por estado')),
      bloque('Por medio de pago', r.por_medio.length ? tabla([
        { t: 'Medio', v: m => nombreMedio(m.medio) },
        { t: 'Ventas', der: true, v: m => String(m.ventas) },
        { t: 'Total', der: true, v: m => soles(m.total_centimos) },
      ], r.por_medio, null, 'Por medio de pago') : sinDatos('Sin ventas en esas fechas.'))));
  if (dias.length) grafico(cajaGrafico, dias);
}

async function descargarCsv(boton) {
  await ocupado(boton, async () => {
    const blob = await admin(`/api/reportes/ventas.csv?${consulta(rangoReportes)}`, { comoBlob: true });
    const url = URL.createObjectURL(blob);
    const enlace = el('a', { href: url, download: `ventas_${rangoReportes.desde}_a_${rangoReportes.hasta}.csv` });
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    avisar('CSV descargado.');
  });
}

/* ---------- Sistema ---------- */

function pintarSistema(cuerpo, s) {
  if (!s) return fallo(cuerpo, 'El servidor no responde. Esta vista se actualiza sola cuando vuelva.');
  const cifra = (nombre, valor, explicacion) => el('div', {}, el('dt', {}, nombre), el('dd', {}, valor), el('p', { class: 'lectura' }, explicacion));
  if (enNavegador) return sistemaNavegador(cuerpo, s, cifra);
  pintar(cuerpo,
    el('dl', { class: 'cifras tres' },
      cifra('RAM actual', s.memoria ? s.memoria_legible : 'No disponible', 'Memoria física que ocupa el proceso ahora mismo. La meta del taller es menos de 10 MB en reposo.'),
      cifra('RAM pico', s.memoria ? s.pico_legible : 'No disponible', 'El máximo que llegó a ocupar desde que arrancó. Sube con las peticiones grandes y no vuelve a bajar.'),
      cifra('Peticiones', String(s.peticiones), 'Cuántas atendió desde el arranque, contando las del medidor de cada pestaña abierta.'),
      cifra('Errores', String(s.errores), 'Peticiones que terminaron en error. La consola del servidor ayuda a ver por qué.'),
      cifra('Hilos', String(s.hilos), 'Trabajadores del grupo de Chaski: cuántas peticiones puede atender a la vez. Se cambia con HILOS.'),
      cifra('Tiempo activo', duracion(s.segundos_activo), 'Desde el último arranque. Al reiniciar, los contadores vuelven a cero.'),
      cifra('Pasarela', s.pasarela === 'culqi' ? 'Culqi' : 'Simulada', 'Quién cobra. Sin llaves de Culqi se usa la simulada, que aprueba o rechaza según el token.'),
      cifra('Modo', s.modoPrueba === false ? 'Producción' : 'Prueba', 'En prueba no se mueve dinero real. Las llaves de producción exigen CULQI_PERMITIR_PRODUCCION=1.'),
      cifra('Registros', `${s.productos} / ${s.pedidos} / ${s.ventas}`, 'Productos, pedidos y ventas guardados en la base SQLite.')),
    el('p', { class: 'suave chico', style: 'margin-top:0.75rem' }, `${mayuscula(s.framework)} ${s.version}. Se actualiza cada 5 segundos.`));
}

/** Las mismas cifras explicadas para cuando no hay servidor, hilos ni proceso. */
function sistemaNavegador(cuerpo, s, cifra) {
  pintar(cuerpo,
    el('dl', { class: 'cifras tres' },
      cifra('Memoria WASM', s.memoria_legible, 'La memoria lineal del módulo: código Rust y base SQLite. Crece cuando hace falta y no se encoge.'),
      cifra('Peticiones', String(s.peticiones), 'Atendidas en esta pestaña, contando las del medidor. No viajan por ninguna red.'),
      cifra('Errores', String(s.errores), 'El contador es del servidor de Chaski, que aquí no corre. Los fallos se ven en la consola del navegador.'),
      cifra('Hilos', String(s.hilos), 'WebAssembly corre en el hilo de la página: atiende una petición a la vez.'),
      cifra('Tiempo activo', duracion(s.segundos_activo), 'Desde que abriste la demostración en esta pestaña.'),
      cifra('Pasarela', 'Simulada', 'Una llave secreta de Culqi no puede ir en una página: cualquiera la leería. El cobro real exige el servidor.'),
      cifra('Modo', 'Prueba', 'No se mueve dinero.'),
      cifra('Registros', `${s.productos} / ${s.pedidos} / ${s.ventas}`, 'Productos, pedidos y ventas en la base SQLite.'),
      cifra('Base guardada', s.base_legible, 'El archivo SQLite que queda en el almacenamiento de este navegador y se recupera al recargar.')),
    el('p', { class: 'suave chico', style: 'margin-top:0.75rem' }, `${mayuscula(s.framework)} ${s.version} en tu navegador. Se actualiza cada 5 segundos.`));
}

let modoPrueba = true;
function vistaSistema() {
  const cuerpo = armazon('Sistema');
  cuerpo.dataset.sistema = '1';
  if (ultimoSistema) pintarSistema(cuerpo, { ...ultimoSistema, modoPrueba });
  else cargando(cuerpo);
}
oyentesSistema.push(s => {
  const cuerpo = $('#panel [data-sistema]');
  if (cuerpo) pintarSistema(cuerpo, s && { ...s, modoPrueba });
});

/* ---------- Arranque ---------- */

api('/api/config').then(c => {
  $('#negocio').textContent = c.negocio;
  document.title = `${c.negocio}, panel`;
  modoPrueba = c.modo_prueba;
}).catch(() => {});

// La clave guardada se comprueba antes de abrir: la lista de productos es pública y no delataría una clave vencida.
if (clave) api('/api/admin/entrar', { metodo: 'POST', cuerpo: { clave } }).then(abrirPanel, x => mostrarEntrada(x.message));
else mostrarEntrada();
