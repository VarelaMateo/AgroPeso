// cliente_facturas.js: estado de facturación de las pesadas del cliente (solo lectura)

const API_TICKETS = `${API_BASE}/tickets/`;
const API_PROVEEDORES = `${API_BASE}/suppliers/`;
const API_PRODUCTOS = `${API_BASE}/products/`;
const API_MIS_FACTURAS = `${API_BASE}/facturas/mias`;

// Guardia de rol (obtenerSesion, borrarToken, fetchConToken y cerrarSesion vienen de auth.js)
const sesion = obtenerSesion();
const accesoPermitido = sesion !== null && sesion.rol === "cliente";
if (!accesoPermitido) {
    borrarToken();
    location.replace("login.html");
}

const filtroEmpresa = document.getElementById("filtro-empresa");
const filtroEstado = document.getElementById("filtro-estado");
const filtroDesde = document.getElementById("filtro-desde");
const filtroHasta = document.getElementById("filtro-hasta");
const contador = document.getElementById("contador");
const contenedorBloques = document.getElementById("bloques-empresas");
const plantillaEmpresa = document.getElementById("plantilla-empresa");

let empresasPorId = {};      // las que el backend le deja ver a este cliente
let variasEmpresas = false;  // con una sola, el filtro de empresa no se muestra y hay un único bloque sin nombre
let productosPorId = {};
let bloques = [];            // los bloques que se ven: uno por empresa (o uno solo)
let ultimoPedidoContador = 0;

function crearCelda(texto) {
    const td = document.createElement("td");
    td.textContent = texto;
    return td;
}

function crearCartel(texto, color) {
    const cartel = document.createElement("span");
    cartel.className = `cartel ${color}`;
    cartel.textContent = texto;
    return cartel;
}

// Una pesada pagada aparte (sin factura) muestra con qué se pagó y cuánto
function celdaDeFacturacion(t) {
    const td = document.createElement("td");
    if (t.facturado) td.appendChild(crearCartel(`Factura ${t.numero_factura}`, "cartel-azul"));
    else if (t.pagado) {
        const monto = t.monto_pagado.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        td.append(crearCartel("Pagada aparte", "cartel-verde"), ` ${t.metodo_pago} · $ ${monto}`);
    } else td.appendChild(crearCartel("No facturado", "cartel-rojo"));
    return td;
}

const pesos = (n) => `$ ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fechaCorta = (f) => f.split("-").reverse().join("/");

function filaUnica(tbody, texto) {
    const fila = document.createElement("tr");
    const celda = crearCelda(texto);
    celda.colSpan = 6;
    celda.className = "centrado";
    fila.appendChild(celda);
    tbody.replaceChildren(fila);
}

function hayFiltros() {
    return filtroEstado.value !== "" || filtroDesde.value !== "" || filtroHasta.value !== "";
}

// Un bloque muestra las facturas y las pesadas de una empresa (supplierId null: el cliente tiene una sola)
function crearBloque(supplierId) {
    const raiz = plantillaEmpresa.content.firstElementChild.cloneNode(true);
    const $ = (clase) => raiz.querySelector(`.${clase}`);
    const bloque = {
        supplierId, raiz, pagina: 0, ultimoPedido: 0, ultimoPedidoFacturas: 0,
        estadoCuenta: $("estado-cuenta"), tablaFacturas: $("tabla-facturas"),
        contadorPesadas: $("contador-pesadas"), tablaPesadas: $("tabla-pesadas"),
        paginador: $("paginador"), paginadorTexto: $("paginador-texto"),
        anterior: $("paginador-anterior"), siguiente: $("paginador-siguiente"),
    };
    if (supplierId !== null) {
        const titulo = $("titulo-empresa");
        titulo.textContent = empresasPorId[supplierId] ?? `Proveedor #${supplierId}`;
        titulo.hidden = false;
    }
    bloque.anterior.addEventListener("click", () => { bloque.pagina--; cargarPesadas(bloque); });
    bloque.siguiente.addEventListener("click", () => { bloque.pagina++; cargarPesadas(bloque); });
    return bloque;
}

