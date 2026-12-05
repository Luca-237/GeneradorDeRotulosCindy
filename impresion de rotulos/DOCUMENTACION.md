# Generador de rótulos de envío — Documentación técnica

Herramienta web para imprimir los rótulos de envío de Cindy Mayorista / Bag Store SRL. Reemplaza al Google Sheet donde se duplicaba una pestaña por cliente. El rótulo impreso es **idéntico** al del Sheet.

- **Creado:** 22/10/2026 (Luca Morales, con Claude).
- **Sheet original de referencia:** `https://docs.google.com/spreadsheets/d/1UoVHMevDD_kCXOUCV1O878EZRnzG2rYsuXg4FkNsd9A` (pestaña "Hoja 1" = plantilla).
- **Impresora:** Zebra **GK420t** (térmica, 203 dpi), etiqueta 10 × 6,5 cm que sale acostada. Configuración definitiva en [CONFIGURAR-ZEBRA-GK420t.md](CONFIGURAR-ZEBRA-GK420t.md); historial de pruebas en [IMPRIMIR-EN-ZEBRA.md](IMPRIMIR-EN-ZEBRA.md).
- **Puesta en marcha de la base:** [SUPABASE-SETUP.md](SUPABASE-SETUP.md). **Publicación en un subdominio:** [GUIA-DESPLIEGUE.md](GUIA-DESPLIEGUE.md).

---

## 1. Arquitectura

```
Navegador (HTML + CSS + JS, sin compilar)
  │  clave pública (anon/publishable) + sesión del usuario
  ▼
Supabase
  ├─ Auth ............ login con email y contraseña
  ├─ Postgres + RLS .. clientes, transportes, config, perfiles (rol)
  └─ Edge Function ... admin-usuarios (crear / roles / desactivar / contraseñas)
                       usa la clave service_role, que nunca llega al navegador
```

- **No hay servidor propio.** El front es estático: se puede abrir con doble clic (`abrir-rotulos.bat`) o publicar en cualquier hosting (Ferozo).
- **La seguridad está en la base:** las reglas RLS deciden qué puede leer o escribir cada usuario. Aunque alguien modifique el JavaScript en su navegador, la base rechaza lo que su rol no permite.
- **Roles:**
  - **operador:** imprime, busca, crea y edita clientes, agrega transportes.
  - **superadmin:** lo mismo, y además administra usuarios (crearlos, darles superadmin, desactivarlos, cambiar contraseñas), importa y exporta clientes, borra y cambia el remitente compartido.
- **Siempre queda al menos un superadmin activo:** lo garantiza un trigger en la base.
- **Se necesita internet** para usar la herramienta: los datos están en Supabase.

---

## 2. Archivos

```
impresion de rotulos/
├─ index.html                 Estructura de las pantallas. Sin estilos ni lógica.
├─ img/travelblue-logo.png    Logo de Travel Blue (copia de vault: proyectos/adjuntos/marcas/travel-blue).
├─ abrir-rotulos.bat          Abre index.html en Chrome/Edge.
├─ css/
│  ├─ app.css                 Estilos de la interfaz (identidad Cindy).
│  └─ impresion.css           Qué se imprime (solo los rótulos).
├─ js/
│  ├─ config.js               URL y clave PÚBLICA de Supabase.  ← completar
│  ├─ utils.js                Utilidades sin lógica de negocio ($, esc, norm, toast…).
│  ├─ rotulo.js               LÓGICA: dibujo del rótulo en SVG (geometría del Sheet).
│  ├─ respaldo.js             Reintentos, copia local y aviso "sin conexión" (ver 8 sexies).
│  ├─ api.js                  DATOS: única parte que habla con Supabase (con copia y cola de cambios).
│  ├─ vistas/                 PANTALLA: cada archivo maneja una parte de la interfaz.
│  │  ├─ acceso.js            Pantallas de login/carga/config y barra del usuario.
│  │  ├─ rotulos.js           Envío, medida, remitente, vista previa e impresión.
│  │  ├─ clientes.js          Buscador, alta/edición, importar/exportar.
│  │  ├─ transportes.js       Desplegable y "Agregar otro transporte…".
│  │  └─ usuarios.js          Panel de usuarios (superadmin).
│  └─ main.js                 Arranque: conecta todo y decide qué pantalla mostrar.
├─ supabase/
│  ├─ migrations/20261022000000_esquema_inicial.sql   Tablas, RLS, triggers, datos base.
│  ├─ migrations/20261022010000_ajustar_permisos.sql  Quita permisos por defecto innecesarios.
│  ├─ migrations/20261022020000_cuentas_nuevas_desactivadas.sql  Cuentas nuevas nacen inactivas.
│  ├─ migrations/20261026000000_rotulo_travelblue.sql  Config de Travel Blue solo para superadmin.
│  ├─ primer-superadmin.sql   Convierte al primer usuario en superadmin.
│  ├─ crear-superadmin-luca.sql  Crea el superadmin "Luca" en un paso (se pega la contraseña).
│  ├─ functions/admin-usuarios/index.ts               Edge Function (Deno/TypeScript).
│  └─ config.toml             Config de la función (solo si se usa la CLI).
├─ datos-privados/            DATOS PERSONALES. No se sube a GitHub ni al hosting.
│  └─ clientes-iniciales.json Los 38 clientes del Sheet, para importar una vez.
├─ .gitignore
├─ DOCUMENTACION.md / SUPABASE-SETUP.md / GUIA-DESPLIEGUE.md
├─ CONFIGURAR-ZEBRA-GK420t.md (guía definitiva) / IMPRIMIR-EN-ZEBRA.md (historial)
```

