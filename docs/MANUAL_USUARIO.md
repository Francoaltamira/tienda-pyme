# Manual de usuario — Sistema Web de Gestión para Pymes

## 1. Acceso al sistema

1. Abrir `http://localhost:3000/login.html`.
2. En la primera ejecución, crear el administrador inicial con nombre, correo y contraseña de al menos 10 caracteres.
3. En los siguientes accesos, ingresar correo y contraseña.
4. Para salir, utilizar **Cerrar sesión**. La sesión se invalida en el servidor.

## 2. Roles

**Administrador:** administra productos, consulta reportes, crea/desactiva usuarios desde el módulo **Usuarios**, configura el IVA y puede acceder a todos los módulos.

**Vendedor:** consulta productos, registra ventas, administra clientes y crea/gestiona sus propios pedidos. No puede administrar usuarios, modificar el catálogo ni consultar reportes globales.

Los permisos se verifican en el backend. Ocultar un enlace en pantalla no reemplaza los controles de seguridad de la API.

## 3. Ventas

1. Abrir el módulo **Ventas**.
2. Opcionalmente seleccionar un cliente; si no se selecciona, la operación se registra como consumidor final/sin cliente asociado.
3. Seleccionar producto y cantidad, y presionar **Agregar**.
4. Seleccionar efectivo, tarjeta o transferencia.
5. Revisar subtotal, IVA y total.
6. Presionar **Registrar venta**.

El sistema usa el precio almacenado en la base de datos, valida el stock y descuenta las unidades dentro de una transacción. Si no hay stock suficiente, no registra una venta parcial.

## 4. Productos e inventario

El Administrador puede crear, editar y dar de baja productos. Cada producto contiene SKU, nombre, categoría, precio, stock y stock mínimo. Se muestra una alerta si el stock actual es menor o igual al mínimo.

La eliminación es lógica: el producto se marca como inactivo y deja de aparecer en las búsquedas habituales. Sus datos no se borran físicamente, para preservar el historial.

## 5. Clientes

Desde **Clientes** se pueden registrar y buscar personas por nombre, DNI, CUIT o correo. Los datos disponibles incluyen nombre, apellido, documento, correo y teléfono. Administrador y Vendedor pueden crear y modificar clientes; la baja lógica está reservada al Administrador.

## 6. Pedidos

1. Abrir **Pedidos** y seleccionar un cliente.
2. Agregar uno o más productos y cantidades.
3. Crear el pedido. Su estado inicial es **Pendiente** y todavía no descuenta stock.
4. Al confirmar el pedido, el sistema comprueba y descuenta stock una única vez.
5. Los estados disponibles son Pendiente, Confirmado, En preparación, Completado y Cancelado.
6. Al cancelar un pedido cuyo stock ya fue descontado, el sistema restituye esas unidades una sola vez. Solo el Administrador puede cancelar pedidos confirmados o en preparación.

## 7. Reportes

El módulo **Reportes** es exclusivo del Administrador. Permite filtrar ventas por fecha inicial y final, ver operaciones, subtotal, IVA, total vendido, distribución por método de pago, productos más vendidos e inventario con alertas. En la sección Configuración de IVA puede cambiar la tasa y definir si los precios ingresados ya incluyen el impuesto.

## 8. IVA

El sistema inicia con una tasa configurable del 21%. Por defecto, se considera que el precio de lista es neto y el IVA se agrega. El Administrador puede cambiar la tasa y elegir si el precio ya incluye IVA desde la configuración, mediante la API de configuración. Cada venta/pedido guarda la tasa aplicada para conservar el historial.

Este cálculo es una herramienta interna de gestión y no reemplaza un sistema de facturación electrónica ni determina por sí solo el tratamiento fiscal aplicable a cada producto.

## 9. Mensajes y errores frecuentes

- **Stock insuficiente:** reducir la cantidad o reponer existencias.
- **No tenés permisos:** la operación está reservada a otro rol.
- **Sesión vencida:** volver a iniciar sesión.
- **Registro duplicado:** comprobar SKU, DNI o CUIT.
- **Fecha inválida:** ingresar fechas reales en formato año-mes-día.