// Estado de cuenta de la empresa del bloque: sus facturas vigentes, lo que debe y lo que pagó (no depende de los filtros)
async function cargarFacturas(bloque) {
    const pedido = ++bloque.ultimoPedidoFacturas;
    let cuenta;
    try {
        cuenta = await pedirJSON(API_MIS_FACTURAS + consultaDeFiltros({ supplier_id: bloque.supplierId }));
    } catch (error) {
        console.error("Error al cargar las facturas:", error);
        filaUnica(bloque.tablaFacturas, "No se pudieron cargar las facturas");
        return;
    }
    if (pedido !== bloque.ultimoPedidoFacturas) return; // llegó una respuesta más nueva
    bloque.estadoCuenta.textContent = `Debe ${pesos(cuenta.total_adeudado)} · Pagó ${pesos(cuenta.total_pagado)}`;
    if (cuenta.facturas.length === 0) {
        filaUnica(bloque.tablaFacturas, "Todavía no hay facturas");
        return;
    }
    bloque.tablaFacturas.replaceChildren(...cuenta.facturas.map((f) => {
        const estado = document.createElement("td");
        if (f.pagado) estado.append(crearCartel("Pagada", "cartel-verde"), ` ${f.metodo_pago}`);
        else estado.appendChild(crearCartel("Pendiente", "cartel-rojo"));
        const tr = document.createElement("tr");
        tr.append(
            crearCelda(f.numero_factura),
            crearCelda(fechaCorta(f.fecha_factura)),
            crearCelda(`${fechaCorta(f.fecha_desde)} al ${fechaCorta(f.fecha_hasta)}`),
            crearCelda(f.cantidad_tickets),
            crearCelda(pesos(f.total)),
            estado,
        );
        return tr;
    }));
}

// El backend filtra, pagina y solo devuelve lo de las empresas del cliente
function consultaDePesadas(supplierId) {
    return consultaDeFiltros({
        supplier_id: supplierId,
        facturado: { si: "true", no: "false" }[filtroEstado.value],
        desde: filtroDesde.value,
        hasta: filtroHasta.value,
    });
}

function textoResumen(resumen) {
    return `${resumen.cantidad} ${resumen.cantidad === 1 ? "pesada" : "pesadas"} · ` +
        `${resumen.neto_cerrado.toLocaleString("es-AR")} kg netos (cerradas)`;
}

async function cargarPesadas(bloque) {
    const pedido = ++bloque.ultimoPedido;
    bloque.paginador.hidden = true;
    if (rangoInvalido(filtroDesde.value, filtroHasta.value)) {
        bloque.contadorPesadas.textContent = "";
        filaUnica(bloque.tablaPesadas, "La fecha Desde es posterior a Hasta");
        return;
    }

    let visibles, resumen;
    try {
        const consulta = consultaDePesadas(bloque.supplierId);
        [visibles, resumen] = await Promise.all([
            pedirJSON(`${API_TICKETS}${consulta}&limit=${POR_PAGINA}&offset=${bloque.pagina * POR_PAGINA}`),
            pedirJSON(`${API_TICKETS}resumen${consulta}`),
        ]);
    } catch (error) {
        console.error("Error al cargar las pesadas:", error);
        filaUnica(bloque.tablaPesadas, "No se pudieron cargar las pesadas");
        return;
    }
    if (pedido !== bloque.ultimoPedido) return;

    bloque.contadorPesadas.textContent = textoResumen(resumen);
    if (visibles.length === 0) {
        filaUnica(bloque.tablaPesadas, hayFiltros() ? "Ninguna pesada coincide con los filtros" : "Todavía no hay pesadas registradas");
        return;
    }
    const hasta = Math.min((bloque.pagina + 1) * POR_PAGINA, resumen.cantidad);
    bloque.paginador.hidden = resumen.cantidad <= POR_PAGINA;
    bloque.paginadorTexto.textContent = `${bloque.pagina * POR_PAGINA + 1}–${hasta} de ${resumen.cantidad}`;
    bloque.anterior.disabled = bloque.pagina === 0;
    bloque.siguiente.disabled = hasta >= resumen.cantidad;

    bloque.tablaPesadas.replaceChildren(...visibles.map((t) => {
        const fila = document.createElement("tr");
        fila.append(
            crearCelda(numeroDeTicket(t)),
            crearCelda(fechaCorta(t.fecha)),
            crearCelda(t.product_id === null ? "—" : (productosPorId[t.product_id] ?? t.product_id)),
            crearCelda(t.patente ?? "—"),
            crearCelda(t.peso_neto === null ? "—" : t.peso_neto.toLocaleString("es-AR")),
            celdaDeFacturacion(t),
        );
        return fila;
    }));
}

