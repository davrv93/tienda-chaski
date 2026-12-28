// Utilidades compartidas por la tienda y el panel. Todo texto entra al DOM como nodo de texto, nunca como HTML.
// Son módulos a propósito: el script del Checkout de Culqi crea variables globales (una se llama «el») y
// pisaría las funciones de un script clásico.

/** Crea un elemento: el('p', {class: 'x', onclick: fn}, 'texto', otroNodo). */
export function el(etiqueta, atributos, ...hijos) {
  const nodo = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) nodo.addEventListener(k.slice(2), v);
    else if (k === 'value') nodo.value = v;
    else nodo.setAttribute(k, v === true ? '' : v);
  }
  nodo.append(...hijos.flat().filter(h => h !== null && h !== undefined && h !== false));
  return nodo;
}

// `navegador/construir.sh` agrega esta marca al sitio estático: ahí no hay
// servidor y las peticiones las atiende la tienda compilada a WebAssembly.
export const enNavegador = Boolean(document.querySelector('meta[name="modo"][content="navegador"]'));
const tiendaLocal = enNavegador ? () => import('./navegador.js') : null;

class ErrorApi extends Error {
  constructor(mensaje, estado) { super(mensaje); this.estado = estado; }
}

/** Única puerta de salida al servidor. Lanza ErrorApi con el mensaje de {"error": "…"} tal cual. */
export async function api(ruta, { metodo = 'GET', cuerpo, clave, comoBlob = false } = {}) {
  const cabeceras = {};
  if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json';
  if (clave) cabeceras['X-Admin-Clave'] = clave;
  let respuesta;
  try {
    const opciones = { method: metodo, headers: cabeceras, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) };
    respuesta = enNavegador ? await (await tiendaLocal()).pedir(ruta, opciones) : await fetch(ruta, opciones);
  } catch (x) {
    if (enNavegador) console.error(x);
    throw new ErrorApi(enNavegador
      ? 'La tienda no pudo arrancar en este navegador. Recarga la página.'
      : 'No hay conexión con el servidor. Revisa que la tienda siga encendida.', 0);
  }
  if (respuesta.ok && comoBlob) return respuesta.blob();
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok) throw new ErrorApi((datos && datos.error) || `El servidor respondió con error ${respuesta.status}.`, respuesta.status);
  if (datos === null) throw new ErrorApi('El servidor respondió algo que no se entiende.', respuesta.status);
  return datos;
}

/* Formatos. El dinero viaja en céntimos y solo se divide aquí. */
const formatoMonto = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const soles = centimos => 'S/ ' + formatoMonto.format((Number(centimos) || 0) / 100);

const formatoFechaHora = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const formatoHora = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false });
export const fechaHora = iso => (iso ? formatoFechaHora.format(new Date(iso)) : '');
export const hora = iso => (iso ? formatoHora.format(new Date(iso)) : '');
/** Día de Lima (UTC−5, sin horario de verano) como AAAA-MM-DD, desplazado «atras» días. */
export const diaLima = (atras = 0) => new Date(Date.now() - 5 * 3600e3 - atras * 86400e3).toISOString().slice(0, 10);

const MEDIOS = { tarjeta: 'Tarjeta', yape: 'Yape', efectivo: 'Efectivo', simulado: 'Pago simulado' };
export const nombreMedio = m => MEDIOS[m] || m;
export const mayuscula = t => (t ? t[0].toUpperCase() + t.slice(1) : '');
export const etiquetaEstado = (estado, texto) => el('span', { class: `estado ${estado}` }, texto || mayuscula(estado));

/* Avisos con aria-live */
let cajaAvisos;
function prepararAvisos() {
  cajaAvisos = el('div', { class: 'avisos', role: 'status', 'aria-live': 'polite' });
  document.body.append(cajaAvisos);
}
export function avisar(mensaje, tipo = 'ok') {
  const quitar = () => nodo.remove();
  const nodo = el('div', { class: `aviso ${tipo}` }, el('span', {}, mensaje),
    el('button', { type: 'button', onclick: quitar }, 'Cerrar'));
  cajaAvisos.append(nodo);
  while (cajaAvisos.children.length > 3) cajaAvisos.firstChild.remove();
  setTimeout(quitar, tipo === 'error' ? 9000 : 4500);
}

/* Diálogos propios sobre <dialog>: foco atrapado y Escape vienen con el navegador. */
let contadorId = 0;
const nuevoId = prefijo => `${prefijo}-${++contadorId}`;