### Reglas de la separación
- **`rotulo.js` no conoce la pantalla ni la base:** recibe datos y devuelve SVG. Si se quiere usar el rótulo en otro lado (por ejemplo, el panel de bagsstore), se copia solo este archivo (más `utils.js`).
- **`api.js` es el único que habla con Supabase.** Si el back cambia, se reescribe este archivo y las vistas quedan igual.
- **Las vistas no hablan entre ellas por variables globales sueltas:** cada una expone unas pocas funciones en `window.Rotulos` (por ejemplo `R.vistaRotulos.render()`).
- **Por qué no se usan módulos ES (`import`/`export`):** al abrir `index.html` con doble clic (`file://`), Chrome bloquea los módulos ES. Con `<script>` comunes y el espacio de nombres `window.Rotulos` funciona igual con doble clic y publicado.
- **Versión de los archivos (`?v=`):** cada CSS/JS se carga como `js/api.js?v=20261022.3`. **Al cambiar cualquier CSS o JS, subir ese número en todas las líneas de `index.html`.** Si no, el navegador puede seguir usando la versión vieja guardada en caché (ya pasó: el menú Usuarios mostraba un mensaje de una versión anterior).
- **Orden de carga** (en `index.html`): librería de Supabase → `config` → `utils` → `rotulo` → `api` → vistas → `main`. Cada archivo usa solo lo que se cargó antes.

---

## 3. El rótulo (la parte que no hay que romper) — `js/rotulo.js`

El rótulo se dibuja como **SVG** con `R.rotulo.svg(datos, n, total)`. Al ser vectorial se ve idéntico a cualquier tamaño.

### Geometría
Medidas en "píxeles del Sheet al 100%", tomadas de los anchos de columna, las uniones de celdas y el alto real de las filas de la pestaña "Hoja 1".

- **Lienzo:** `W = 883`, `H = 558` → **proporción 1,582 : 1** (`RATIO`).
- **Marco:** 2 px gris `#595959` y 2 px blanco por dentro.
- **Franja negra del transporte:** `x 4–94`, `y 4–554` (celda C3:C19).
- **Separador horizontal gris** `#bfbfbf`: `y 381–392` (fila 12, D:M).
- **Separadores verticales grises:** columna I `x 594–606` y L `x 732–740`, filas 13–19.

### Textos
| Texto | Posición (x, línea base y) | Fuente | Tamaño Sheet → SVG |
|---|---|---|---|
| Transporte (vertical, de abajo hacia arriba) | centrado en la franja negra | Arial bold, blanco | 32 pt → 42,7 |
| PARA | 97, 30 | Calibri | 18 pt → 24 |
| NOMBRE / DIRECCION / CIUDAD / PROVINCIA / CP | 97; y = 73, 115, 157, 199, 241 | Arial **bold itálica** | 24 pt → 32 |
| DNI/CUIT / TEL / EMAIL | 97; y = 283, 325, 368 | Arial bold | 24 pt → 32 |
| Remitente (4 líneas, centradas) | 344; y = 441 + 28·i | Arial bold | 18 pt → 24 |
| BULTO N° | 609, 416 | Calibri bold | 18 pt → 24 |
| Número de bulto | 669 (centrado), 537 | Arial bold | **77 pt → 102,7** |
| TOTAL DE / BULTOS | 743; y = 416 / 445 | Calibri bold | 18 pt → 24 |
| Total de bultos | 809,5 (centrado), 539 | Arial bold | **80 pt → 106,7** |

Conversión: **px = pt × 4/3**, así se mantienen las proporciones del Sheet.

- **Textos que no entran:** cada `<text>` tiene `data-max` (ancho de su celda). `ajustarTextos()` achica la letra lo justo para que entre.
- **`parseSolo("3, 7-9", total)`:** interpreta "Reimprimir solo".
- **Remitente por defecto:** `REMITENTE_DEFAULT`, que solo se usa si la base no tiene uno. El real está en la tabla `config`, clave `remitente`, y lo cambia un superadmin con **"Guardar para todos"**.

---

## 4. Base de datos (Supabase) — `supabase/migrations/…sql`

| Tabla | Columnas principales | Quién lee | Quién escribe |
|---|---|---|---|
| `perfiles` | `id` (= usuario de Auth), `email`, `nombre`, `rol` (`superadmin`/`operador`), `activo` | cada uno el suyo; superadmin todos | solo la Edge Function |
| `clientes` | `nombre`, `direccion`, `ciudad`, `provincia`, `cp`, `dni`, `tel`, `email`, `transporte`, `creado_por/en`, `actualizado_por/en` | usuarios activos | crear/editar: activos; borrar: superadmin |
| `transportes` | `nombre` (único), `orden`, `activo` | usuarios activos | agregar: activos; editar/borrar: superadmin |
| `config` | `clave`, `valor` (jsonb): `remitente` (Cindy) y `remitente_travelblue` | usuarios activos; las claves que contienen `travelblue` **solo superadmin** | superadmin |

Funciones y triggers:
- `es_superadmin()` / `es_usuario_activo()`: las usan las reglas RLS.
- `crear_perfil_nuevo_usuario()`: al crear un usuario en Auth le crea su perfil como `operador` y **desactivado**. Lo activan la Edge Function, al crear desde la app, o `primer-superadmin.sql`. Así, una cuenta creada por fuera de la app (registro público o panel) no ve nada hasta que un superadmin la active.
- `proteger_ultimo_superadmin()`: impide quitar o desactivar el último superadmin activo.
- `marcar_actualizacion()`: completa `actualizado_en` y `actualizado_por` (auditoría básica: se sabe quién tocó cada cliente por última vez).

