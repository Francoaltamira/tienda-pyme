# Estado de implementación — revisión de entrega

## Funcionalidades implementadas en el código

| Requisito | Implementación |
|---|---|
| Login con bcrypt | `bcryptjs` para hash y comparación de contraseñas; primer administrador mediante bootstrap único. |
| JWT | JWT HS256 firmado con `crypto` de Node.js, expiración y revocación en cierre de sesión. |
| Roles | Middleware de autenticación y autorización `admin` / `vendedor` en backend. |
| Productos | CRUD administrativo, consultas autenticadas y baja lógica con `productos.activo=0`. |
| IVA y pagos | Tasa configurable, opción de precios con IVA incluido o agregado, efectivo/tarjeta/transferencia. |
| Reportes | Resumen por fecha, pagos, productos más vendidos e inventario. |
| Clientes | Alta, consulta, edición y baja lógica. |
| Pedidos | Alta, consulta, transiciones de estado y descuento/restitución transaccional de stock. |
| Pruebas | Casos unitarios, integración API y aceptación automatizada/manual. |
| Documentación | README, instalación, manual de usuario y este estado de implementación. |

## Decisiones y supuestos

- Se conserva SQLite y `better-sqlite3`.
- La tasa inicial de IVA es 21%, configurable por un Administrador.
- La configuración inicial considera el precio de lista como neto y agrega IVA. Se puede cambiar para discriminar IVA incluido.
- Las ventas y pedidos nuevos conservan la tasa, los importes calculados y el método de pago aplicados.
- El stock de pedidos se descuenta al confirmar, no al crear. Cancelar un pedido previamente confirmado restituye el stock una sola vez.
- Los vendedores consultan sus propias ventas y pedidos. El Administrador consulta el conjunto completo.

## Preservación de datos

- La base existente `tienda.db` se conserva en el paquete de entrega.
- La aplicación realiza migraciones aditivas y crea un respaldo en `backups/` antes de migrar una base existente.
- Los productos y clientes se dan de baja lógicamente, sin borrar los registros.
- Las ventas históricas sin desglose de IVA se migran con tasa e IVA históricos en cero, para no atribuirles un impuesto que el sistema anterior no había calculado.

## Verificaciones realizadas en este entorno

- `node --check` sobre backend, módulos de negocio/seguridad, pruebas y JavaScript propio del frontend: correcto.
- Comprobación sintáctica de los scripts inline de las siete páginas HTML: correcta.
- Pruebas unitarias del módulo de dominio: 7 aprobadas, 0 fallidas.
- Simulación de las migraciones sobre una copia de la base SQLite incluida: preservó 1 usuario, 2 categorías, 4 productos, 4 ventas y 10 detalles; `PRAGMA integrity_check` devolvió `ok` y `PRAGMA foreign_key_check` no reportó filas.

## Verificaciones pendientes en una máquina con dependencias instaladas

- Instalar dependencias con `npm install`.
- Ejecutar `npm test`, `npm run test:integracion` y `npm run test:aceptacion`.
- Probar el flujo en navegador con un Administrador y un Vendedor.
- Confirmar con la cátedra si la tasa de IVA y el criterio de precio neto/IVA incluido deben seguir una consigna particular.

Además, no está incluida la configuración de HTTPS/TLS para un despliegue público, y no se midieron formalmente el tiempo de respuesta inferior a 3 segundos ni la disponibilidad del 99% planteados como RNF en A1.

En el entorno de preparación no se pudieron descargar paquetes npm por un error DNS (`EAI_AGAIN`); por ello las pruebas que requieren Express, `better-sqlite3` y `bcryptjs` quedaron preparadas pero no se declaran aprobadas.
