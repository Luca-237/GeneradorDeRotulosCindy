// =====================================================================
//  Arranque: conecta las vistas, verifica la sesión y carga los datos.
// =====================================================================
(function (R) {
  const { toast } = R.util;
  const A = R.vistaAcceso;
  let adentro = false;

  // Después de un login válido (o de una sesión guardada)
  async function entrar() {
    A.mostrar("pantalla-carga");
    let perfil;
    try { perfil = await R.api.auth.miPerfil(); }
    catch (e) {
      A.mostrarCindy(); A.mostrar("pantalla-login");
      return A.errorLogin(e.sinConexion
        ? "No hay conexión con la base y esta PC todavía no tiene una copia guardada de tu usuario. Probá de nuevo en un rato."
        : e.message);
    }

    if (!perfil || !perfil.activo) {
      const cindy = R.api.auth.via() === "clerk";
      // Cuenta Cindy sin habilitar acá pero con sesión del login propio: usar esa
      if (cindy && await R.api.auth.sesion({ ignorarClerk: true })) return entrar();
      // La cuenta Cindy no se cierra: le sirve en las otras apps
      if (!cindy) await R.api.auth.salir();
      A.mostrarCindy();
      A.mostrar("pantalla-login");
      return A.errorLogin(cindy
        ? "Tu cuenta Cindy todavía no está habilitada en rótulos. Hablá con un superadmin o entrá con tu usuario de rótulos."
        : "Tu usuario no está habilitado. Hablá con un superadmin.");
    }
    adentro = true;
    R.estado.perfil = perfil;
    A.mostrarUsuario(perfil);
    mostrarPestanas();

    // Sucursal del usuario (decide rótulo, remitente y remito). Sin la migración: Central.
    // Sin conexión y sin copia: Central, pero con aviso para revisar antes de imprimir.
    try { await R.sucursal.cargar(); } catch (e) { R.sucursal.sinDatos(); }

    await cargarDatos();

    A.mostrar("app");
    // Abre la última pestaña usada (Rótulos o Remitos) y la dibuja
    R.vistaRemitos.restaurarVista();
    // Cambios que quedaron guardados sin conexión (de esta sesión o de una anterior)
    if (R.api.pendientes()) R.api.sincronizar().catch(() => {});
  }

  // Transportes, remitentes y clientes (de la base o, sin conexión, de la copia).
  // Lo que falle no frena al resto: queda el valor por defecto.
  async function cargarDatos() {
    const esSuper = R.estado.perfil.rol === "superadmin";
    const errores = [];
    const seguro = p => Promise.resolve(p).catch(e => { errores.push(e); return null; });
    // Remitente de cada sucursal (config "remitente", "remitente_cordoba"...)
    const claves = [...new Set(Object.values(R.sucursal.CONFIG).map(c => c.remitente))];
    const [transportes, remitenteTB, ...porSucursal] = await Promise.all([
      seguro(R.api.transportes.listar()),
      // Travel Blue: solo superadmin (la base igual se lo niega a un operador)
      esSuper ? seguro(R.api.config.obtener("remitente_travelblue")) : null,
      ...claves.map(k => seguro(R.api.config.obtener(k))),
      R.vistaClientes.recargar(),
    ]);
    if (transportes) R.vistaTransportes.cargar(transportes);
    const remitentes = {};
    claves.forEach((k, i) => { remitentes[k] = porSucursal[i]; });
    remitentes.remitente_travelblue = remitenteTB;
    R.vistaRotulos.setRemitentes(remitentes);
    if (errores.length) toast(errores[0].sinConexion
      ? "Sin conexión con la base y sin copia guardada de algunos datos: se usan los valores por defecto."
      : errores[0].message, "error", 6000);
  }

  // Volvió la conexión o se subieron cambios guardados sin conexión: traer lo último
  async function refrescar() {
    if (!adentro) return;
    try { await R.sucursal.cargar(); } catch (e) { /* sigue la que había */ }
    try {
      R.vistaTransportes.cargar(await R.api.transportes.listar());
      await R.vistaClientes.recargar();
    } catch (e) { /* sin conexión otra vez */ }
  }

  // Pestaña "Facturación y despacho": solo para quien tiene acceso allá (no frena la entrada a rótulos).
  // Rótulos y Remitos se ven siempre.
  async function mostrarPestanas() {
    const c = window.ROTULOS_CONFIG || {};
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    const url = (local && c.facturacionUrlLocal) || c.facturacionUrl;
    const fac = document.getElementById("ir-facturacion");
    fac.hidden = true;
    if (!url) return;
    try {
      if (!(await R.api.auth.facRol())) return;
      fac.href = url;
      fac.hidden = false;
    } catch (e) { /* sin acceso o sin conexión: rótulos sigue igual */ }
  }

  async function entrarConCindy() {
    if (await R.api.auth.sesion()) await entrar();
  }

  async function arrancar() {
    R.estado = { perfil: null };
    R.util.iniciarTema();
    if (!R.api.configurado()) return A.mostrar("pantalla-config");

    try { R.api.iniciar(); }
    catch (e) { A.mostrar("pantalla-login"); return A.errorLogin(e.message); }

    R.respaldo.iniciar();
    R.sucursal.iniciar();
    R.vistaRotulos.iniciar();
    R.vistaTransportes.iniciar();
    R.vistaClientes.iniciar();
    R.vistaUsuarios.iniciar();
    R.vistaRemitos.iniciar();
    A.iniciar({ alIngresar: entrar, alIngresarCindy: entrarConCindy });

    // Cuenta Cindy: si no está configurada o no carga, sigue solo el login propio
    await R.clerk.cargar();
    A.mostrarCindy();
    // Clerk respondió sin sesión: ya no se puede entrar con la cuenta Cindy guardada
    if (R.clerk.hayClerk() && !R.clerk.conSesion()) R.respaldo.olvidarCindy();

    // Se perdió y volvió la conexión con la base
    R.respaldo.alCambiar(evento => {
      if (evento !== "volvio" || !adentro) return;
      if (R.api.pendientes()) R.api.sincronizar().catch(() => {});
      else refrescar();
    });
    R.api.alSubir(({ subidos, rechazados }) => {
      if (rechazados.length) toast(`No se pudieron subir ${rechazados.length} cambio(s) guardados sin conexión. ${rechazados.join(" · ")}`, "error", 12000);
      else if (subidos) toast(subidos === 1 ? "Se subió el cambio guardado sin conexión." : `Se subieron ${subidos} cambios guardados sin conexión.`);
      refrescar();
    });

    // Si la sesión se cierra o vence (en esta pestaña o en otra), volver al login
    R.api.auth.alCambiar(evento => {
      if (evento === "SIGNED_OUT" && R.api.auth.via() === "propio") { adentro = false; A.mostrar("pantalla-login"); }
    });
    R.clerk.alCambiar(({ session }) => {
      A.mostrarCindy();
      if (!session) R.respaldo.olvidarCindy();
      if (R.api.auth.via() === "clerk" && !session && adentro) { // se cerró desde otra app
        adentro = false;
        R.vistaClientes.limpiar();
        A.mostrar("pantalla-login");
      }
    });

    if (await R.api.auth.sesion()) await entrar();
    else A.mostrar("pantalla-login");
  }

  // Archivos de la página guardados en el navegador: abre aunque no haya internet (sw.js)
  if ("serviceWorker" in navigator && (location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) {
    navigator.serviceWorker.register("sw.js").catch(e => console.warn("Sin copia de la página para trabajar sin internet:", e));
  }

  // Sin internet las fuentes de Google no cargan: no esperarlas más de 3 s
  const fuentes = document.fonts ? Promise.race([document.fonts.ready, new Promise(ok => setTimeout(ok, 3000))]) : Promise.resolve();
  fuentes.then(arrancar);
})(window.Rotulos);