**Cambios en la base:** crear un archivo **nuevo** en `supabase/migrations/` con fecha en el nombre (por ejemplo `20261105000000_agregar_campo_x.sql`) y correrlo en el SQL Editor. No editar el inicial una vez corrido.

---

## 5. Edge Function `admin-usuarios` — `supabase/functions/admin-usuarios/index.ts`

> Publicada en este proyecto con el nombre **`dynamic-processor`**. La app la llama por el nombre que diga `funcionUsuarios` en `js/config.js`.

En cada pedido:
1. Valida el token de sesión de quien llama.
2. Verifica en `perfiles` que sea **superadmin activo** (si no, responde 403).
3. Ejecuta `body.accion`:

| Acción | Datos | Qué hace |
|---|---|---|
| `listar` | — | Perfiles + último ingreso |
| `crear` | `email`, `password` (≥ 8), `nombre`, `rol` | Crea el usuario ya confirmado y le asigna el rol. Si falla el perfil, borra el usuario |
| `cambiar_rol` | `id`, `rol` | La base impide dejar sin superadmins |
| `desactivar` / `activar` | `id` | Marca el perfil y además bloquea o desbloquea el login en Auth. No permite desactivarse a sí mismo |
| `resetear_password` | `id`, `password` | Cambia la contraseña |
| `editar_nombre` | `id`, `nombre` | — |

Los errores vuelven como `{ error: "mensaje en castellano" }`.

---

## 6. Front: qué hace cada vista

- **`acceso.js`:** muestra una de cuatro pantallas (`pantalla-config`, `pantalla-carga`, `pantalla-login`, `app`). Pinta nombre y rol, y muestra u oculta los elementos marcados con `data-solo-superadmin`. Ojo: ocultarlos es solo comodidad visual; la seguridad real es la de la base.
- **`main.js`:** sin configuración muestra `pantalla-config`. Con sesión guardada entra directo; si no, pide login. Al entrar verifica que el perfil esté activo y carga en paralelo transportes, remitente y clientes. Si la sesión se cierra (también desde otra pestaña), vuelve al login.
- **`clientes.js`:**
  - Trae todos los clientes a memoria (de a 1000) para buscar al instante mientras se escribe.
  - Al buscar, si la copia tiene más de 1 minuto, la vuelve a traer para ver lo que cargaron otros.
  - Guardar crea o actualiza en la base y avisa si hay duplicados (mismo DNI o nombre).
  - Al imprimir guarda solo un cliente nuevo, y si se modificó uno existente pregunta antes.
  - **Importar** (superadmin) acepta el `.json` de exportación o `clientes-iniciales.json`: actualiza los que coinciden por DNI/CUIT o nombre y crea el resto.
- **`transportes.js`:** desplegable desde la tabla `transportes`. "Agregar otro transporte…" lo guarda en la base y queda para todos.
- **`rotulos.js`:** igual que antes (medida, papel, `@page`, vista previa). La **medida y el papel** se recuerdan en cada computadora (`localStorage`, clave `rotulos.prefs`). El remitente viene de la base, se puede cambiar para una impresión y un superadmin lo guarda para todos.
- **`usuarios.js`:** tabla de usuarios con cambio de rol, activar/desactivar y nueva contraseña, más el formulario de alta. Pide confirmación antes de dar superadmin.

**Nombre de usuario en lugar de email:** Supabase Auth exige un email. Para que se pueda entrar como `Luca`, `R.util.aEmail()` convierte lo escrito en `luca@<dominioUsuarios>` (`js/config.js`, hoy `rotulos.cindymayorista.com.ar`). Si se escribe un email completo, se respeta. `aUsuario()` hace la conversión inversa para mostrarlo. El alta de usuarios en el panel funciona igual. **No cambiar `dominioUsuarios`** con usuarios ya creados.

**Corrección de escala de la impresora:** campo "1 cm impreso mide (mm)" (`ajuste-cm`, default 10). En modo etiqueta, `k = 10 / mm`: la `@page`, las hojas (`--wp`/`--hp`) y el corrimiento (`--dxp`/`--dyp`) se mandan ×k, para compensar diferencias chicas de escala. **No corrige un papel equivocado en el driver:** Chrome encaja la hoja en el papel del driver (comprobado el 23/10: con 7,5 cargado salió igual de chico, porque el driver tenía 3" × 2"). Default y recomendado: 10. La vista previa en pantalla no cambia. Se guarda en `rotulos.prefs.v2` → `ajuste.cm`.

**Giro del rótulo:** `ajuste-giro` (`no` por defecto desde el 23/10/2026 / `der` / `izq`); la GK420t saca la etiqueta con los 10 cm a lo ancho del cabezal, así que con el driver en 100 × 65 y Vertical no hace falta girar (los giros quedan como recurso). Las preferencias guardadas con versión de ajuste < 3 vuelven a `no`. **Hoja de prueba:** `R.rotulo.svgPrueba(anchoCm, altoCm)` dibuja reglas en cm, la esquina y una flecha de arriba, con el tamaño de la página enviada; se imprime con "Imprimir hoja de prueba" y la vista vuelve sola con `afterprint`. Con giro, la `@page` es alto × ancho (6,5 × 10 cm) y en la impresión `.hoja > .giro` se rota 90° (`css/impresion.css`, clases `girar-der`/`girar-izq` en `<body>`); en pantalla no se gira. Motivo: en la Zebra de Cindy la etiqueta avanza por el lado corto (prueba real 22/10/2026).

