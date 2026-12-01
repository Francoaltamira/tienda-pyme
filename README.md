# Tienda Pyme — Sistema Web de Gestión para Pymes

Aplicación web para administrar inventario, ventas, clientes y pedidos de una pequeña o mediana empresa. Está construida con Node.js, Express, SQLite (`better-sqlite3`) y HTML/CSS/JavaScript.

## Funcionalidades

- Inicio de sesión con contraseñas protegidas mediante bcrypt y tokens JWT firmados con HS256.
- Roles **Administrador** y **Vendedor**, con autorización aplicada en las rutas de la API.
- Administración de usuarios por parte del Administrador.
- Gestión de productos, categorías, stock y stock mínimo.
- Eliminación lógica de productos y clientes; conserva los datos históricos.
- Registro de ventas con IVA configurable, métodos de pago y descuento transaccional de inventario.
- Gestión de clientes.
- Gestión de pedidos con estados y reglas de descuento/restitución de stock.
- Reportes de ventas por fecha, métodos de pago, productos más vendidos e inventario.
- Pruebas unitarias y de integración; lista de aceptación manual.

## Tecnologías

- Node.js 22 o superior.
- Express 5.
- SQLite con `better-sqlite3`.
- `bcryptjs` para hashes bcrypt.
- JWT HS256 implementado con el módulo criptográfico nativo de Node.js.
- HTML5, CSS3 y JavaScript del navegador.
- Node Test Runner (`node:test`) para las pruebas.

## Arquitectura

La aplicación conserva una arquitectura de tres capas:

1. **Presentación:** páginas HTML en `public/` y JavaScript del navegador.
2. **Lógica de negocio:** API REST en `server.js` y reglas reutilizables en `lib/`.
3. **Datos:** SQLite, esquema inicial en `schema.sql` y migraciones aditivas al iniciar el servidor.

## Instalación

Los pasos completos están en [`docs/INSTALACION.md`](docs/INSTALACION.md). El alcance, las decisiones técnicas y las verificaciones realizadas se detallan en [`docs/ESTADO_IMPLEMENTACION.md`](docs/ESTADO_IMPLEMENTACION.md). En síntesis:

```bash
npm install
```

Copiar `.env.example` como `.env`, configurar `JWT_SECRET` (32 caracteres o más) y, opcionalmente, las variables `ADMIN_NAME`, `ADMIN_EMAIL` y `ADMIN_PASSWORD` para crear al administrador inicial. Luego:

```bash
npm start
```

Abrir <http://localhost:3000/login.html>.

## Usuarios y roles

En una base sin administrador activo, la pantalla de acceso habilita el registro del administrador inicial una sola vez. Después, el Administrador puede crear cuentas desde **Usuarios** y asignar el rol correspondiente.

- **Administrador:** usuarios, catálogo, configuración de IVA, reportes y acceso completo a operaciones.
- **Vendedor:** consulta de productos, registro de ventas, clientes y gestión de sus propios pedidos. No puede cambiar productos ni consultar reportes globales.

El sistema conserva en la base existente un usuario de demostración que puede tener una contraseña placeholder antigua. Las contraseñas que no sean hashes bcrypt válidos no permiten iniciar sesión; crear usuarios nuevos con el Administrador.

## IVA y moneda

La tasa inicial se configura en 21% y se puede modificar desde el módulo Reportes/Configuración. El modo predeterminado interpreta el precio de lista como neto y agrega el IVA; también puede configurarse para discriminarlo de un precio que ya lo incluye. Cada venta y pedido conserva la tasa aplicada.

La interfaz presenta importes en pesos argentinos (ARS). El cálculo es de gestión interna: no genera comprobantes fiscales ni reemplaza la facturación electrónica.

## Base SQLite y preservación de datos

La aplicación usa `tienda.db`. Al iniciar, `initializeDatabase` crea las tablas nuevas y agrega columnas faltantes. No reemplaza la base ni elimina las ventas existentes. Antes de migrar una base existente, la aplicación ejecuta un checkpoint del WAL y crea un respaldo en `backups/`. Aun así, conservar copias externas periódicas de `tienda.db`.

El campo `productos.activo` ya existente se utiliza para la baja lógica: los productos no se borran físicamente. Se agregan tablas de clientes, pedidos, detalles de pedidos, movimientos de stock, configuración y tokens revocados.

## Pruebas

```bash
npm test
npm run test:unit
npm run test:integracion
npm run test:aceptacion
```

Las pruebas automáticas están en `tests/`. Los casos de aceptación manual están descritos en [`tests/acceptance/README.md`](tests/acceptance/README.md). Ejecutar y registrar resultados antes de afirmar que la aplicación pasó las pruebas.

## Estructura del proyecto

```text
Tienda/
├── docs/
│   ├── INSTALACION.md
│   ├── MANUAL_USUARIO.md
│   └── ESTADO_IMPLEMENTACION.md
├── lib/
│   ├── domain.js
│   └── security.js
├── public/
│   ├── app.js
│   ├── login.html
│   ├── ventas.html
│   ├── productos.html
│   ├── clientes.html
│   ├── pedidos.html
│   ├── usuarios.html
│   └── reportes.html
├── tests/
│   ├── unit/
│   ├── integration/
│   └── acceptance/
├── schema.sql
├── server.js
├── package.json
└── .env.example
```

## Limitaciones conocidas

- No incluye facturación electrónica AFIP/ARCA, integración con terminales de pago ni envío real de notificaciones.
- El método de pago se registra como dato de la operación; no procesa pagos con tarjeta ni transferencias.
- La disponibilidad de SQLite es adecuada para un comercio pequeño con carga moderada. Si el uso simultáneo creciera sustancialmente, se debería evaluar otra arquitectura de persistencia.
