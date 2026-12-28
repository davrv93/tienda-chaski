# Tienda del Taller: demostración en el navegador

Tienda de ejemplo con módulos de stock, pedidos, ventas y reportes, escrita en Rust
y compilada a WebAssembly. Corre entera en tu navegador: no hay servidor.

- Los datos se guardan solo en tu equipo (`localStorage`).
- El pago se pide con el **formulario de Culqi** (Checkout v4) en modo de prueba.
  Tarjeta de prueba: `4111 1111 1111 1111`, cualquier fecha futura y CVV `123`.
- El cargo se **simula**: cobrar exige la llave secreta, y esa no puede vivir en una
  página. No se cobra dinero real.
- Debajo del botón de pago hay un enlace para probar un rechazo o la verificación
  del banco.
- Clave del panel de administración: `demo`.

La versión con servidor propio (framework Chaski) y cobro real con la API de Culqi
se trabaja en el taller. Culqi es marca de su titular; este proyecto no está afiliado.