**Ajuste de impresión (Zebra):** cada rótulo va dentro de una `.hoja` del tamaño exacto de la etiqueta. Adentro, el SVG se escala y mueve con `--esc`, `--dx` y `--dy`, desde los campos "Tamaño (%)" y "Mover (mm)". La **intensidad** (`normal`/`reforzada`/`maxima`) agrega a cada texto un trazo del mismo color (`R.rotulo.TRAZO`: 0 / 1,2 / 2,2 unidades del lienzo). Se guarda en `rotulos.prefs.v2` → `ajuste`. Default: 100%, sin corrimiento, Reforzada. Detalle de uso en IMPRIMIR-EN-ZEBRA.md.

**Medida por defecto:** "Etiqueta 10 × 6,5 cm" (valor `10x6.5` del selector). La hoja mide exactamente eso; el rótulo conserva su proporción (1,582) y queda centrado, con 10 × 6,32 cm y 0,9 mm libres arriba y abajo. Los presets con un solo número (`15`, `20`, `27.7`) fijan el ancho y calculan el alto. Las preferencias se guardan en `rotulos.prefs.v2`.

**Sesión:** Supabase la guarda en el navegador (`localStorage`, clave `rotulos.sesion`) y la renueva sola. "Salir" la borra.

---

## 7. Interfaz (identidad Cindy) — `css/app.css`

- Colores del manual: naranja `#e84e1b`, negro, blanco (variables en `:root`).
- Tipografías: Lora (títulos) y Jost (interfaz), desde Google Fonts.
- Encabezado con el **isotipo** (círculo naranja con "C"). No se reconstruye el logo "CINDY" porque el manual prohíbe otra tipografía.
- Íconos SVG (Lucide). **Nunca emojis como íconos.**
- El rótulo no usa nada de este CSS.

---

## 8. Cómo probar después de un cambio

1. Abrir con `abrir-rotulos.bat` (o recargar con F5).
2. Ingresar como superadmin. Buscar un cliente, poner **Total de bultos = 3** → tienen que aparecer 1/3, 2/3, 3/3.
3. Cambiar un dato → aparece "cambios sin guardar" → **Guardar cambios del cliente** → recargar la página y ver que el cambio sigue ahí (quedó en la base).
4. Probar "Reimprimir solo" con `2`, cambiar medida y papel, y abrir la vista previa de impresión (Ctrl+P) con escala 100%.
5. Ingresar con un **operador**: no tiene que ver Usuarios, Importar, Exportar ni "Guardar para todos".
6. Errores de código: F12 → **Console**. Errores de la función: Supabase → Edge Functions → `admin-usuarios` → **Logs**.

---

## 8 bis. Tipo de rótulo: Cindy Mayorista / Travel Blue (26/10/2026)

- **Quién lo ve:** el selector **"Tipo de rótulo"** (sección Envío) tiene `data-solo-superadmin`. Para un operador, `disenoActual()` en `js/vistas/rotulos.js` siempre devuelve `"cindy"`, aunque alguien fuerce el selector desde la página.
- **Seguridad en la base:** el remitente de Travel Blue está en `config` con la clave `remitente_travelblue`. La política `config_select` solo deja leer claves que contienen `travelblue` a un superadmin (migración `20261026000000_rotulo_travelblue.sql`). `main.js` solo pide esa clave si el perfil es superadmin.
- **Diseño** (`R.rotulo.svg(..., { diseno: "travelblue" })`): misma grilla, franja, campos y cajas que el de Cindy. Cambia el bloque del remitente:
  - 4 líneas de 16 unidades, con línea base en `410 + 19,5·i`, centradas en x = 344. Las que empiezan con "(" van sin negrita.
  - Debajo, el logo `img/travelblue-logo.png` en `x 235, y 477, 219 × 75`.
  - Medidas tomadas de la plantilla de Travel Blue (captura del Sheet, 26/10/2026).
- **Remitente por defecto:** `R.rotulo.REMITENTE_TRAVELBLUE_DEFAULT`:
  - BAG STORE S.R.L CUIT:30-71455926-1
  - TEL: 3534 06-2150
  - EMAIL: INFO@TRAVELBLUE.COM.AR
  - (CON ENTREGA EN DOMICILIO)
- **Remitente por tipo:** cada tipo guarda el suyo. "Guardar para todos" guarda el remitente del tipo elegido.
- **Clientes y transportes:** son los mismos para los dos tipos. En la plantilla de Travel Blue el transporte aparece como "ENTREGA"; si hace falta ese texto exacto, agregarlo con "Agregar otro transporte…".
- El tipo elegido **no se recuerda** entre sesiones: siempre arranca en Cindy, para no imprimir uno de Travel Blue por error.
- La vista previa agrega "· Travel Blue" al título cuando corresponde.

## 8 ter. Pestaña Remitos (25/11/2026)

Reemplaza la planilla "Imprimir remito NUEVO" (Excel con una pestaña por modelo: a CBA, a clientes "X,R", a proveedores, a sucursal). Esa planilla no dibujaba el formulario: solo ponía los datos en celdas que caían sobre los renglones del talonario "R" impreso por Impregraf (A4, margen izquierdo 0, superior 1,9 cm, Calibri 11 negrita). **Greisy imprime sobre esas hojas preimpresas**, así que la pestaña hace lo mismo que el Excel: en papel salen **solo los datos**. En la vista previa se dibuja además el talonario en gris (sin sellos ni publicidades), como guía para editar y mover los datos; ese dibujo no se imprime (`.remito .formulario { display:none }` en `@media print`).

