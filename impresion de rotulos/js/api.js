
(function (R) {
  const CAMPOS_CLIENTE = ["nombre", "direccion", "ciudad", "provincia", "cp", "dni", "tel", "email", "transporte"];
  const Rs = R.respaldo;
  // Dos conexiones a la misma base, una por tipo de login:
  //   sbPropio -> usuario y contraseña de rótulos (Auth de Supabase)
  //   sbClerk  -> cuenta Cindy (token de Clerk; ahí supabase.auth no se usa)
  // Las dos pasan por R.respaldo.fetch (reintentos y aviso de "sin conexión").
  let sbPropio = null, sbClerk = null, sb = null;
  let via = null;   // "clerk" | "propio" | null
  let ident = null; // id del usuario (de Clerk o de Supabase): separa la copia de cada uno

  function configurado() {
    const c = window.ROTULOS_CONFIG || {};
    return /^https:\/\/\S+$/.test(c.supabaseUrl || "") && (c.supabaseKey || "").length > 20;
  }

  function iniciar() {
    if (!window.supabase || !window.supabase.createClient) {
      throw new Error("No se pudo cargar la librería de Supabase. Revisá la conexión a internet.");
    }
    const c = window.ROTULOS_CONFIG;
    const url = c.supabaseUrl.replace(/\/+$/, "");
    const global = { fetch: Rs.fetch };
    sbPropio = window.supabase.createClient(url, c.supabaseKey, {
      global, auth: { persistSession: true, autoRefreshToken: true, storageKey: "rotulos.sesion" },
    });
    // Sin token de Clerk (no respondió o no hay sesión) el pedido cuenta como "sin conexión":
    // así se usa la copia en vez de consultar la base como anónimo.
    sbClerk = window.supabase.createClient(url, c.supabaseKey, {
      global,
      accessToken: async () => {
        const t = await R.clerk.token().catch(() => null);
        if (!t) throw new TypeError("Failed to fetch (sin conexión con la base: la cuenta Cindy no respondió)");
        return t;
      },
    });
    sb = sbPropio;
  }

  function usar(v, id = null) { via = v; ident = v ? id : null; sb = v === "clerk" ? sbClerk : sbPropio; }

  // Sesión del login propio guardada por Supabase en este navegador (sirve sin conexión)
  function sesionPropiaGuardada() {
    try { const s = JSON.parse(localStorage.getItem("rotulos.sesion")); return (s && s.user && s.user.id) || null; }
    catch (e) { return null; }
  }

  // Errores de Supabase -> mensajes para el usuario
  function mensaje(error) {
    const m = (error && (error.message || error.error_description)) || String(error);
    if (/Invalid login credentials/i.test(m)) return "Usuario o contraseña incorrectos.";
    if (/banned/i.test(m)) return "Tu usuario está desactivado. Hablá con un superadmin.";
    if (/Email not confirmed/i.test(m)) return "El usuario todavía no está confirmado.";
    if (Rs.esFallaConexion(error)) return "No hay conexión con la base de datos.";
    if (/row-level security|permission denied/i.test(m)) return "No tenés permiso para hacer esto.";
    if (/JWT expired/i.test(m)) return "La sesión venció. Volvé a ingresar.";
    return m;
  }

  function falla(error) {
    const e = new Error(mensaje(error));
    e.sinConexion = Rs.esFallaConexion(error);
    e.code = error && error.code;
    return e;
  }

  function chequear({ data, error }) {
    if (error) throw falla(error);
    return data;
  }

  // Deja solo las columnas de la tabla, en mayúsculas
  function limpiarCliente(d) {
    const out = {};
    CAMPOS_CLIENTE.forEach(k => { if (d[k] !== undefined) out[k] = String(d[k] ?? "").trim().toUpperCase(); });
    return out;
  }

  // ---------- Copia local ----------
  // Datos de un usuario (perfil, sucursal, acceso a Facturación) van separados por usuario.
  const delUsuario = clave => `u.${ident || "anon"}.${clave}`;
  // Remitente de Travel Blue: solo lo ve un superadmin, así que también va por usuario
  const claveConfig = clave => (/travelblue/.test(clave) ? delUsuario("config." + clave) : "config." + clave);

  // Trae de la base y guarda la copia; sin conexión, devuelve la copia (si nunca se guardó, falla)
  async function conCopia(clave, deLaBase, { vacioSospechoso = false } = {}) {
    // Base ya marcada como caída: la copia directo, sin esperar (js/respaldo.js prueba solo cada 20 s)
    if (Rs.enLinea() === false) {
      const c = Rs.copia(clave);
      if (c) { Rs.usandoCopia(c.en); return c.datos; }
    }
    try {
      const datos = await deLaBase();
      // Una lista vacía cuando la copia tiene datos: casi seguro la sesión se cayó (la base
      // responde vacío a quien no está identificado). No se pisa la copia.
      if (vacioSospechoso && Array.isArray(datos) && !datos.length) {
        const c = Rs.copia(clave);
        if (c && Array.isArray(c.datos) && c.datos.length) return c.datos;
      }
      Rs.guardarCopia(clave, datos);
      return datos;
    } catch (e) {
      if (!Rs.esFallaConexion(e)) throw e;
      const c = Rs.copia(clave);
      if (!c) throw e;
      Rs.usandoCopia(c.en);
      return c.datos;
    }
  }

  // Lo que no es error de conexión se trata como "sin dato" (base sin esa migración, etc.)
  async function rpcOpcional(nombre, vacio) {
    const { data, error } = await sb.rpc(nombre);
    if (error) { if (Rs.esFallaConexion(error)) throw falla(error); return vacio; }
    return data || vacio;
  }

  // ---------- Cola de cambios hechos sin conexión ----------
  // { tipo, ref, datos, en }. tipo: cliente.crear | cliente.actualizar | cliente.eliminar |
  // transporte.agregar | config.guardar. Un cliente creado sin conexión tiene id "local-..."
  // hasta que se sube; ids guarda a qué id real pasó cada uno.
  let cola = Rs.leer("cola") || [];
  let ids = Rs.leer("ids") || {};
  const esLocal = id => typeof id === "string" && id.startsWith("local-");
  const resolverId = id => ids[id] || id;

  function guardarCola() {
    Rs.escribir("cola", cola);
    Rs.setPendientes(cola.length);
  }

  function filaConocida(id) {
    const crear = cola.find(o => o.tipo === "cliente.crear" && o.ref === id);
    if (crear) return { id, ...crear.datos };
    const c = Rs.copia("clientes");
    return (c && Array.isArray(c.datos) && c.datos.find(f => f.id === id)) || { id };
  }

  // Suma el cambio a la cola (juntándolo con otro pendiente del mismo dato) y devuelve
  // lo que hubiera devuelto la base, marcado con _pendiente.
  function encolar(tipo, ref, datos) {
    const en = Date.now();
    if (tipo === "cliente.crear") {
      ref = "local-" + en.toString(36) + Math.random().toString(36).slice(2, 7);
      cola.push({ tipo, ref, datos, en });
    } else if (tipo === "cliente.actualizar") {
      // (no se junta con uno que se está subiendo en este momento: ese ya salió con sus datos)
      const previo = cola.find(o => (o.tipo === "cliente.crear" || o.tipo === tipo) && o.ref === ref && !o.subiendo);
      if (previo) Object.assign(previo.datos, datos);
      else cola.push({ tipo, ref, datos, en });
    } else if (tipo === "cliente.eliminar") {
      const eraLocal = cola.some(o => o.tipo === "cliente.crear" && o.ref === ref && !o.subiendo);
      cola = cola.filter(o => o.subiendo || !(o.ref === ref && o.tipo.startsWith("cliente.")));
      if (!eraLocal) cola.push({ tipo, ref, en });
    } else if (tipo === "transporte.agregar") {
      if (!cola.some(o => o.tipo === tipo && o.ref === ref)) cola.push({ tipo, ref, en });
    } else if (tipo === "config.guardar") {
      cola = cola.filter(o => o.subiendo || !(o.tipo === tipo && o.ref === ref));
      cola.push({ tipo, ref, datos, en });
    }
    guardarCola();
    if (tipo === "cliente.crear" || tipo === "cliente.actualizar") return { ...filaConocida(ref), _pendiente: true };
    return { _pendiente: true };
  }

  // Escribe en la base; si no hay conexión (o ya hay cambios esperando, para respetar el
  // orden) va a la cola. Los errores que no son de conexión se muestran como siempre.
  // Con la base ya marcada como caída no se espera: va directo a la cola.
  const directo = () => !cola.length && Rs.enLinea() !== false;
  async function escribir(tipo, ref, datos, enLaBase) {
    if (directo()) {
      try {
        const r = await enLaBase();
        actualizarCopia(tipo, ref, datos, r);
        return r;
      } catch (e) {
        if (!Rs.esFallaConexion(e)) throw e;
      }
    }
    const r = encolar(tipo, ref, datos);
    if (Rs.enLinea() !== false) sincronizar().catch(() => {});
    return r;
  }

  // Mantiene la copia al día con lo que se guardó
  function actualizarCopia(tipo, ref, datos, fila) {
    if (tipo.startsWith("cliente.")) {
      const c = Rs.copia("clientes");
      if (!c || !Array.isArray(c.datos)) return;
      let lista = c.datos.filter(f => f.id !== ref && (!fila || f.id !== fila.id));
      if (tipo !== "cliente.eliminar" && fila) lista.push(fila);
      Rs.escribir("copia.clientes", { datos: lista, en: c.en });
    } else if (tipo === "transporte.agregar") {
      const c = Rs.copia("transportes");
      if (c && Array.isArray(c.datos) && !c.datos.includes(ref)) Rs.escribir("copia.transportes", { datos: [...c.datos, ref], en: c.en });
    } else if (tipo === "config.guardar") {
      Rs.guardarCopia(claveConfig(ref), datos);
    }
  }

  // Lista de la base + lo que está en la cola
  function conPendientesClientes(lista) {
    let out = lista.slice();
    for (const o of cola) {
      if (o.tipo === "cliente.crear") out.push({ id: o.ref, ...o.datos, _pendiente: true });
      else if (o.tipo === "cliente.actualizar") out = out.map(f => (f.id === o.ref ? { ...f, ...o.datos, _pendiente: true } : f));
      else if (o.tipo === "cliente.eliminar") out = out.filter(f => f.id !== o.ref);
    }
    return out;
  }

  // Sube la cola en orden. Se corta si se vuelve a perder la conexión (lo que falta queda).
  // Un cambio que la base rechaza por otro motivo se descarta y se informa.
  async function subirUno(o) {
    if (o.tipo === "cliente.crear") {
      // Si mientras tanto alguien cargó el mismo cliente (mismo nombre, o mismo DNI), se actualiza ese
      let q = sb.from("clientes").select("id, dni").eq("nombre", o.datos.nombre).limit(5);
      const mismos = chequear(await q).filter(f => !o.datos.dni || !f.dni || f.dni === o.datos.dni);
      const fila = mismos.length
        ? chequear(await sb.from("clientes").update(o.datos).eq("id", mismos[0].id).select().single())
        : chequear(await sb.from("clientes").insert(o.datos).select().single());
      ids[o.ref] = fila.id;
      const claves = Object.keys(ids);
      if (claves.length > 300) claves.slice(0, claves.length - 300).forEach(k => delete ids[k]);
      Rs.escribir("ids", ids);
      cola.forEach(x => { if (x.ref === o.ref) x.ref = fila.id; });
      actualizarCopia(o.tipo, o.ref, o.datos, fila);
    } else if (o.tipo === "cliente.actualizar") {
      const fila = chequear(await sb.from("clientes").update(o.datos).eq("id", o.ref).select().single());
      actualizarCopia(o.tipo, o.ref, o.datos, fila);
    } else if (o.tipo === "cliente.eliminar") {
      chequear(await sb.from("clientes").delete().eq("id", o.ref));
      actualizarCopia(o.tipo, o.ref);
    } else if (o.tipo === "transporte.agregar") {
      const { error } = await sb.from("transportes").insert({ nombre: o.ref });
      if (error && error.code !== "23505") throw falla(error);
      actualizarCopia(o.tipo, o.ref);
    } else if (o.tipo === "config.guardar") {
      chequear(await sb.from("config").upsert({ clave: o.ref, valor: o.datos }));
      actualizarCopia(o.tipo, o.ref, o.datos);
    }
  }

  function describir(o) {
    if (o.tipo.startsWith("cliente.")) return `Cliente ${(o.datos && o.datos.nombre) || ""}`.trim();
    if (o.tipo === "transporte.agregar") return `Transporte ${o.ref}`;
    return "Configuración guardada";
  }

  let subida = null;
  function sincronizar() {
    if (!subida) subida = subirCola().finally(() => { subida = null; });
    return subida;
  }
  async function subirCola() {
    const r = { subidos: 0, rechazados: [] };
    if (!via || !cola.length) return r;
    Rs.setPendientes(cola.length, { subiendo: true });
    try {
      while (cola.length) {
        const o = cola[0];
        o.subiendo = true;
        try { await subirUno(o); r.subidos++; }
        catch (e) {
          delete o.subiendo;
          if (Rs.esFallaConexion(e)) break;
          r.rechazados.push(`${describir(o)}: ${e.message}`);
        }
        cola = cola.filter(x => x !== o);
        Rs.escribir("cola", cola);
      }
    } finally { Rs.setPendientes(cola.length, { subiendo: false }); }
    if (r.subidos || r.rechazados.length) oyentesSubida.forEach(f => f(r));
    return r;
  }
  const oyentesSubida = [];

  // Pedido mínimo para ver si la base volvió
  async function probar() {
    chequear(await sb.from("transportes").select("nombre").limit(1));
  }

  // ---------- Sesión ----------
  const auth = {
    via: () => via,
    // Login propio. usuario: "Luca" o un email completo
    async ingresar(usuario, password) {
      const r = await sbPropio.auth.signInWithPassword({ email: R.util.aEmail(usuario), password });
      if (r.error && Rs.esFallaConexion(r.error)) {
        throw new Error("Sin conexión con la base no se puede comprobar la contraseña. Si en esta PC no habías cerrado la sesión, recargá la página: entra con la copia guardada.");
      }
      chequear(r);
      usar("propio", r.data.user && r.data.user.id);
    },
    // Cierra la sesión de esta página. La cuenta Cindy se cierra solo si se pide,
    // porque es la misma sesión en todas las apps de bagsstore.com.ar.
    async salir({ cuentaCindy = false } = {}) {
      try { await sbPropio.auth.signOut(); } catch (e) { /* sin conexión: igual se borra la sesión local */ }
      try { localStorage.removeItem("rotulos.sesion"); } catch (e) {}
      if (cuentaCindy) { Rs.olvidarCindy(); await R.clerk.salir().catch(() => {}); }
      usar(null);
    },
    // ¿Hay sesión? Prefiere la cuenta Cindy, salvo que se pida ignorarla.
    // Sin conexión: si en esta PC había una sesión, se entra igual (con la copia guardada).
    async sesion({ ignorarClerk = false } = {}) {
      if (!ignorarClerk && R.clerk.conSesion()) {
        const id = R.clerk.usuarioId();
        Rs.recordarCindy(id);
        usar("clerk", id); return true;
      }
      let data = null, error = null;
      try { ({ data, error } = await sbPropio.auth.getSession()); } catch (e) { error = e; }
      if (data && data.session) { usar("propio", data.session.user.id); return true; }
      const propia = sesionPropiaGuardada();
      if (propia && error && Rs.esFallaConexion(error)) { usar("propio", propia); return true; }
      // Clerk no cargó (caído o sin internet) y la última vez se entró con cuenta Cindy en esta PC
      const cindy = Rs.cindyGuardada();
      if (!ignorarClerk && cindy && R.clerk.configurado() && !R.clerk.hayClerk()) { usar("clerk", cindy); return true; }
      usar(null);
      return false;
    },
    alCambiar(cb) { sbPropio.auth.onAuthStateChange((evento, sesion) => cb(evento, sesion)); },
    // Rol en Facturación y despacho (misma base, tablas fac_). null si no tiene acceso
    // o si la base todavía no tiene Facturación instalada.
    async facRol() {
      if (!via) return null;
      try { return await conCopia(delUsuario("facRol"), () => rpcOpcional("fac_rol", null)); }
      catch (e) { return null; }
    },
    // Perfil de esta app. Con cuenta Cindy, la primera vez la vincula (ver migración login_clerk).
    async miPerfil() {
      if (!via) return null;
      return conCopia(delUsuario("perfil"), async () => {
        const r = await sb.rpc("mi_perfil");
        // Base todavía sin la migración login_clerk: el login propio sigue como antes
        if (r.error && r.error.code === "PGRST202" && via === "propio") {
          const p = chequear(await sb.from("perfiles").select("id, email, nombre, rol, activo").eq("id", ident).maybeSingle());
          return p && { ...p, via: "propio", tiene_login_propio: true };
        }
        const filas = chequear(r);
        return (filas && filas[0]) || null;
      });
    },
  };

  // ---------- Clientes ----------
  const clientes = {
    async listar() {
      const lista = await conCopia("clientes", async () => {
        const todos = [], LOTE = 1000;
        for (let desde = 0; ; desde += LOTE) {
          const lote = chequear(await sb.from("clientes")
            .select("id, " + CAMPOS_CLIENTE.join(", "))
            .order("nombre").range(desde, desde + LOTE - 1));
          todos.push(...lote);
          if (lote.length < LOTE) return todos;
        }
      }, { vacioSospechoso: true });
      return conPendientesClientes(lista);
    },
    async crear(d) {
      const datos = limpiarCliente(d);
      return escribir("cliente.crear", null, datos, async () => chequear(await sb.from("clientes").insert(datos).select().single()));
    },
    async crearVarios(lista) {
      if (!lista.length) return [];
      const datos = lista.map(limpiarCliente);
      if (directo()) {
        try {
          const filas = chequear(await sb.from("clientes").insert(datos).select());
          filas.forEach(f => actualizarCopia("cliente.crear", null, null, f));
          return filas;
        } catch (e) { if (!Rs.esFallaConexion(e)) throw e; }
      }
      return datos.map(x => encolar("cliente.crear", null, x));
    },
    async actualizar(id, d) {
      id = resolverId(id);
      const datos = limpiarCliente(d);
      if (esLocal(id)) return encolar("cliente.actualizar", id, datos);
      return escribir("cliente.actualizar", id, datos, async () => chequear(await sb.from("clientes").update(datos).eq("id", id).select().single()));
    },
    async eliminar(id) {
      id = resolverId(id);
      if (esLocal(id)) { encolar("cliente.eliminar", id); return; }
      await escribir("cliente.eliminar", id, null, async () => { chequear(await sb.from("clientes").delete().eq("id", id)); });
    },
    resolverId,
  };

  // ---------- Transportes ----------
  const transportes = {
    async listar() {
      const lista = await conCopia("transportes", async () => {
        const filas = chequear(await sb.from("transportes").select("nombre").eq("activo", true).order("orden").order("nombre"));
        return filas.map(f => f.nombre);
      });
      const nuevos = cola.filter(o => o.tipo === "transporte.agregar" && !lista.includes(o.ref)).map(o => o.ref);
      return [...lista, ...nuevos];
    },
    async agregar(nombre) {
      const t = nombre.trim().toUpperCase();
      return escribir("transporte.agregar", t, null, async () => {
        const { error } = await sb.from("transportes").insert({ nombre: t });
        if (error && error.code !== "23505") throw falla(error); // 23505 = ya existía
      });
    },
  };

  // ---------- Configuración compartida ----------
  const config = {
    async obtener(clave) {
      const pendiente = cola.filter(o => o.tipo === "config.guardar" && o.ref === clave).pop();
      if (pendiente) return pendiente.datos;
      return conCopia(claveConfig(clave), async () => {
        const fila = chequear(await sb.from("config").select("valor").eq("clave", clave).maybeSingle());
        return fila ? fila.valor : null;
      });
    },
    async guardar(clave, valor) {
      return escribir("config.guardar", clave, valor, async () => { chequear(await sb.from("config").upsert({ clave, valor })); });
    },
  };

  // ---------- Sucursales (migración 20261126200000_sucursal_rotulos.sql) ----------
  // Si la base todavía no tiene la migración, todo sigue como Casa Central.
  // Sin conexión se usa la copia; si no hay copia, falla (js/sucursales.js avisa).
  const sucursales = {
    listar: () => conCopia(delUsuario("sucursales"), () => rpcOpcional("sucursales_rotulos", [])),
    mia: () => conCopia(delUsuario("sucursal"), () => rpcOpcional("mi_sucursal", null)),
    // { perfil_id: sucursal } de todos los usuarios (solo superadmin: lo deja la regla de perfiles)
    async deUsuarios() {
      const { data, error } = await sb.from("perfiles").select("id, sucursal");
      return error ? {} : Object.fromEntries((data || []).map(f => [f.id, f.sucursal]));
    },
    async asignar(perfilId, sucursal) {
      chequear(await sb.rpc("asignar_sucursal", { p_perfil: perfilId, p_sucursal: sucursal }));
    },
  };

  // ---------- Usuarios (Edge Function, solo superadmin; necesita conexión) ----------
  const usuarios = {
    async llamar(accion, datos = {}) {
      const nombre = (window.ROTULOS_CONFIG || {}).funcionUsuarios || "admin-usuarios";
      const { data, error } = await sb.functions.invoke(nombre, { body: { accion, ...datos } });
      if (error) {
        if (Rs.esFallaConexion(error.context)) throw new Error("No hay conexión con la base: la administración de usuarios necesita conexión.");
        let m = error.message;
        try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (e) {}
        if (/Failed to send a request/i.test(m)) m = `No se pudo contactar la función "${nombre}". ¿Está publicada con ese nombre? (js/config.js → funcionUsuarios)`;
        if (/Invalid JWT|UNAUTHORIZED/i.test(m)) m = "La función rechazó la sesión. En Supabase → Edge Functions → la función → desactivar \"Verify JWT\" (la función igual verifica la sesión por su cuenta).";
        throw new Error(mensaje({ message: m }));
      }
      if (data && data.error) throw new Error(data.error);
      return data;
    },
    listar: () => usuarios.llamar("listar").then(r => r.usuarios),
    crear: d => usuarios.llamar("crear", d),
    cambiarRol: (id, rol) => usuarios.llamar("cambiar_rol", { id, rol }),
    activar: id => usuarios.llamar("activar", { id }),
    desactivar: id => usuarios.llamar("desactivar", { id }),
    resetearPassword: (id, password) => usuarios.llamar("resetear_password", { id, password }),
    editarNombre: (id, nombre) => usuarios.llamar("editar_nombre", { id, nombre }),
    desvincularClerk: id => usuarios.llamar("desvincular_clerk", { id }),
    unir: (origen, destino) => usuarios.llamar("unir_cuentas", { origen, destino }),
  };

  // Al arrancar: la cola guardada de una sesión anterior
  Rs.setPendientes(cola.length);

  R.api = {
    CAMPOS_CLIENTE, configurado, iniciar, auth, clientes, transportes, config, sucursales, usuarios,
    sincronizar, probar, pendientes: () => cola.length, alSubir: f => oyentesSubida.push(f),
  };
})(window.Rotulos);