// Total de todo lo que se ve (todas las empresas o la elegida), arriba junto a los filtros
async function cargarContador() {
    const pedido = ++ultimoPedidoContador;
    if (rangoInvalido(filtroDesde.value, filtroHasta.value)) {
        contador.textContent = "";
        return;
    }
    try {
        const resumen = await pedirJSON(`${API_TICKETS}resumen${consultaDePesadas(filtroEmpresa.value)}`);
        if (pedido === ultimoPedidoContador) contador.textContent = textoResumen(resumen);
    } catch (error) {
        console.error("Error al cargar el resumen:", error);
    }
}

// Con varias empresas: un bloque por empresa, o solo el de la elegida en el filtro
function armarBloques() {
    const ids = !variasEmpresas ? [null]
        : filtroEmpresa.value !== "" ? [Number(filtroEmpresa.value)]
        : Object.keys(empresasPorId).map(Number)
            .sort((a, b) => empresasPorId[a].localeCompare(empresasPorId[b]));
    bloques = ids.map(crearBloque);
    contenedorBloques.replaceChildren(...bloques.map((b) => b.raiz));
    for (const bloque of bloques) {
        cargarFacturas(bloque);
        cargarPesadas(bloque);
    }
    cargarContador();
}

async function cargarTodo() {
    try {
        const [proveedores, productos] = await Promise.all([pedirJSON(API_PROVEEDORES), pedirJSON(API_PRODUCTOS)]);
        productosPorId = Object.fromEntries(productos.map((p) => [p.id, p.name]));
        empresasPorId = Object.fromEntries(proveedores.map((p) => [p.id, p.name]));
        variasEmpresas = proveedores.length > 1;
        document.getElementById("nombre-proveedor").textContent =
            proveedores.length === 1 ? proveedores[0].name : `${proveedores.length} empresas`;
        if (variasEmpresas) {
            actualizarSelectFiltro(filtroEmpresa, "Todas las empresas", empresasPorId);
            document.getElementById("filtro-empresa-caja").style.display = "";
        }
    } catch (error) {
        console.error("Error al cargar las empresas:", error);
        // Sin la lista de empresas igual se muestra todo junto: el backend ya limita a las del cliente
    }
    armarBloques();
}

// Estado y fechas solo cambian las pesadas (vuelven a la primera página); la empresa cambia los bloques
function alCambiarFiltros() {
    for (const bloque of bloques) {
        bloque.pagina = 0;
        cargarPesadas(bloque);
    }
    cargarContador();
}

filtroEmpresa.addEventListener("change", armarBloques);
for (const filtro of [filtroEstado, filtroDesde, filtroHasta]) {
    filtro.addEventListener("change", alCambiarFiltros);
}
document.getElementById("btn-limpiar").addEventListener("click", () => {
    const cambiaEmpresa = filtroEmpresa.value !== "";
    filtroEmpresa.value = "";
    filtroEstado.value = "";
    filtroDesde.value = "";
    filtroHasta.value = "";
    if (cambiaEmpresa) armarBloques();
    else alCambiarFiltros();
});
document.getElementById("btn-logout").addEventListener("click", cerrarSesion);

if (accesoPermitido) {
    cargarTodo();
}