- **Archivos:** `js/remito.js` (dibujo SVG de 210 × 297 mm, 1 unidad = 1 mm, sin pantalla), `js/vistas/remitos.js` (formulario, pestañas Rótulos | Remitos, impresión) y `css/remito.css` (pantalla e impresión). No se tocaron `css/app.css`, `css/impresion.css`, `js/rotulo.js` ni `js/vistas/rotulos.js`.
- **Pestañas:** `index.html` separa el panel en `#seccion-rotulos` y `#seccion-remitos`; la vista previa en `#hojas` (rótulos) y `#remito-vista`. `body.vista-remitos` marca la pestaña activa, que se recuerda en el navegador (`rotulos.vista`). "Facturación y despacho" sigue apareciendo solo si `fac_rol()` devuelve un rol.
- **Impresión:** `<style id="page-style-remito">` (va después de `#page-style`) pone `@page { size: A4 portrait; margin: 0 }` mientras la pestaña Remitos está abierta. En el cuadro de impresión: A4, márgenes Ninguno, escala 100 %.
- **Datos:** clientes y transportes de la misma base (`R.vistaClientes.buscar/lista`, `R.vistaTransportes.lista`). Lo editado vale solo para ese remito; el botón "Guardar…" actualiza la ficha (o crea el cliente). La condición de IVA y los ingresos brutos **no están en la tabla `clientes`**: el IVA se recuerda por cliente en el navegador (`remitos.iva.v1`); con DNI sugiere Consumidor Final.
- **Medidas:** salen de la foto del remito 0104-00001285 (hoja entera, unos 4,3 px por mm), en la constante `B` de `js/remito.js`.
  - Márgenes: 7,8 mm a la izquierda, 8 mm a la derecha, 9 mm arriba y 8,8 mm abajo.
  - Recuadros: encabezado 9 a 49,7 mm, cliente 51,3 a 76,8, fila de factura 78,7 a 85,8, barra de columnas 88,2 a 91,2.
  - Cuerpo: de 92,1 mm hasta 226,8 a la izquierda y 245,9 a la derecha. Abajo a la izquierda se corta en diagonal, donde va el valor declarado.
  - Columnas en 20,2, 154,5 y 178,6 mm.
  - Recuadros de abajo: 248,7 a 270,8 mm. Pie de imprenta: 272,9 a 288,2.
  - Controlado superponiendo la foto con transparencia sobre el dibujo.
- **Cuerpo:** arriba van los bultos ("3 · BULTOS CERRADOS", opcional "( TRES )") y el detalle (`2; CARTERA 13270` = cantidad 2), desde 106,7 mm cada 5,3. El transporte y las leyendas van desde 188,2 mm, como en la foto. Si el detalle llega hasta ahí, ese bloque baja solo. Avisa si algo pasa el borde de abajo del cuerpo.
- **Mover datos:** cada dato es un `<g data-campo="...">` con `translate(x y)` en mm (los nombres están en `R.remito.CAMPOS`).
  - En la vista previa se arrastran con el mouse (pointer events, `getScreenCTM` para pasar de px a mm). Al elegir uno, las flechas lo mueven de a 0,5 mm (con Shift, de a 2 mm) y Esc lo suelta.
  - Botones: "Este dato a su lugar" y "Todos los datos a su lugar".
  - Las posiciones se guardan por computadora (`remitos.posiciones.v1`). Un superadmin puede "Guardar posiciones para todos" en `config.remito_posiciones`; esas se usan en las PCs que nunca movieron nada. No hizo falta migración: `config` ya deja leer a todos y escribir al superadmin.
  - Los rectángulos de ayuda (`.zona`) no se imprimen.
- **Vista previa:** el mismo SVG que se imprime, con el talonario en gris (opacidad .38). "Ajustar a la pantalla" lo achica a la columna; "Tamaño real (100 %)" lo muestra a 210 mm.
- **Número de remito y C.A.I.:** vienen en la hoja preimpresa, así que la pestaña no los pide ni los controla. (Hubo una versión con número y avisos del C.A.I., para hoja en blanco; se sacó el 25/11/2026.)
- **Avisos:** valor declarado inválido, contenido que pasa el borde del cuerpo, falta el nombre.
- **Corregir impresora → / ↓ (mm):** si en papel todos los datos caen corridos, se corrigen acá. Se aplica **solo al imprimir** (variables `--rm-dx/--rm-dy` sobre `.remito .datos`; dentro del SVG 1px de CSS = 1 mm), así la vista previa sigue mostrando dónde cae cada dato en el talonario. Se guarda por computadora (`remitos.prefs.v1`).
- **Datos fijos del formulario** (dirección, CUIT, imprenta, C.A.I., rango): `R.remito.FORMULARIO` en `js/remito.js`. Cuando cambie el C.A.I. o el talonario, se actualizan ahí.
- **Probado (25/11/2026)** con una base falsa en el navegador: búsqueda y elección de cliente, edición y guardado de la ficha, avisos, modo solo datos, 375 px sin scroll horizontal. PDF con Chrome sin ventana: una sola hoja A4 igual a la foto del remito 0104-00001285. Rótulos impresos antes y después: mismo contenido. Segunda vuelta (márgenes y encabezados medidos en la foto, datos que se arrastran): arrastre, flechas, "a su lugar" y PDF de 1 hoja con un dato corrido y sin las marcas de ayuda. Tercera vuelta (hoja preimpresa): PDF de 1 hoja A4 con solo los datos y la corrección de impresora aplicada; en pantalla el talonario en gris y sin corrección. Versión `?v=20261125.7`.

## 8 quater. Sucursales: Córdoba (Indarte) con su rótulo y su remito (26/11/2026)

