// Modo navegador: la tienda en Rust corre aquí mismo, compilada a WebAssembly.
// Este archivo solo se carga en el sitio estático que arma `navegador/construir.sh`;
// con el servidor nativo no se usa. Hace tres cosas: entregar cada petición al
// módulo WASM (en lugar de `fetch`), guardar la base en este equipo y contar lo
// que antes contaba el servidor.
import { el, avisar, confirmar } from './comun.js';

// En GitHub Pages todos los repositorios de un usuario comparten origen: la ruta
// de la carpeta evita que dos copias de la tienda se pisen los datos.
const PREFIJO = 'tienda-wasm:' + new URL('..', import.meta.url).pathname;
const BASE = PREFIJO + ':base';
const VERSION = PREFIJO + ':version';

// Llave pública de prueba de Culqi, si `navegador/construir.sh` la dejó en la página.
// Con ella la tienda abre el formulario de pago de Culqi y recibe un token de verdad.
// El cargo se sigue simulando aquí: cobrar exige la llave secreta, y esa no puede
// vivir en un navegador. Para el cobro completo hace falta el servidor.
const llaveCulqi = document.querySelector('meta[name="culqi-publica"]')?.content || '';
const conCulqi = /^pk_test_[A-Za-z0-9]+$/.test(llaveCulqi);

let memoria = null;      // memoria lineal del módulo
let ModuloTienda = null; // la clase exportada desde Rust
let tienda = null;
let versionCargada = null;
let arranque = null;
let avisoGuardado = false;

/* ---------- Guardar y recuperar ---------- */

// localStorage solo guarda texto: la base (bytes) viaja en base64.
function aTexto(bytes) {
  let binario = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}
const aBytes = texto => Uint8Array.from(atob(texto), c => c.charCodeAt(0));

function guardar() {
  const version = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    localStorage.setItem(BASE, aTexto(tienda.exportar()));
    localStorage.setItem(VERSION, version);
    versionCargada = version;
  } catch {
    if (!avisoGuardado) avisar('Este navegador no dejó guardar los datos: se perderán al cerrar la página.', 'error');
    avisoGuardado = true;
  }
}

/** La base guardada, o `null` si no hay o no se puede leer. */
function guardada() {
  try {
    const texto = localStorage.getItem(BASE);
    return texto ? { bytes: aBytes(texto), version: localStorage.getItem(VERSION) } : null;
  } catch {
    return null;
  }
}

/** La tienda y el panel pueden estar abiertos a la vez: antes de atender se toman los datos del otro. */
function sincronizar() {
  let version;
  try { version = localStorage.getItem(VERSION); } catch { return; }
  if (version === versionCargada) return;
  if (version === null) return location.reload(); // otra pestaña reinició la demostración
  const datos = guardada();
  if (!datos) return;
  tienda.restaurar(datos.bytes);
  versionCargada = datos.version;
}

async function arrancar() {
  const modulo = await import('../wasm/navegador.js');
  memoria = (await modulo.default()).memory;
  ModuloTienda = modulo.Tienda;
  const datos = guardada();
  if (datos) {
    try {
      tienda = new ModuloTienda(datos.bytes);
      versionCargada = datos.version;
      return;
    } catch (x) {
      console.error(x);
      avisar('Los datos guardados no se pudieron leer. Se empezó de nuevo.', 'error');
    }
  }
  tienda = new ModuloTienda();
  guardar();
}

/* ---------- Contadores del pie ---------- */

const contador = (llave, inicial) => {
  const guardado = Number(sessionStorage.getItem(PREFIJO + llave));
  if (guardado) return guardado;
  sessionStorage.setItem(PREFIJO + llave, inicial);
  return inicial;
};
const inicio = contador(':inicio', Date.now());
let peticiones = Number(sessionStorage.getItem(PREFIJO + ':peticiones')) || 0;

const megas = bytes => (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB';

/** El servidor nativo mide su proceso; aquí se mide la memoria del módulo WASM. */
function completarSistema(datos) {
  const bytes = memoria.buffer.byteLength; // solo crece: el valor actual es también el pico
  return {
    ...datos,
    memoria: { residente_bytes: bytes, pico_bytes: bytes },
    memoria_legible: megas(bytes),
    pico_legible: megas(bytes),
    peticiones,
    base_legible: Math.ceil((guardada()?.bytes.length || 0) / 1024) + ' KB',
    segundos_activo: Math.floor((Date.now() - inicio) / 1000),
    hilos: 1,
  };
}

/* ---------- La «red» ---------- */

/** Reemplazo de `fetch` para la API: mismos argumentos principales y devuelve un `Response`. */
export async function pedir(ruta, { method, headers, body }) {
  await (arranque ||= arrancar());
  sincronizar();
  peticiones += 1;
  sessionStorage.setItem(PREFIJO + ':peticiones', peticiones);

  const antes = tienda.cambios();
  const respuesta = tienda.despachar(method, ruta, JSON.stringify(headers), new TextEncoder().encode(body || ''));
  if (tienda.cambios() !== antes) guardar(); // solo si la petición escribió en la base
  const estado = respuesta.estado;
  let cuerpo = respuesta.cuerpo;
  const cabeceras = JSON.parse(respuesta.cabeceras);
  respuesta.free();

  if (ruta === '/api/sistema' && estado === 200) {
    cuerpo = JSON.stringify(completarSistema(JSON.parse(new TextDecoder().decode(cuerpo))));
  }
  if (ruta === '/api/config' && estado === 200 && conCulqi) {
    cuerpo = JSON.stringify({ ...JSON.parse(new TextDecoder().decode(cuerpo)), culqi_publica: llaveCulqi });
  }
  return new Response(estado === 204 ? null : cuerpo, { status: estado, headers: cabeceras });
}

/* ---------- Cinta y reinicio ---------- */

async function reiniciar() {
  const si = await confirmar({
    titulo: 'Reiniciar la demostración',
    texto: 'Se borran los pedidos, ventas y cambios de stock guardados en este navegador y vuelven los productos de ejemplo.',
    aceptar: 'Reiniciar', peligro: true,
  });
  if (!si) return;
  localStorage.removeItem(BASE);
  localStorage.removeItem(VERSION);
  localStorage.removeItem('carrito');
  for (const llave of ['pedido', 'comprador']) sessionStorage.removeItem(llave);
  for (const llave of [':inicio', ':peticiones']) sessionStorage.removeItem(PREFIJO + llave);
  location.reload();
}

document.querySelector('.cabecera')?.after(el('p', { class: 'cinta cinta-demo' },
  conCulqi
    ? 'Demostración en tu navegador: los datos se guardan solo en este equipo. El pago se pide con el formulario de Culqi en modo de prueba y el cargo se simula: no se cobra dinero real. '
    : 'Demostración en tu navegador: los datos se guardan solo en este equipo y los pagos son simulados. ',
  el('button', { type: 'button', class: 'enlace', onclick: reiniciar }, 'Reiniciar datos de la demostración')));
