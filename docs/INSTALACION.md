# Instalación y puesta en marcha — Tienda Pyme

## Requisitos

- Node.js 22 o superior.
- npm 10 o superior (se instala junto con Node.js).
- Windows, macOS o Linux.

El sistema utiliza SQLite mediante `better-sqlite3`; no hace falta instalar ni administrar un servidor MySQL/SQLite externo.

## 1. Obtener el proyecto

```bash
git clone https://github.com/Francoaltamira/tienda-pyme.git
cd tienda-pyme
```

Si se recibió el proyecto como ZIP, descomprimirlo y abrir una terminal en la carpeta que contiene `package.json`.

## 2. Instalar dependencias

```bash
npm install
```

La primera instalación descarga `bcryptjs` y actualiza el archivo `package-lock.json` con la dependencia agregada en esta versión. Usar `npm install` (no `npm ci`) en la primera actualización para sincronizar el lockfile.

## 3. Configurar variables de entorno

Copiar `.env.example` con el nombre `.env` y completar al menos `JWT_SECRET` con una cadena aleatoria de 32 caracteres o más.

En Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

En macOS/Linux:

```bash
cp .env.example .env
```

Para crear automáticamente el administrador inicial, completar `ADMIN_NAME`, `ADMIN_EMAIL` y `ADMIN_PASSWORD`. La contraseña debe tener al menos 10 caracteres. Si no se completan esas tres variables, la pantalla de acceso permitirá crear el primer administrador una sola vez.

**No subir `.env` a GitHub.** El archivo `.gitignore` ya excluye este archivo y los archivos de base de datos.

## 4. Iniciar el sistema

```bash
npm start
```

Abrir en el navegador: <http://localhost:3000/login.html>

La primera ejecución crea automáticamente un respaldo en `backups/` antes de migrar una base existente. Luego aplica migraciones aditivas sobre `tienda.db`: crea tablas para clientes, pedidos, configuración, movimientos de stock y revocación de tokens, y agrega columnas nuevas a ventas y detalles. No elimina tablas ni filas existentes.

Para usar otra base de datos, cambiar `DB_PATH` en `.env`. Antes de cualquier migración sobre datos importantes, realizar una copia del archivo `.db` y cerrar el servidor.

## 5. Pruebas

```bash
npm test
npm run test:unit
npm run test:integracion
```

Las pruebas de aceptación manuales están documentadas en `tests/acceptance/README.md`. No considerar una prueba aprobada hasta ejecutarla y registrar su resultado.

## 6. Solución de problemas

- **`JWT_SECRET` no configurado:** revisar el archivo `.env`; debe tener al menos 32 caracteres.
- **Error instalando `better-sqlite3`:** instalar una versión LTS reciente de Node.js y volver a ejecutar `npm install`. En algunas instalaciones de Windows puede ser necesario instalar las herramientas de compilación de Visual Studio C++.
- **No recuerdo la contraseña:** solicitar al administrador que cree otra cuenta administrativa. No editar manualmente `password_hash`.
- **Puerto ocupado:** cambiar `PORT` en `.env`, por ejemplo a `3001`.
- **No aparece un producto:** comprobar que esté activo y que el usuario tenga sesión iniciada.

## 7. Respaldo de datos

Detener el servidor y copiar `tienda.db` a una ubicación segura. Si el modo WAL está activo, detener la aplicación antes de copiar para asegurar que se incorporaron todos los cambios. Nunca borrar `tienda.db-wal` o `tienda.db-shm` mientras la aplicación está ejecutándose.