Cada usuario pertenece a una sucursal y la página usa el rótulo, el remitente y el remito de esa sucursal. Córdoba reemplaza su planilla `ENVIOS.xlsx` (pestaña DATOS + ROTULO + REMITO R; impresora láser Samsung M2020, hoja A4).

- **Base** (migración `20261126200000_sucursal_rotulos.sql`, va después de las de Facturación):
  - `perfiles.sucursal` (`central` por defecto). La primera vez copia lo tildado en Facturación: quien tiene **solo** Córdoba queda en Córdoba.
  - `sucursales_rotulos()`: clave y nombre de las sucursales activas (`fac_sucursales`), para cualquier usuario activo.
  - `mi_sucursal()`: la del usuario logueado.
  - `asignar_sucursal(perfil, sucursal)`: solo superadmin; rechaza sucursales que no existen.
  - Lo propio de cada sucursal va en `config`: `remitente` / `remitente_cordoba` y `remito_posiciones` / `remito_posiciones_cordoba`. Sin tabla nueva.
  - **Sin la migración** la página funciona igual que antes: todos quedan en Casa Central.
- **Front:**
  - `js/sucursales.js`: `R.sucursal`, con la tabla `CONFIG` por sucursal: tipo de rótulo (`zebra` o `a4doble`), remito (`villamaria` o `cordoba`) y claves de config. Una sucursal que no esté en `CONFIG` usa lo de Central.
  - Barra "Sucursal" debajo del usuario. El operador ve la suya, fija. El superadmin tiene un selector para imprimir como otra sucursal; no se recuerda, siempre arranca en la suya.
  - **Usuarios:** debajo del rol hay un selector de sucursal por persona.
- **Rótulo A4 de Córdoba** (`js/rotulo-a4.js`; no toca `js/rotulo.js`):
  - 2 rótulos iguales por hoja A4 (uno por bulto) con línea de corte, copia de la pestaña ROTULO.
  - Medidas en mm sacadas de los anchos de columna y altos de fila, con sus márgenes: izquierda 6,35 mm y arriba 19 mm.
  - Contenido: franja oscura con el transporte en vertical; PARA con nombre, dirección, localidad (más el CP si lo tiene), provincia, CUIT/DNI y teléfono; DE con el remitente; **ORDEN**, un campo nuevo que solo aparece en Córdoba; **CANT. DE BULTOS DE ESTE ENVÍO**.
  - En Córdoba se ocultan "Medida", el ajuste de la Zebra y el tipo Travel Blue. Aparece "Hoja", con "Corregir impresora" (`a4-x/a4-y`): se aplica solo al imprimir y se guarda por PC.
  - Impresión: `@page A4, margen 0`, con `body.modo-a4doble` (`css/sucursales.css`).
- **Remito de Córdoba** (`js/remito.js`, modelo `cordoba`):
  - Usa el **mismo talonario "R" que Villa María** (confirmado por Luca el 26/11/2026). Los datos van en los mismos lugares y con el mismo formulario.
  - Solo cambia el encabezado de la empresa en la guía gris (`EMPRESA_CORDOBA`): "Rivera Indarte 280 / Córdoba / Tel.: 351 3923638", como en la planilla de Córdoba. En papel no sale, porque viene preimpreso.
  - Las posiciones se guardan aparte por sucursal, porque es otra impresora: por PC en `remitos.posiciones.cordoba.v1` y para todos en `config.remito_posiciones_cordoba`.
  - Una primera versión con las posiciones de la pestaña REMITO R de la planilla se descartó el mismo día.
- **Probado (26/11/2026):**
  - Base falsa en el navegador: entrada como Córdoba; cambio de sucursal del superadmin (rótulo, remitente, pestañas y campos del remito); "Guardar para todos" en `remitente` y `remitente_cordoba`; selector de sucursal en Usuarios; 375 px sin scroll horizontal.
  - PDF con Chrome sin ventana: rótulo de Córdoba con 3 bultos, 2 hojas A4 (2 + 1 rótulos); remito de Córdoba en 1 hoja con solo los datos; rótulo de Central sin cambios (3 etiquetas de 10 × 6,5).
  - Migración probada en PGlite: corre dos veces, Córdoba-only queda en Córdoba, `asignar_sucursal` rechaza a un operador y una sucursal inexistente.
  - Remito de Córdoba sobre el talonario de Villa María: PDF de 1 hoja con los datos en los mismos lugares; en pantalla, encabezado con Rivera Indarte 280.
  - Versión `?v=20261126.2`.

## 8 quinquies. Remito Travel Blue (26/11/2026)

- **Quién lo ve:** selector "Tipo de remito" (Cindy Mayorista / Travel Blue) arriba de la pestaña Remitos, `data-solo-superadmin`. Es igual que el rótulo de Travel Blue: no se recuerda y siempre arranca en Cindy. También vuelve a Cindy al cambiar de sucursal.
- **Talonario:** es el mismo formulario de Impregraf que el de Cindy. En la foto, los textos impresos ("Fecha:", "Señor/es:", "Cond. de venta:") caen a menos de 1 mm.
  - Cambia el encabezado: logo `img/travelblue-logo.png` y "de Bag Store S.R.L.".
  - Cambia la imprenta (`IMPRENTA_TRAVELBLUE`): Esteban Barrio, C.A.I. 52051216973996 con vencimiento 03/02/2027, punto de venta 0201, del 1 al 150, impreso en 02/2026.
  - Todo eso es solo la guía gris; en papel salen los datos.
