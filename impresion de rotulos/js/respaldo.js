// =====================================================================
//  Respaldo local: la página sigue funcionando aunque se caiga la base
//  (Supabase) o internet.
//   1) Reintentos: un pedido a la base que falla por conexión (sin red,
//      522, 503...) se vuelve a probar solo un par de veces.
//   2) Copia: lo último que se trajo de la base (clientes, transportes,
//      remitentes, posiciones, perfil, sucursal) queda guardado en este
//      navegador y se usa mientras no haya conexión.
//   3) Cola: lo que se guarda sin conexión queda en esta PC y se sube solo
//      cuando vuelve (la cola la maneja js/api.js).
//  Arriba del panel se ve un aviso mientras se trabaja con la copia.
//  Los archivos de la página los guarda sw.js (abre aunque no haya internet).
// =====================================================================
(function (R) {
  const PREFIJO = "rotulos.respaldo.v1.";
  const ESPERAS_MS = [800, 2500];   // entre intento e intento
  const LIMITE_MS = 12000;          // un pedido que tarda más se corta
  const REVISAR_MS = 20000;         // sin conexión o con cambios pendientes: cada cuánto se prueba
  // Cloudflare no llegó al servidor: el pedido no se procesó y reintentarlo es seguro
  const SIN_LLEGAR = [521, 522, 523, 525, 526, 530];
  // Servidor caído o colgado: se reintenta solo si el pedido es de lectura
  const CAIDO = [408, 500, 502, 503, 504, 520, 524, 527];
  const TEXTO_PENDIENTE = "Sin conexión con la base: quedó guardado en esta PC y se sube solo cuando vuelva la conexión.";

  // ---------- Guardado en el navegador ----------
  function leer(clave) {
    try { const t = localStorage.getItem(PREFIJO + clave); return t ? JSON.parse(t) : null; }
    catch (e) { return null; }
  }
  function escribir(clave, valor) {
    try { localStorage.setItem(PREFIJO + clave, JSON.stringify(valor)); return true; }
    catch (e) { console.warn("Respaldo: no se pudo guardar", clave, e); return false; }
  }
  function borrar(clave) { try { localStorage.removeItem(PREFIJO + clave); } catch (e) {} }

  // Copia de lo que vino de la base: { datos, en }
  const guardarCopia = (clave, datos) => escribir("copia." + clave, { datos, en: Date.now() });
  const copia = clave => { const c = leer("copia." + clave); return c && "datos" in c ? c : null; };

  // ---------- Estado de la conexión ----------
  let enLinea = null;          // null = todavía no se sabe
  let copiaDesde = null;       // la copia más vieja que se está mostrando
  let pendientes = 0;          // cambios en cola (lo informa api.js)
  let subiendo = false;
  const oyentes = [];

  const esFallaConexion = e => !!e && (e.sinConexion === true ||
    /Failed to fetch|NetworkError|Load failed|fetch failed|sin conexi[oó]n con la base/i.test(String(e.message || e.error_description || e)));

  function marcar(ok) {
    const antes = enLinea;
    enLinea = ok;
    if (ok) copiaDesde = null;
    pintar();
    if (antes === false && ok) oyentes.forEach(f => f("volvio"));
    if (!ok) programar();
  }

  function usandoCopia(en) {
    copiaDesde = copiaDesde ? Math.min(copiaDesde, en) : en;
    if (enLinea !== false) marcar(false); else pintar();
  }

  function setPendientes(n, { subiendo: s = subiendo } = {}) {
    pendientes = n; subiendo = s;
    pintar();
    if (n) programar();
  }

  // ---------- fetch con reintentos (lo usa la librería de Supabase) ----------
  const esperar = ms => new Promise(ok => setTimeout(ok, ms));

  async function fetchConRespaldo(url, opciones = {}) {
    const metodo = String(opciones.method || "GET").toUpperCase();
    const texto = String(url && url.url ? url.url : url);
    // Lecturas (y consultas rpc / login): reintentar no cambia nada en la base
    const lectura = metodo === "GET" || metodo === "HEAD" || /\/rest\/v1\/rpc\/|\/auth\/v1\/token/.test(texto);
    for (let intento = 0; ; intento++) {
      const ctrl = new AbortController(), externo = opciones.signal;
      if (externo) {
        if (externo.aborted) ctrl.abort();
        else externo.addEventListener("abort", () => ctrl.abort(), { once: true });
      }
      const corte = setTimeout(() => ctrl.abort(), LIMITE_MS);
      let resp = null;
      try { resp = await fetch(url, { ...opciones, signal: ctrl.signal }); }
      catch (e) { if (externo && externo.aborted) throw e; }
      finally { clearTimeout(corte); }

      const caido = resp && (SIN_LLEGAR.includes(resp.status) || CAIDO.includes(resp.status));
      if (resp && !caido) { marcar(true); return resp; }
      // Una escritura sin respuesta o con el servidor colgado puede haberse hecho: no se repite
      const repetir = lectura || (resp && SIN_LLEGAR.includes(resp.status));
      // Ya se sabía que la base estaba caída: un solo intento (la revisión de fondo sigue probando)
      if (repetir && intento < ESPERAS_MS.length && navigator.onLine !== false && enLinea !== false) {
        await esperar(ESPERAS_MS[intento]);
        continue;
      }
      marcar(false);
      throw new TypeError("Failed to fetch (sin conexión con la base" + (resp ? ", respondió " + resp.status : "") + ")");
    }
  }

  // ---------- Revisión periódica: subir la cola o ver si volvió la base ----------
  let timer = null;
  function programar() {
    if (timer) return;
    timer = setTimeout(async () => { timer = null; await revisar(); }, REVISAR_MS);
  }
  async function revisar() {
    if (!R.api || !R.api.auth.via()) return;
    try {
      if (pendientes) await R.api.sincronizar();
      else if (enLinea === false) await R.api.probar();
    } catch (e) { /* sigue sin conexión */ }
    if (enLinea === false || pendientes) programar();
  }

  // ---------- Aviso en pantalla ----------
  const svg = c => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${c}</svg>`;
  const ICONO_NUBE = svg(`<path d="m2 2 20 20"/><path d="M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-.193"/><path d="M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07"/>`);
  const ICONO_SUBIR = svg(`<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>`);

  const fecha = ms => new Date(ms).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const cambios = n => `${n} cambio${n === 1 ? "" : "s"}`;

  function pintar() {
    const bar = document.getElementById("respaldo-bar");
    if (!bar) return;
    const sinBase = enLinea === false;
    bar.hidden = !sinBase && !pendientes;
    if (bar.hidden) return;
    bar.classList.toggle("sin-base", sinBase);
    let txt;
    if (sinBase) {
      txt = "Sin conexión con la base. La página sigue funcionando con la copia guardada en esta PC" +
        (copiaDesde ? ` (del ${fecha(copiaDesde)})` : "") + ".";
      if (pendientes) txt += ` ${cambios(pendientes)} esperando para subirse.`;
    } else {
      txt = subiendo ? `Subiendo ${cambios(pendientes)} guardados sin conexión…` : `${cambios(pendientes)} guardados en esta PC, por subirse.`;
    }
    bar.querySelector(".respaldo-ico").innerHTML = sinBase ? ICONO_NUBE : ICONO_SUBIR;
    bar.querySelector(".respaldo-txt").textContent = txt;
    bar.querySelector("button").hidden = subiendo;
  }

  function iniciar() {
    const bar = document.getElementById("respaldo-bar");
    if (bar) bar.querySelector("button").addEventListener("click", async () => {
      // Entró con la cuenta Cindy sin que Clerk respondiera: hace falta recargar para volver a pedirle sesión
      if (R.api.auth.via() === "clerk" && !R.clerk.hayClerk()) return location.reload();
      bar.querySelector(".respaldo-txt").textContent = "Probando la conexión…";
      clearTimeout(timer); timer = null;
      await revisar();
      pintar();
      if (enLinea === false) R.util.toast("Todavía no hay conexión con la base. Se sigue probando solo.", "error");
    });
    window.addEventListener("online", () => { clearTimeout(timer); timer = null; revisar(); });
    pintar();
  }

  // Última cuenta Cindy que entró en esta PC: permite entrar con la copia si Clerk no responde
  const recordarCindy = id => { if (id) escribir("cindy", { id }); };
  const cindyGuardada = () => (leer("cindy") || {}).id || null;
  const olvidarCindy = () => borrar("cindy");

  R.respaldo = {
    TEXTO_PENDIENTE, leer, escribir, borrar, guardarCopia, copia, usandoCopia,
    esFallaConexion, fetch: fetchConRespaldo, setPendientes, iniciar, revisar,
    enLinea: () => enLinea, alCambiar: f => oyentes.push(f),
    recordarCindy, cindyGuardada, olvidarCindy,
  };
})(window.Rotulos);