export function abrirDialogo(titulo, contenido, { amplio = false, alCerrar } = {}) {
  const idTitulo = nuevoId('titulo');
  const dlg = el('dialog', { class: amplio ? 'amplio' : null, 'aria-labelledby': idTitulo },
    el('div', { class: 'dialogo' }, el('h2', { id: idTitulo }, titulo), contenido));
  const previo = document.activeElement;
  dlg.addEventListener('close', () => {
    dlg.remove();
    if (previo && previo.isConnected) previo.focus();
    if (alCerrar) alCerrar();
  });
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

/** Devuelve una promesa: true si la persona acepta, false si cancela o presiona Escape. */
export function confirmar({ titulo, texto, aceptar = 'Confirmar', cancelar = 'Cancelar', peligro = false }) {
  return new Promise(resolver => {
    let respuesta = false;
    const no = el('button', { type: 'button', class: 'boton secundario', onclick: () => dlg.close() }, cancelar);
    const si = el('button', { type: 'button', class: peligro ? 'boton peligro' : 'boton', onclick: () => { respuesta = true; dlg.close(); } }, aceptar);
    const dlg = abrirDialogo(titulo, [el('p', {}, texto), el('div', { class: 'dialogo-pie' }, no, si)], { alCerrar: () => resolver(respuesta) });
    (peligro ? no : si).focus();
  });
}

/** Diálogo con formulario. «enviar» puede lanzar un error: se muestra dentro y el diálogo sigue abierto. */
export function formulario({ titulo, campos, aceptar, peligro = false, amplio = false, enviar }) {
  return new Promise(resolver => {
    let resultado = null;
    const error = el('p', { class: 'mensaje-error', role: 'alert', hidden: true });
    const no = el('button', { type: 'button', class: 'boton secundario', onclick: () => dlg.close() }, 'Cancelar');
    const si = el('button', { type: 'submit', class: peligro ? 'boton peligro' : 'boton' }, aceptar);
    const form = el('form', { class: 'dialogo', style: 'padding:0', novalidate: true }, campos, error, el('div', { class: 'dialogo-pie' }, no, si));
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      error.hidden = true;
      si.disabled = no.disabled = true;
      try {
        resultado = await enviar(form);
        dlg.close();
      } catch (x) {
        error.textContent = x.message;
        error.hidden = false;
        si.disabled = no.disabled = false;
      }
    });
    const dlg = abrirDialogo(titulo, form, { amplio, alCerrar: () => resolver(resultado) });
  });
}

export function campo(etiqueta, control, ayuda) {
  const id = control.id || nuevoId('campo');
  control.id = id;
  return el('div', { class: 'campo' }, el('label', { for: id }, etiqueta), control, ayuda && el('span', { class: 'ayuda' }, ayuda));
}

/* Estados de una lista */
export const pintar = (caja, ...hijos) => caja.replaceChildren(...hijos.flat().filter(Boolean));
export const cargando = (caja, texto = 'Cargando…') => pintar(caja, el('div', { class: 'aviso-lista', role: 'status' }, texto));
export const vacio = (caja, texto) => pintar(caja, el('div', { class: 'aviso-lista' }, el('p', {}, texto)));
export const fallo = (caja, mensaje, reintentar) => pintar(caja, el('div', { class: 'aviso-lista error', role: 'alert' },
  el('p', {}, mensaje), reintentar && el('button', { type: 'button', class: 'boton secundario chico', onclick: reintentar }, 'Reintentar')));

/** Ejecuta una acción con el botón deshabilitado para no repetirla. */
export async function ocupado(boton, accion) {
  if (boton.disabled) return;
  boton.disabled = true;
  try { await accion(); }
  catch (x) { avisar(x.message, 'error'); }
  finally { boton.disabled = false; }
}

/* Medidor de RAM al pie de todas las páginas */
export function duracion(segundos) {
  const s = Number(segundos) || 0;
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h`;
}

export const oyentesSistema = [];
export let ultimoSistema = null;
function iniciarMedidor() {
  const pie = el('footer', { class: 'medidor', 'aria-label': 'Consumo del servidor' }, 'Consultando el servidor…');
  document.body.append(pie);
  let espera = null;
  async function medir() {
    clearTimeout(espera);
    let pausa = 5000;
    if (!document.hidden) {
      try {
        const s = await api('/api/sistema');
        ultimoSistema = s;
        // «RAM» es la residente: cuenta también las bibliotecas del sistema que el proceso
        // comparte con otros. «propia» es la que solo existe por este programa.
        const megas = bytes => (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB';
        const ram = s.memoria
          ? [el('span', { title: 'Memoria residente: incluye bibliotecas del sistema compartidas con otros programas' }, 'RAM ', el('b', {}, s.memoria_legible)),
            s.memoria.propia_bytes && el('span', { title: 'Memoria que es solo de este programa' }, 'propia ', el('b', {}, megas(s.memoria.propia_bytes))),
            el('span', { title: 'Lo máximo que llegó a usar desde que arrancó' }, 'pico ', el('b', {}, s.pico_legible))]
          : [el('span', {}, 'RAM no disponible')];
        const quien = `${mayuscula(s.framework)} ${s.version}`;
        if (enNavegador) pintar(pie, el('span', {}, `${quien} en tu navegador`), el('span', {}, 'WASM ', el('b', {}, s.memoria_legible)),
          el('span', {}, `${s.peticiones} peticiones`), el('span', {}, `activo ${duracion(s.segundos_activo)}`));
        // En Cloudflare no hay proceso que medir: llega la memoria del módulo WASM.
        else if (s.entorno === 'cloudflare') pintar(pie, el('span', {}, `${quien} en Cloudflare`), el('span', {}, 'WASM ', el('b', {}, s.memoria_legible)),
          el('span', {}, `${s.peticiones} peticiones`), el('span', {}, `activo ${duracion(s.segundos_activo)}`));
        else pintar(pie, el('span', {}, quien), ...ram,
          el('span', {}, `${s.peticiones} peticiones`), el('span', {}, `activo ${duracion(s.segundos_activo)}`));
      } catch {
        ultimoSistema = null;
        pausa = 20000; // con el servidor apagado se pregunta menos, para no llenar la consola
        pintar(pie, el('span', {}, 'El servidor no responde. Se volverá a intentar.'));
      }
      oyentesSistema.forEach(f => f(ultimoSistema));
    }
    espera = setTimeout(medir, pausa);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) medir(); });
  medir();
}

prepararAvisos();
iniciarMedidor();