- **Posiciones por defecto** (`datosTravelBlue`, `TB` en `js/remito.js`): medidas en la foto del remito 0201-00000083 (MOMO SHOP SRL, 20/10/2026). La foto tiene unos 5,4 px por mm; se pasó a mm usando los bordes de los recuadros como referencia, lo que corrige la perspectiva.

  | Dato | Posición |
  |---|---|
  | Fecha | 150,5 / 36,2 |
  | Nombre / domicilio / "LOCALIDAD, PROVINCIA." | x 27,9; y 62,5 / 67,1 / 71,6 |
  | "CP:" y "TEL:" | x 85,3, valor en 93,4; y 62,5 / 67,1 |
  | IVA / CUIT | x 158,4; y 62,1 / 66,7, alineados a la izquierda |
  | "N° DE FACTURA: …" | 27,9 / 83,2 |
  | Cuerpo | cantidad hasta 40,9 y "BULTOS" en 44,3, desde y 96,3, cada 5,3 |
  | Leyendas | x 60,5 desde y 183,1, cada 4,4 |
  | Valor declarado | "Valor Declarado:" 27,4, "$" 61,4, importe 71,7, y 223,9 |
  | Transporte (solo el nombre) | 43,6 / 247,8, entre el cuerpo y el pie |

  - Las leyendas que empiezan con "(" salen finas y más chicas, como "(Con envio a domicilio)".
  - Recuadro de abajo: los mismos lugares que en el de Cindy.
- **Campos:** con Travel Blue aparece **Teléfono** (`rm-tel`, sale de la ficha y se guarda con "Guardar") y se oculta "Escribir TRANSPORTE". Se agregaron dos leyendas rápidas: "(Con envío a domicilio)" y "Pago en origen".
- **Mover datos:** igual que en los otros remitos.
  - Por PC: `remitos.posiciones.travelblue.v1`.
  - Para todos: `config.remito_posiciones_travelblue`, que la base solo deja leer a un superadmin porque la clave contiene "travelblue".
- **Probado (26/11/2026):**
  - En el navegador: elegir cliente (trae el teléfono), mover un dato con las flechas (se guarda aparte del de Cindy), volver a Cindy (sin logo ni teléfono).
  - PDF con Chrome sin ventana: 1 hoja A4 con solo los datos, en la disposición de la foto.
  - Versión `?v=20261126.3`.

## 8 sexies. Funciona sin base y sin internet (01/12/2026)

Motivo: el 01/12 hubo ~3 minutos de errores 522 en la entrada de Supabase (la base estaba bien) y la página se trababa en el login. Se descartó un respaldo en MongoDB (necesita servidor propio, duplicar login/permisos y sincronizar dos bases). Todo se resolvió dentro de la página:

1. **Reintentos** (`js/respaldo.js`, `R.respaldo.fetch`, se le pasa a Supabase con `global.fetch`): un pedido que falla por conexión (sin red, 52x, 503, 504) se repite 2 veces (0,8 s y 2,5 s). Las escrituras solo se repiten si el servidor no llegó a recibirlas (521/522/523/525/526/530), para no duplicar. Cada pedido se corta a los 12 s.
2. **Copia en el navegador** (`localStorage`, claves `rotulos.respaldo.v1.copia.*`): cada lectura buena (clientes, transportes, config: remitentes y posiciones, perfil, sucursal, acceso a Facturación) se guarda. Sin conexión se usa la copia. Perfil, sucursal, acceso a Facturación y remitente Travel Blue van separados por usuario. Una lista de clientes vacía no pisa una copia con datos (señal de sesión caída). Con la base marcada como caída se usa la copia directo, sin esperar.
3. **Cola de cambios** (`rotulos.respaldo.v1.cola`): guardar cliente (alta, cambios, baja), agregar transporte y "guardar para todos" (remitente, posiciones del remito) sin conexión quedan en la PC y se suben solos en orden cuando vuelve (revisión cada 20 s, al volver internet o con "Reintentar"). Un cliente creado sin conexión tiene id `local-…` hasta subirse (`rotulos.respaldo.v1.ids` guarda a qué id real pasó). Al subir un alta, si ya existe un cliente con ese nombre (y mismo DNI), se actualiza ese en vez de duplicar. Lo que la base rechace por otro motivo se descarta y se avisa.
4. **Entrar sin conexión:** si la PC tenía la sesión abierta (login propio o cuenta Cindy) se entra con la copia del perfil. Sin conexión no se puede comprobar una contraseña nueva, y una PC sin copia avisa que hay que esperar. Si Clerk no responde, entra con la última cuenta Cindy de esa PC (se olvida al salir o si Clerk responde sin sesión).
5. **Sucursal:** si no se puede saber (sin conexión y sin copia) queda Casa Central pero con aviso en rojo; ya no cambia a Central en silencio.
6. **La página sin internet** (`sw.js`, service worker): guarda HTML, CSS, JS, el logo de Travel Blue, supabase-js y los scripts de Clerk. Siempre intenta primero la red (cada despliegue se ve enseguida) y usa lo guardado solo si la red o el hosting fallan. Borra las versiones viejas de cada archivo. `.htaccess` le pone `no-cache` a `sw.js`. El `<script>` de supabase-js lleva `crossorigin="anonymous"` para poder guardarlo.
7. **Aviso:** barra arriba del panel (`#respaldo-bar`): "Sin conexión con la base…" con la fecha de la copia y los cambios por subir, y botón Reintentar. Al salir con cambios sin subir, pide confirmación (no se pierden: se suben en el próximo ingreso con conexión).

Lo único que necesita conexión: entrar con una contraseña nueva, la administración de usuarios (Edge Function) y ver cambios hechos desde otra PC mientras no haya conexión. Si dos PC cambian el mismo cliente sin conexión, queda el último que se sube.

