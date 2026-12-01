# Pruebas de aceptación manuales

Ejecutar con la aplicación levantada y una cuenta Administrador y otra Vendedor.

1. Iniciar sesión como Administrador.
2. Crear un producto con stock inicial y stock mínimo.
3. Crear un cliente.
4. Iniciar sesión como Vendedor.
5. Registrar una venta con método de pago y cliente.
6. Verificar que el total incluya el IVA configurado y que el stock disminuya.
7. Registrar un pedido pendiente y confirmar que no descuente stock todavía.
8. Confirmar el pedido y verificar que el stock se descuente una sola vez.
9. Intentar acceder a Reportes como Vendedor: la API debe responder 403.
10. Iniciar sesión como Administrador, filtrar reportes por fecha y consultar los productos más vendidos.
11. Cancelar un pedido confirmado como Administrador y verificar que el stock se restituya una sola vez.
12. Eliminar lógicamente un producto y comprobar que no aparece en las búsquedas comunes y que su historial sigue disponible.

Registrar fecha, versión, usuario/rol utilizado, resultado esperado, resultado observado y evidencia (captura) de cada caso.
