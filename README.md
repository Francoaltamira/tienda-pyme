# Trabajo Final — Sistema Web de Gestión para Pymes

**Materia:** Taller de proyectos 2  
**Carrera:** [Tecnicatura en It]  
**Nombre del Informe:** Evaluación e Implementación del Ciclo de Vida del Desarrollo de Software (SDLC)  
**Fecha de Entrega:** [24/11/2026]  

---

### 1. Datos del Integrante
* **Nombre y Apellido:** Franco Altamira  
* **DNI:** [46475246]  
* **Email:** [f.a2005.e.p@gmail.com]  
* **Modalidad:** Proyecto realizado de forma individual (1 integrante).  
* **Repositorio Oficial:** https://github.com/Francoaltamira/tienda-pyme  

---

### 2. Descripción General del Sistema
Sistema Web de Gestión de Pedidos, Inventario y Clientes diseñado para automatizar el control de stock y el registro de ventas de comercios locales. El sistema cubre el 100% del ciclo de vida del software (SDLC) [1].

---

### 3. Estrategia de Implementación (Conversión de Sistema)
Para la puesta en marcha del software en la Pyme se seleccionó la **Estrategia de Estudio Piloto** [3]. El sistema se instalará inicialmente en la caja principal del comercio durante un periodo de prueba de 14 días para evaluar su desempeño antes de reemplazar definitivamente la gestión manual [3].

---

### 4. Evaluación y Plan de Pruebas Realizadas
* **Pruebas de Unidad:** Verificación aislada del cálculo atómico de precios históricos y subtotales [4].
* **Pruebas de Sistema:** Evaluación del comportamiento integrado entre el servidor Node.js/Express, las vistas web y la base de datos SQLite en una sola transacción [5].
* **Pruebas de Aceptación (UAT):** Verificación con datos reales de la interfaz del Punto de Venta (`ventas.html`) y las alertas visuales de stock bajo en la gestión de catálogo (`productos.html`) [6].

---

### 5. Plan de Mantenimiento Continuo
De acuerdo con las mejores prácticas del SDLC, se contemplan tres tipos de mantenimiento [7, 8]:
* **Corrección de errores (20%):** Depuración de posibles fallos menores detectados en producción [7].
* **Adaptación a cambios (20%):** Ajustes ante eventuales normativas fiscales o cambios tecnológicos [8].
* **Mejoras y optimización (60%):** Desarrollo futuro del módulo de autenticación de usuarios con cifrado de contraseñas (bcrypt) y roles [8].

---

### 6. Instrucciones de Instalación y Ejecución
1. Clonar el repositorio:
   ```bash
   git clone https://github.com/Francoaltamira/tienda-pyme
Ingresar a la carpeta e instalar dependencias:
cd tienda-pyme
npm install express better-sqlite3
Ejecutar el servidor:
node server.js
Acceder en el navegador a:
Punto de Venta: http://localhost:3000/ventas.html
Gestión de Productos: http://localhost:3000/productos.html

---

#### **Paso 2: Subir la actualización a GitHub**
Abre tu terminal dentro de la carpeta `tienda` y ejecuta estos 3 comandos:

```bash
git add README.md
git commit -m "docs: entrega final modulo 4 - evaluacion e implementacion"
git push