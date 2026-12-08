# Estudio Horas

Prototipo para cargar horas de un estudio contable y compararlas con la facturación mensual de cada cliente. Es un sitio estático: HTML, CSS y JavaScript, sin compilación y sin servidor. Pensado para GitHub Pages en una ruta como `https://nanoross.github.io/estudio-horas/`. Los archivos se referencian con rutas relativas para que funcionen bajo ese subdirectorio.

Los datos viven en el navegador (localStorage). No hay usuarios reales: un selector indica quién está cargando.

## Cómo usarlo

1. Publicá el contenido del repositorio en GitHub Pages (raíz del sitio) o abrí `index.html` con un servidor local:

   ```bash
   python3 -m http.server
   ```

2. Entrá como **Mariana López** (socia, administra) para ver el tablero, los reportes y la configuración. Si elegís a alguien del equipo, solo podés cargar sus horas.
3. El mes de trabajo arranca en **noviembre 2026**, un mes de ejemplo ya cerrado, con clientes en verde, amarillo y rojo. Diciembre 2026 tiene la carga parcial del mes en curso.
4. Los datos de ejemplo son ficticios (estudio Rossi & Asociados). El cartel lo dice. Cualquier cambio queda solo en ese navegador.

## Pantallas

- **Tablero de comando.** Cada cliente en verde, amarillo o rojo según el total del mes. Cuatro puntitos muestran Laboral, Impuestos, Sociedades y Auditoría; se pueden abrir para ver el detalle.
- **Carga de horas.** Fecha, persona, cliente, tarea y duración de a 15 minutos.
- **Reporte mensual.** Por departamento: facturado, horas, consumido (horas × valor hora de la categoría), diferencia, porcentaje y semáforo, más la fila de total. Abajo queda el corte por categoría y, aparte, trabajos especiales y reintegros.
- **Categorías y valor hora.** La tarifa se edita acá, por categoría.
- **Personal, clientes, departamentos y tareas.**
- **Datos.** Exportar e importar JSON, exportar CSV y volver al ejemplo.

## Reglas de negocio

El valor hora pertenece a la categoría, no a la persona. Las categorías son Junior, Semi Senior, Senior, Gerente y Socio. Cada persona elige una y hereda la tarifa vigente. En Personal no hay un campo de tarifa: la columna «Valor hora heredado» solo muestra el de la categoría.

Los departamentos son cuatro y no se agregan otros: **Laboral, Impuestos, Sociedades y Auditoría**. La facturación del mes se carga en cada uno. El total del cliente es la suma. El consumo de un departamento es la suma de sus horas facturables por el valor hora de la categoría de quien las trabajó. El semáforo del cliente y el de cada departamento usan los mismos umbrales.

No entran en esa cuenta:

- **No facturable.** Tareas administrativas, sin cliente.
- **Trabajos especiales** y **reintegros.** Se imputan a un cliente porque se facturan aparte, y quedan fuera del control general.

El semáforo, configurable en el tablero, sale así de fábrica:

- Verde si el consumo es hasta el 90 % de lo facturado.
- Amarillo por encima del 90 % y hasta el 100 %.
- Rojo si pasa el 100 %, o si hay consumo y no hay facturación cargada.

La fracción mínima es 15 minutos.

En este prototipo el valor hora vigente de la categoría se aplica también a las horas ya cargadas. Sirve para ver enseguida el efecto de cambiar una tarifa. Un cierre contable real debería guardar la vigencia de cada tarifa.

## Respaldo

En **Datos** se puede exportar el JSON completo, importar otro y bajar las horas a CSV (separador `;`, decimal con coma, para Excel en Argentina). El reporte y el tablero también exportan CSV. Imprimir el reporte usa una hoja limpia, sin el menú.

«Restablecer datos de ejemplo» borra lo de este navegador y vuelve a cargar el juego ficticio.

Si un JSON importado trae un valor hora pegado a una persona, se ignora.

Si una facturación no indica departamento (el formato anterior, un solo importe por mes), se reparte en cuatro partes iguales entre Laboral, Impuestos, Sociedades y Auditoría. Los centavos que sobran quedan en Auditoría, así el total no cambia. Si ese mes ya trae importes por departamento, el importe suelto no se suma de nuevo. Las tareas que estaban en Sueldos pasan a Laboral y las de Contabilidad, a Auditoría.

## Plan de migración

Hoy la aplicación es de una sola persona frente a una sola computadora: el navegador es la base de datos. El paso siguiente es una aplicación de escritorio multiusuario, con servidor y actualización en vivo, como pidió el estudio.

La puerta de entrada ya está aislada en `js/storage.js`. Las pantallas no leen `localStorage` ni calculan el semáforo por su cuenta. Piden el estado, guardan por funciones y arman tablero y reporte con `buildDashboard` y `buildClientReport`.

Ese módulo puede reemplazarse por un cliente HTTP que respete el mismo contrato:

- `getState()` / `exportData()` devuelven el documento versión 1: categorías (con `rate`), personas (sin tarifa: `id`, `name`, `categoryId`, `admin`, `active`), clientes, los cuatro departamentos, tareas, facturación mensual por departamento (`sectorId` + `amount`), imputaciones y umbrales.
- Las escrituras son `saveCategory`, `savePerson`, `saveClient`, `setDepartmentBilling`, `saveSector` (solo renombra un departamento), `saveTask`, `saveEntry` y `deleteEntry`.
- `savePerson` rechaza cualquier campo de tarifa. `saveEntry` exige minutos múltiplos de 15 y separa los códigos especiales.
- La sesión (`getSession` / `setSession`) es solo «quién está cargando» y el mes de trabajo. No forma parte del respaldo.

Al pasar al servidor conviene agregar, sin rehacer las pantallas:

- usuarios y permisos de verdad, en lugar del selector;
- vigencia del valor hora por fecha, para que un mes cerrado no se mueva;
- sincronización en tiempo real para que el socio vea la carga del equipo;
- identidad de cada imputación y auditoría.

Los códigos `normal`, `no_facturable`, `trabajos_especiales` y `reintegros` están en `TASK_KINDS`, en el mismo archivo. El consumo solo suma `normal`.

## Pruebas

```bash
node --test test/calc.test.mjs
```

Ahí se fijan los totales de noviembre, la exclusión de trabajos especiales y reintegros, los bordes de 90 % y 100 %, y que ninguna persona tenga tarifa propia.
