// =====================================================================
//  Remito: dibujo en SVG de una hoja A4 (210 x 297 mm, 1 unidad = 1 mm).
//  Copia el talonario "R" de Cindy (imprenta Impregraf). Las medidas salen de
//  la foto del remito 0104-00001285 (hoja entera, 4,3 px por mm): márgenes,
//  recuadros, encabezados y la posición de cada dato.
//  - Remito R: en papel van solo los datos, encima del talonario preimpreso;
//    el formulario se ve en gris en la vista previa, como guía.
//  - Remito X (o.x): no tiene hoja preimpresa; se imprime COMPLETO (formulario
//    + datos) en una hoja A4 en blanco. Mismo diseño con la letra X, la leyenda
//    "DOCUMENTO NO VÁLIDO COMO FACTURA" y sin el pie de imprenta/C.A.I.
//    Los datos, como en la hoja "Remito a clientes Nuevo X" de la planilla.
//  Cada dato va en un <g data-campo="..."> que se puede correr (o.pos, en mm):
//  la vista (js/vistas/remitos.js) los deja arrastrar con el mouse.
// =====================================================================
(function (R) {
  const esc = R.util.esc;

  // Datos fijos del formulario (lo que viene impreso en el talonario)
  const FORMULARIO = {
    empresa: {
      direccion: ["Buenos Aires 2120", "Villa María", "C.P. 5900 - Córdoba", "Tel.: 351 3923638"],
      email: "E-mail: marroquineriacindy@gmail.com",
      iva: "IVA RESPONSABLE INSCRIPTO",
      fiscal: "CUIT: 30-71455926-1 / Ing. Brutos: CM. 904-204030-3 / Inicio de Activ.: 01/07/2015",
    },
    letra: "R",
    codigo: "CÓDIGO N°: 91",
    imprenta: {
      nombre: "impregraf",
      datos: ["de Pablo Daniel Barrio", "Vélez Sársfield 56 - Loc. 60", "Tel. 351 2444047 - Cba."],
      fiscal: ["C.U.I.T. Nº 20-25457867-4", "Ingresos Brutos: 270228682", "Inicio de Activ.: 07-2018"],
      cai: "52331219960147",
      vencimiento: "2027-08-13",
      copias: ["ORIGINAL: Blanco", "DUPLICADO: Color", "TRIPLICADO: Color"],
      fechaImpresion: "08/2026",
      puntoVenta: "0104",
      desde: 1151,
      hasta: 1650,
    },
  };

  // Letras: formulario en Arial; datos en Calibri negrita, como la planilla
  const F_FORM = "Arial, Helvetica, sans-serif";
  const F_DATO = "Calibri, Carlito, Arial, sans-serif";
  const F_MARCA = "'Times New Roman', Times, Georgia, serif";
  const PT = 0.3528; // 1 punto en mm
  const DATO = 11 * PT; // Calibri 11 negrita, igual que la planilla

  // Bordes del formulario (mm), medidos en la foto
  const B = {
    izq: 7.8, der: 202,
    cab: { y1: 9, y2: 49.7, corte: 122, der: 123.6, barra: 13.2 },
    cli: { y1: 51.3, y2: 76.8, corte: 144.5, der: 146.1 },
    fila: { y1: 78.7, y2: 85.8, corte: 89.4, der: 91.1 },
    barra: { y1: 88.2, y2: 91.2 },
    cuerpo: { y1: 92.1, yIzq: 226.8, yDer: 245.9, xDiag1: 107.8, xDiag2: 135.9, col1: 20.2, col2: 154.5, col3: 178.6 },
    pie: { y1: 248.7, y2: 270.8, corte: 130.3, der: 132.6 },
    imprenta: { y1: 272.9, y2: 288.2 },
  };

  // Renglones del cuerpo: arriba (bultos y detalle) y abajo (transporte y leyendas)
  const CUERPO = { arriba: 106.7, abajo: 188.2, alto: 5.3, cant: 14, desc: 91, descAncho: 126 };

  // Campos que se pueden mover, con el nombre que se muestra al elegirlos
  const CAMPOS = {
    numero: "Número", fecha: "Fecha", nombre: "Señor/es", direccion: "Domicilio", localidad: "Localidad y CP",
    iva: "Condición de IVA", cuit: "CUIT", iibb: "Ingresos brutos", factura: "Nº de factura", venta: "Condición de venta",
    cuerpo: "Bultos y detalle", pie: "Transporte y leyendas", valor: "Valor declarado",
    empTransp: "Empresa de transporte", cuitTransp: "C.U.I.T. del transporte", obs: "Observaciones",
  };
  // Travel Blue: el CP y el teléfono van aparte; leyendas y transporte, cada uno en su lugar
  const CAMPOS_TRAVELBLUE = { ...CAMPOS, localidad: "Localidad y provincia", cp: "CP", tel: "Teléfono", leyendas: "Leyendas", transporte: "Transporte" };

  // ---------- Utilidades ----------
  // Texto SVG. max (mm): si el texto mide más, se comprime (lo hace ajustar()).
  function t(x, y, txt, o = {}) {
    if (txt === undefined || txt === null || txt === "") return "";
    const a = [
      `x="${x}"`, `y="${y}"`,
      `font-family="${o.familia || F_FORM}"`, `font-size="${(o.tam || 2.4).toFixed(2)}"`,
      o.peso ? `font-weight="${o.peso}"` : "", o.estilo ? `font-style="${o.estilo}"` : "",
      o.anclar ? `text-anchor="${o.anclar}"` : "", `fill="${o.color || "#000"}"`,
      o.largo ? `textLength="${o.largo}" lengthAdjust="${o.ajuste || "spacing"}"` : "",
      o.max ? `data-max="${o.max}"` : "",
    ].filter(Boolean).join(" ");
    return `<text ${a}>${esc(txt)}</text>`;
  }
  const dato = (x, y, txt, o = {}) => t(x, y, txt, { familia: F_DATO, tam: DATO, peso: 700, ...o });
  const caja = (x1, y1, x2, y2, o = {}) =>
    `<rect x="${x1}" y="${y1}" width="${+(x2 - x1).toFixed(2)}" height="${+(y2 - y1).toFixed(2)}" rx="${o.rx ?? 2}" fill="${o.relleno || "none"}" stroke="#000" stroke-width="${o.trazo || 0.3}"/>`;
  const linea = (x1, y1, x2, y2, o = {}) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#000" stroke-width="${o.trazo || 0.25}"${o.puntos ? ` stroke-dasharray="0.35 0.7"` : ""}/>`;

  const UNIDADES = ["", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez",
    "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte",
    "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve"];
  const DECENAS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
  const CENTENAS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];

  // 3 -> "Tres"; 1 -> "Un" (como la planilla: "( Un ) Bulto Cerrado")
  function enLetras(n) {
    n = Math.floor(+n);
    if (!(n > 0 && n < 1000)) return String(n);
    let s;
    if (n === 1) s = "un";
    else if (n === 100) s = "cien";
    else {
      const c = Math.floor(n / 100), r = n % 100;
      let resto = "";
      if (r === 1) resto = "un";
      else if (r < 30) resto = UNIDADES[r];
      else resto = DECENAS[Math.floor(r / 10)] + (r % 10 ? " y " + (r % 10 === 1 ? "un" : UNIDADES[r % 10]) : "");
      s = [CENTENAS[c], resto].filter(Boolean).join(" ");
    }
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  // "873790" o "873.790,00" -> 873790 ; vacío -> null ; inválido -> NaN
  function leerPlata(s) {
    s = String(s ?? "").replace(/[$\s]/g, "");
    if (!s) return null;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }
  const plata = n => new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

  // "2026-11-20" -> "20/11/2026"
  const fechaTexto = iso => (/^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? iso.split("-").reverse().join("/") : "");

  // 20295090902 -> 20-29509090-2 (DNI y lo demás quedan como están)
  function cuitTexto(s) {
    const d = String(s || "").replace(/\D/g, "");
    return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : String(s || "").trim();
  }

  const corrimiento = (pos, k) => ({ x: +((pos && pos[k] && pos[k].x) || 0), y: +((pos && pos[k] && pos[k].y) || 0) });

  // ---------- Renglones del cuerpo ----------
  // Arriba: los bultos y el detalle. Abajo (a la altura del transporte en el talonario):
  // el transporte y las leyendas; si el detalle llega hasta ahí, el bloque de abajo baja solo.
  // Detalle con cantidad: "2; CARTERA 13270" -> cantidad 2, descripción "CARTERA 13270".
  function armarCuerpo(d, pos) {
    const arriba = [];
    const bultos = Math.floor(+d.bultos || 0);
    if (bultos > 0) {
      const txt = bultos === 1 ? "BULTO CERRADO" : "BULTOS CERRADOS";
      arriba.push({ cant: String(bultos), desc: d.letras ? `( ${enLetras(bultos).toUpperCase()} ) ${txt}` : txt });
    }
    for (const l of d.detalle || []) {
      const m = /^\s*(\d+(?:[.,]\d+)?)\s*[;|]\s*(.*)$/.exec(l);
      arriba.push(m ? { cant: m[1], desc: m[2].trim() } : { cant: "", desc: l });
    }
    const abajo = [];
    if (d.transporte) abajo.push({ cant: "", desc: d.transporte });
    for (const l of d.leyendas || []) abajo.push({ cant: "", desc: l });

    const cA = corrimiento(pos, "cuerpo"), cB = corrimiento(pos, "pie");
    const ultimoArriba = arriba.length ? CUERPO.arriba + cA.y + (arriba.length - 1) * CUERPO.alto : -Infinity;
    // y real del primer renglón de abajo (lo empuja el detalle si hace falta)
    const inicioAbajo = Math.max(CUERPO.abajo + cB.y, ultimoArriba + CUERPO.alto);
    const ultimo = abajo.length ? inicioAbajo + (abajo.length - 1) * CUERPO.alto : ultimoArriba;
    return { arriba, abajo, inicioAbajo, bajado: +(inicioAbajo - CUERPO.abajo).toFixed(2), ultimo };
  }

  // Avisos sobre el dibujo (para la vista)
  function revisar(d, pos) {
    const c = armarCuerpo(d, pos);
    const a = [];
    if (c.ultimo > B.cuerpo.yIzq - 1.5) a.push("El detalle y las leyendas pasan el borde de abajo del cuerpo: sacá renglones o subí el bloque.");
    return a;
  }

  // ---------- Formulario (lo que trae impreso el talonario) ----------
  // M: { empresa, imprenta, marca } del talonario (ver MODELOS). Sin M, el de Cindy Villa María.
  function formulario(M = {}, o = {}) {
    const E = M.empresa || FORMULARIO.empresa, I = M.imprenta || FORMULARIO.imprenta;
    const g = [], c = B.cab;
    // Encabezado
    g.push(caja(B.izq, c.y1, c.corte, c.y2), caja(c.der, c.y1, B.der, c.y2));
    g.push(`<path d="M${c.der} ${c.barra} V${c.y1 + 2} a2 2 0 0 1 2 -2 H${B.der - 2} a2 2 0 0 1 2 2 V${c.barra} Z" fill="#262626"/>`);
    g.push(t(194.7, 12.4, "REMITO", { tam: 3.9, peso: 700, anclar: "end", color: "#fff", largo: 22.3 }));
    if (M.marca === "travelblue") {
      // Logo de Travel Blue (medido en la foto del remito 0201-00000083)
      g.push(`<image href="${LOGO_TRAVELBLUE}" x="13.9" y="12.2" width="67.8" height="24" preserveAspectRatio="xMinYMid meet"/>`);
      if (!o.x) g.push(t(31.9, 39.6, "de Bag Store S.R.L.", { tam: 3.3, estilo: "italic", largo: 32, ajuste: "spacingAndGlyphs" }));
    } else {
      if (o.x) {
        // Remito X: sin "MAYORISTA" y con otra letra (sans negrita, no la serif de la marca)
        g.push(t(15.1, 34.6, "CINDY", { familia: "'Arial Black', Arial, Helvetica, sans-serif", peso: 900, tam: 15, largo: 58 }));
      } else {
        g.push(t(15.1, 26.2, "CINDY", { familia: F_MARCA, tam: 16.5, largo: 58 }));
        g.push(t(18.6, 32.7, "MAYORISTA", { tam: 3.3, largo: 52 }));
      }
      if (!o.x) g.push(t(28.6, 38.7, "de Bag Store S.R.L.", { tam: 3.3, estilo: "italic", largo: 35.3, ajuste: "spacingAndGlyphs" }));
    }
    // Remito X (en negro): sin datos de la empresa. Ni razón social, ni dirección, teléfono,
    // email, condición de IVA, CUIT, ingresos brutos ni inicio de actividad. Solo la marca.
    if (!o.x) {
      g.push(t(11.1, 47.1, E.iva, { tam: 2.7, largo: 36.1, ajuste: "spacingAndGlyphs" }));
      E.direccion.forEach((l, i) => g.push(t(110.3, 32 + i * 3.7, l, { tam: 2.8, anclar: "end" })));
      g.push(t(110.3, 47.1, E.email, { tam: 2.8, anclar: "end", max: 46 }));
    }
    // Letra del comprobante
    g.push(`<rect x="113.4" y="25.5" width="18.5" height="12.8" rx="2" fill="#262626"/>`);
    if (o.x) {
      // Remito X: no es comprobante fiscal (sin código de AFIP)
      g.push(t(122.65, 35.4, "X", { tam: 10.5, peso: 700, anclar: "middle", color: "#fff" }));
      g.push(t(162.8, 17.4, "DOCUMENTO NO VÁLIDO COMO FACTURA", { tam: 2.3, peso: 700, anclar: "middle", max: 72 }));
    } else {
      g.push(t(122.65, 33.6, FORMULARIO.letra, { tam: 9.5, peso: 700, anclar: "middle", color: "#fff" }));
      g.push(t(122.65, 37.2, FORMULARIO.codigo, { tam: 1.8, peso: 700, anclar: "middle", color: "#fff", max: 17 }));
    }
    g.push(t(140.1, 34.1, "Fecha:", { tam: 2.4 }));
    if (!o.x) g.push(t(126.6, 47.9, E.fiscal, { tam: 1.75, largo: 73.2, ajuste: "spacingAndGlyphs" }));

    // Cliente
    const k = B.cli;
    g.push(caja(B.izq, k.y1, k.corte, k.y2), caja(k.der, k.y1, B.der, k.y2));
    g.push(t(10.5, 56.8, "Señor/es:", { tam: 2.1 }));
    g.push(t(148.9, 56.8, "Cond. IVA:", { tam: 2.1 }));
    g.push(t(149.4, 65.9, "CUIT:", { tam: 2.1 }));
    g.push(t(149.4, 70.1, "I. Brutos:", { tam: 2.1 }));
    const f = B.fila;
    g.push(caja(B.izq, f.y1, f.corte, f.y2, { rx: 1.5 }), caja(f.der, f.y1, B.der, f.y2, { rx: 1.5 }));
    g.push(t(94.1, 83.6, "Cond. de venta:", { tam: 2 }));

    // Encabezado de columnas
    const b = B.barra, q = B.cuerpo;
    g.push(`<rect x="${B.izq}" y="${b.y1}" width="${B.der - B.izq}" height="${+(b.y2 - b.y1).toFixed(2)}" fill="#262626"/>`);
    const cab = { tam: 2.1, peso: 700, color: "#fff" };
    g.push(t(10.3, 90.6, "CANTIDAD", { ...cab, largo: 11.5, ajuste: "spacingAndGlyphs" }), t(82, 90.6, "DESCRIPCIÓN", { ...cab, anclar: "middle" }),
      t(167, 90.6, "P. UNIT.", { ...cab, anclar: "middle" }), t(191.8, 90.6, "IMPORTE", { ...cab, anclar: "middle" }));
    // Cuerpo: abajo a la izquierda se corta en diagonal (ahí va el valor declarado)
    g.push(`<path d="M${B.izq} ${q.y1} H${B.der} V${q.yDer} H${q.xDiag2} L${q.xDiag1} ${q.yIzq} H${B.izq} Z" fill="none" stroke="#000" stroke-width="0.3" stroke-linejoin="round"/>`);
    g.push(linea(q.col1, q.y1, q.col1, q.yIzq), linea(q.col2, q.y1, q.col2, q.yDer), linea(q.col3, q.y1, q.col3, q.yDer));

    // Recuadros de abajo
    const p = B.pie;
    g.push(caja(B.izq, p.y1, p.corte, p.y2), caja(p.der, p.y1, B.der, p.y2, { relleno: "#eeeeee" }));
    g.push(t(11.4, 253.6, "La Mercadería viaja por cuenta y orden del Comprador.", { tam: 2.2, peso: 700 }));
    g.push(t(11.4, 258, "Empresa de Transporte:", { tam: 2 }));
    g.push(t(11.4, 262.2, "C.U.I.T.:", { tam: 2 }));
    g.push(t(11.4, 266.6, "Observaciones:", { tam: 2 }));
    g.push(t(135.4, 253.4, "Recibí Conforme", { tam: 2.3, peso: 700 }));
    g.push(t(135.4, 263.8, "Firma:", { tam: 2 }), linea(142.9, 264.1, 200.5, 264.1, { puntos: true }));
    g.push(t(135.4, 268.4, "D.N.I. Nº:", { tam: 2 }), linea(145.2, 268.7, 200.5, 268.7, { puntos: true }));

    // Datos de la imprenta y del C.A.I. (el remito X no los lleva)
    if (o.x) return g.join("");
    const m = B.imprenta;
    g.push(caja(B.izq, m.y1, B.der, m.y2));
    g.push(t(9.3, 282, I.nombre, { tam: 5.3, peso: 700, estilo: "italic", largo: 24.4, ajuste: "spacingAndGlyphs" }));
    I.datos.forEach((l, i) => g.push(t(37.2, 278 + i * 2.8, l, { tam: 2.5, peso: 700, estilo: "italic", max: 33 })));
    I.fiscal.forEach((l, i) => g.push(t(72.6, 278 + i * 2.8, l, { tam: 2.7, estilo: "italic", max: 34 })));
    g.push(t(108.7, 278.9, `C.A.I.:${I.cai}`, { tam: 2.9, peso: 700, max: 34 }));
    g.push(t(108.7, 283.4, `Fecha de Vto. ${fechaTexto(I.vencimiento)}`, { tam: 2.75, peso: 700, max: 34 }));
    I.copias.forEach((l, i) => g.push(t(144.3, 277.7 + i * 2.6, l, { tam: 1.95 })));
    g.push(t(199.8, 277.8, `Fecha de Impresión: ${I.fechaImpresion}`, { tam: 2.7, anclar: "end" }));
    g.push(t(199.8, 280.8, `Imp. del Nº ${I.puntoVenta}-${String(I.desde).padStart(8, "0")}`, { tam: 2.7, anclar: "end" }));
    g.push(t(199.8, 283.8, `al Nº ${I.puntoVenta}-${String(I.hasta).padStart(8, "0")}`, { tam: 2.7, anclar: "end" }));
    return g.join("");
  }

  // ---------- Datos (lo que se completaba en la planilla) ----------
  // Cada campo en su grupo, corrido según pos[campo] = {x, y} en mm
  function datos(d, pos, o = {}) {
    const g = [];
    const grupo = (k, contenido, extraY = 0) => {
      if (!contenido) return;
      const c = corrimiento(pos, k);
      g.push(`<g data-campo="${k}" transform="translate(${+c.x.toFixed(2)} ${+(c.y + extraY).toFixed(2)})">${contenido}</g>`);
    };
    if (d.numero) grupo("numero", t(138.9, 23.9, `N° ${d.numero.replace("-", "- ")}`, { tam: 5.65, max: 62 }));
    // Remito X: fecha grande al lado de "Fecha:", partida (día / mes / año), como la planilla
    if (o.x) grupo("fecha", dato(151, 35.6, fechaTexto(d.fecha).split("/").join(" / "), { tam: 14 * PT, max: 48 }));
    else grupo("fecha", dato(137, 45.5, fechaTexto(d.fecha), { tam: 10 * PT }));
    // Cliente
    grupo("nombre", dato(27.2, 58.7, d.nombre, { max: 116 }));
    grupo("direccion", dato(27.2, 67.7, d.direccion, { max: 116 }));
    const loc = [d.ciudad, d.provincia].filter(Boolean).join("-");
    if (loc || d.cp) {
      grupo("localidad", `<text x="27.2" y="74.2" font-family="${F_DATO}" font-size="${DATO.toFixed(2)}" font-weight="700" data-max="116">${esc(loc)}` +
        (d.cp ? `<tspan dx="${loc ? 9 : 0}">${esc("CP:" + d.cp)}</tspan>` : "") + `</text>`);
    }
    grupo("iva", dato(160, 56.4, d.iva, { max: 40 }));
    grupo("cuit", dato(195.6, 65.4, cuitTexto(d.dni), { anclar: "end", max: 44 }));
    grupo("iibb", dato(195.6, 70.4, d.iibb, { anclar: "end", tam: 3.5, max: 44 }));
    grupo("factura", dato(37.6, 84.2, d.factura ? `Nro De Factura: ${d.factura}` : "", { max: 50.8 }));
    grupo("venta", dato(110.5, 83.8, d.venta, { max: 88 }));
    // Cuerpo
    const c = armarCuerpo(d, pos);
    const renglones = (lista, y0) => lista.map((l, i) => {
      const y = +(y0 + i * CUERPO.alto).toFixed(2);
      return dato(CUERPO.cant, y, l.cant, { anclar: "middle", max: 11 }) + dato(CUERPO.desc, y, l.desc, { anclar: "middle", max: CUERPO.descAncho });
    }).join("");
    grupo("cuerpo", renglones(c.arriba, CUERPO.arriba));
    // El bloque de abajo usa su y real (puede venir empujado por el detalle)
    if (c.abajo.length) {
      const cB = corrimiento(pos, "pie");
      g.push(`<g data-campo="pie" transform="translate(${+cB.x.toFixed(2)} ${c.bajado})">${renglones(c.abajo, CUERPO.abajo)}</g>`);
    }
    const valor = leerPlata(d.valor);
    if (valor !== null && Number.isFinite(valor)) {
      grupo("valor", dato(39, 229.2, "Valor Declarado:") + dato(84, 229.2, "$") + dato(115.4, 229.2, plata(valor), { anclar: "end" }));
    }
    // Recuadro de abajo
    grupo("empTransp", dato(35.5, 258, d.empresaTransporte, { tam: 3.4, max: 92 }));
    grupo("cuitTransp", dato(20, 262.2, d.cuitTransporte, { tam: 3.4, max: 108 }));
    grupo("obs", dato(30.5, 266.6, d.observaciones, { tam: 3.4, max: 98 }));
    return g.join("");
  }

  // =====================================================================
  //  Córdoba (Indarte): usa el mismo talonario "R" que Villa María (pedido de
  //  Luca, 26/11/2026): los datos van en los mismos lugares. Solo cambian los
  //  datos de la empresa impresos en el encabezado, como en la planilla
  //  ENVIOS.xlsx de Córdoba (RIVERA INDARTE 280 - CORDOBA TE:3513923638).
  //  Eso se ve solo en la guía gris: en papel salen únicamente los datos.
  // =====================================================================
  const EMPRESA_CORDOBA = {
    ...FORMULARIO.empresa,
    direccion: ["Rivera Indarte 280", "Córdoba", "Tel.: 351 3923638"],
  };

  // =====================================================================
  //  Travel Blue (solo superadmin, como el rótulo de Travel Blue). Mismo
  //  formulario de Impregraf que el de Cindy (los textos impresos caen a menos
  //  de 1 mm), con el logo de Travel Blue, otra imprenta/C.A.I. (punto de venta
  //  0201) y OTRA disposición de los datos.
  //  Posiciones medidas en la foto del remito 0201-00000083 (MOMO SHOP SRL,
  //  20/10/2026, 7 bultos, Expreso Bolatti), pasadas a mm con los bordes de los
  //  recuadros del talonario (unos 5,4 px por mm; se corrigió la perspectiva).
  // =====================================================================
  const IMPRENTA_TRAVELBLUE = {
    ...FORMULARIO.imprenta,
    datos: ["de Esteban Barrio", "Vélez Sársfield 56 - Loc. 60", "Tel. 4281429 - Cba."],
    fiscal: ["C.U.I.T. Nº 20-30473402-8", "Ingresos Brutos: 270622941", "Inicio de Activ.: Sept. 2006"],
    cai: "52051216973996",
    vencimiento: "2027-02-03",
    fechaImpresion: "02/2026",
    puntoVenta: "0201",
    desde: 1,
    hasta: 150,
  };
  const LOGO_TRAVELBLUE = "img/travelblue-logo.png";
  // Cuerpo: "7 BULTOS" (cantidad y descripción juntas, dentro de la descripción) y el detalle
  // abajo; leyendas más abajo, a la izquierda del centro; el transporte, entre el cuerpo y el pie.
  const TB = { x: 27.9, cuerpoY: 96.3, alto: 5.3, cant: 40.9, desc: 44.3, leyX: 60.5, leyY: 183.1, leyAlto: 4.4 };

  function cuerpoTravelBlue(d, pos) {
    const lista = [];
    const bultos = Math.floor(+d.bultos || 0);
    if (bultos > 0) {
      const txt = bultos === 1 ? "BULTO" : "BULTOS";
      lista.push({ cant: String(bultos), desc: d.letras ? `( ${enLetras(bultos).toUpperCase()} ) ${txt}` : txt });
    }
    for (const l of d.detalle || []) {
      const m = /^\s*(\d+(?:[.,]\d+)?)\s*[;|]\s*(.*)$/.exec(l);
      lista.push(m ? { cant: m[1], desc: m[2].trim() } : { cant: "", desc: l });
    }
    const c = corrimiento(pos, "cuerpo"), cL = corrimiento(pos, "leyendas");
    const ultimo = lista.length ? TB.cuerpoY + c.y + (lista.length - 1) * TB.alto : -Infinity;
    return { lista, ultimo, leyendas: TB.leyY + cL.y };
  }

  function revisarTravelBlue(d, pos) {
    const c = cuerpoTravelBlue(d, pos);
    const a = [];
    if ((d.leyendas || []).length && c.ultimo > c.leyendas - 4) a.push("El detalle llega a las leyendas: sacá renglones o mové las leyendas.");
    else if (c.ultimo > B.cuerpo.yIzq - 8) a.push("El detalle llega al valor declarado: sacá renglones o subí el bloque.");
    return a;
  }

  function datosTravelBlue(d, pos) {
    const g = [];
    const grupo = (k, contenido) => {
      if (!contenido) return;
      const c = corrimiento(pos, k);
      g.push(`<g data-campo="${k}" transform="translate(${+c.x.toFixed(2)} ${+c.y.toFixed(2)})">${contenido}</g>`);
    };
    if (d.numero) grupo("numero", t(138.9, 23.9, `N° ${d.numero}`, { tam: 5.65, max: 62 }));
    grupo("fecha", dato(150.5, 36.2, fechaTexto(d.fecha)));
    // Cliente: nombre, domicilio y "LOCALIDAD, PROVINCIA." a la izquierda; CP y TEL en el medio
    grupo("nombre", dato(TB.x, 62.5, d.nombre, { max: 55 }));
    grupo("direccion", dato(TB.x, 67.1, d.direccion, { max: 55 }));
    const loc = [d.ciudad, d.provincia].filter(Boolean).join(", ");
    grupo("localidad", dato(TB.x, 71.6, loc ? loc + "." : "", { max: 116 }));
    if (d.cp) grupo("cp", dato(85.3, 62.5, "CP:") + dato(93.4, 62.5, d.cp, { max: 50 }));
    if (d.tel) grupo("tel", dato(85.3, 67.1, "TEL:") + dato(93.4, 67.1, d.tel, { max: 50 }));
    grupo("iva", dato(158.4, 62.1, d.iva, { max: 41 }));
    grupo("cuit", dato(158.4, 66.7, cuitTexto(d.dni), { max: 41 }));
    grupo("iibb", dato(158.4, 71.2, d.iibb, { tam: 3.5, max: 41 }));
    grupo("factura", dato(TB.x, 83.2, d.factura ? `N° DE FACTURA: ${d.factura}` : "", { max: 62 }));
    grupo("venta", dato(110.5, 83.8, d.venta, { max: 88 }));
    // Cuerpo
    const c = cuerpoTravelBlue(d, pos);
    grupo("cuerpo", c.lista.map((l, i) => {
      const y = +(TB.cuerpoY + i * TB.alto).toFixed(2);
      return dato(TB.cant, y, l.cant, { anclar: "end", max: 12 }) + dato(TB.desc, y, l.desc, { max: 140 });
    }).join(""));
    // Leyendas: las que empiezan con "(" van finas y más chicas, como "(Con envio a domicilio)"
    grupo("leyendas", (d.leyendas || []).map((l, i) => {
      const y = +(TB.leyY + i * TB.leyAlto).toFixed(2);
      return l.startsWith("(") ? t(TB.leyX, y, l, { familia: F_DATO, tam: 9 * PT, max: 120 }) : dato(TB.leyX, y, l, { max: 120 });
    }).join(""));
    const valor = leerPlata(d.valor);
    if (valor !== null && Number.isFinite(valor)) {
      grupo("valor", dato(27.4, 223.9, "Valor Declarado:") + dato(61.4, 223.9, "$") + dato(71.7, 223.9, plata(valor)));
    }
    // Transporte: solo el nombre, entre el cuerpo y el recuadro de abajo
    grupo("transporte", dato(43.6, 247.8, d.transporteNombre, { max: 85 }));
    // Recuadro de abajo (vacío en la foto): mismos lugares que en el de Cindy
    grupo("empTransp", dato(35.5, 258, d.empresaTransporte, { tam: 3.4, max: 92 }));
    grupo("cuitTransp", dato(20, 262.2, d.cuitTransporte, { tam: 3.4, max: 108 }));
    grupo("obs", dato(30.5, 266.6, d.observaciones, { tam: 3.4, max: 98 }));
    return g.join("");
  }

  // Talonarios: el de cada sucursal (js/sucursales.js -> remito) y el de Travel Blue
  const MODELOS = {
    villamaria: { empresa: FORMULARIO.empresa, datos, revisar, campos: CAMPOS },
    cordoba: { empresa: EMPRESA_CORDOBA, datos, revisar, campos: CAMPOS },
    travelblue: { empresa: FORMULARIO.empresa, imprenta: IMPRENTA_TRAVELBLUE, marca: "travelblue", datos: datosTravelBlue, revisar: revisarTravelBlue, campos: CAMPOS_TRAVELBLUE },
  };
  const modelo = m => MODELOS[m] || MODELOS.villamaria;
  const campos = m => modelo(m).campos;

  // Remito X de Cindy: el transporte va en "Empresa de Transporte" (abajo), como en la planilla,
  // y no en el cuerpo. Travel Blue ya lo pone solo con el nombre, fuera del cuerpo.
  const paraX = (d, m) => (m === "travelblue" ? d : {
    ...d, transporte: "", empresaTransporte: d.empresaTransporte || d.transporteNombre || "",
  });
  const revisarModelo = (d, pos, m, o = {}) => modelo(m).revisar(o.x ? paraX(d, m) : d, pos);

  // Hoja entera. o.completo: con el formulario; o.dx/o.dy: corrimiento de toda la hoja (mm);
  // o.pos: corrimiento de cada dato { campo: {x, y} } (mm); o.modelo: "villamaria" | "cordoba" | "travelblue";
  // o.x: remito X (clase "remito-x": css/remito.css lo imprime entero, formulario incluido).
  function svg(d, o = {}) {
    const M = modelo(o.modelo);
    const dd = o.x ? paraX(d, o.modelo) : d;
    const mover = o.dx || o.dy ? ` transform="translate(${+o.dx || 0} ${+o.dy || 0})"` : "";
    return `<svg class="remito${o.x ? " remito-x" : ""}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" width="210mm" height="297mm" role="img" aria-label="Remito${o.x ? " X" : ""}">` +
      `<rect width="210" height="297" fill="#fff"/>` +
      `<g${mover}>${o.completo !== false ? `<g class="formulario">${formulario(M, { x: o.x })}</g>` : ""}<g class="datos">${M.datos(dd, o.pos || {}, { x: o.x })}</g></g></svg>`;
  }

  // Comprime los textos que no entran en su lugar (data-max, en mm). La hoja tiene que estar en pantalla.
  function ajustar(cont) {
    cont.querySelectorAll("text[data-max]").forEach(el => {
      el.removeAttribute("textLength");
      const max = +el.dataset.max;
      try {
        if (el.getComputedTextLength() > max) {
          el.setAttribute("textLength", max);
          el.setAttribute("lengthAdjust", "spacingAndGlyphs");
        }
      } catch (e) { /* oculto: se ajusta cuando se vuelva a dibujar */ }
    });
  }

  R.remito = { FORMULARIO, CAMPOS, campos, svg, ajustar, armarCuerpo, revisar: revisarModelo, enLetras, leerPlata, plata, fechaTexto, cuitTexto };
})(window.Rotulos);