Probado el 01/12/2026 con una base simulada que se cae a voluntad (los pedidos pasan por el fetch real con reintentos): entrar sin base (< 1 s con la copia), alta y edición de cliente sin base (se juntan en un solo cambio), edición de cliente existente, remitente "para todos" sin base, subida automática a los 20 s y con Reintentar (id local → real), sucursal sin copia (aviso), PC sin copia (mensaje en el login), contraseña sin conexión (mensaje), salir con cambios pendientes (confirmación), y la página abriendo con el servidor apagado (service worker). Versión `?v=20261201.1`.

## 8 septies. Remito X: hoja en blanco, se imprime completo (01/12/2026)

El remito X no tiene hoja preimpresa. Se imprime **entero** (formulario y datos) en una hoja A4 en blanco. Ejemplo: la hoja "Remito a clientes Nuevo X" de la planilla "Imprimir remito NUEVO". Esa hoja tampoco dibuja el formulario (no tiene bordes ni imágenes); solo ubica los datos.

- **Selector "Comprobante"** (arriba de la pestaña, para todos): "Remito R · hoja preimpresa" o "Remito X · hoja en blanco". Se recuerda en cada computadora (`remitos.prefs.v1` → `letra`).
- **Dibujo** (`R.remito.svg(d, { x: true })`): el mismo talonario del R de la sucursal (o de Travel Blue), con estos cambios:
  - Letra **X** en el recuadro negro, sin "CÓDIGO N°".
  - La leyenda **"DOCUMENTO NO VÁLIDO COMO FACTURA"** arriba del número.
  - **Sin** el pie de imprenta ni el C.A.I. (no es comprobante fiscal).
  - **Sin datos de la empresa** (02/12/2026, pedido de Luca: el X es en negro). No lleva "de Bag Store S.R.L.", dirección, teléfono, email, "IVA RESPONSABLE INSCRIPTO" ni la línea de CUIT, ingresos brutos e inicio de actividad. Queda solo "CINDY", sin "MAYORISTA", en letra sans negrita (Arial Black) y no en la serif del R, centrado en el recuadro; el de Travel Blue queda con su logo. Los rótulos del recuadro del cliente (Cond. IVA, CUIT, I. Brutos) siguen, porque son datos del cliente. Versión `?v=20261202.3`.
  - El SVG lleva la clase `remito-x`. En `css/remito.css`, `.remito.remito-x .formulario` se imprime y se ve sin gris. "Corregir impresora" mueve formulario y datos juntos.
- **Datos como en la hoja X de la planilla** (`paraX()` en `js/remito.js`):
  - Fecha grande al lado de "Fecha:", partida ("25 / 11 / 2026", 14 pt).
  - El transporte va en "Empresa de Transporte" (abajo) y no en el cuerpo, salvo que se escriba otra empresa a mano. En Travel Blue el transporte queda donde ya iba.
  - Al pasar a X se marca "Cantidad también en letras" ("1 · ( UN ) BULTO CERRADO"), como la planilla; se puede desmarcar.
  - **Número opcional** ("Número (opcional)", solo en X): numeración interna, texto libre. No se controla.
- **Posiciones:** el X guarda las suyas aparte de las del R.
  - Por PC: `remitos.posiciones.x.v1`, `remitos.posiciones.cordoba.x.v1`, `remitos.posiciones.travelblue.x.v1`.
  - Para todos: `remito_posiciones_x`, `remito_posiciones_cordoba_x`, `remito_posiciones_travelblue_x`. La última solo la lee un superadmin, porque contiene "travelblue".
- **Probado** con una base falsa, en el navegador y con PDF de Chrome sin ventana:
  - X: una hoja A4 con formulario y datos.
  - R: sigue imprimiendo solo los datos.
  - Al cambiar de R a X, cada uno conserva sus posiciones.
  - El Travel Blue X no se probó: el usuario de prueba es operador.
  - Versión `?v=20261201.3`.

## 8 octies. Hojas por remito (01/12/2026, cambiado el 05/12/2026)

- **Remito R de Cindy** (hoja preimpresa, Villa María y Córdoba): salen **3 hojas** (original, duplicado y triplicado). Hay que cargar las 3 preimpresas en ese orden.
- **Travel Blue** (R y X) y **remito X**: sale **1 hoja**.
- Es una regla fija (`copias()` en `js/vistas/remitos.js`): ya no hay campo "Hojas por remito".
- Al imprimir, `imprimir()` clona la hoja (`.remito-hoja.copia`, oculta en pantalla). En papel sale una por página (`break-after:page`, salvo la última) y las copias se borran con `afterprint`.
- **Probado (05/12/2026)** con el botón real, con `window.print` anulado: Cindy R 3 hojas, Cindy X 1, Travel Blue R 1, Travel Blue X 1. PDF de Chrome sin ventana: R en 3 páginas A4 y X en 1. Versión `?v=20261205.1`.

## 9. Limitaciones y próximos pasos

- **Remitente de Travel Blue:** hecho el 26/10/2026 (ver 8 bis). La variante vieja con "CANT. DE BULTOS DE ESTE ENVIO" no se implementó: la plantilla nueva dice "TOTAL DE BULTOS".
- **Borrar clientes:** la base lo permite al superadmin, pero todavía no hay botón en la pantalla.
- **Integración con bagsstore:** si en algún momento se prefiere la base MySQL de bagsstore en lugar de Supabase, alcanza con reescribir `js/api.js`.
- **Hasta 500 bultos por tanda** (`max` del input `#total` y `render()`).
