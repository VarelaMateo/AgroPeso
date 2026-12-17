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

const filtroEstado = document.getElementById("filtro-estado");
const filtroDesde = document.getElementById("filtro-desde");
const filtroHasta = document.getElementById("filtro-hasta");
const contador = document.getElementById("contador");
const tablaPesadas = document.getElementById("tabla-pesadas");

let productosPorId = {};
let numeroDeFactura = {};  // factura_id -> número, para mostrarlo al lado de cada pesada facturada
let pagina = 0;
let ultimoPedido = 0;    // si cambian los filtros rápido, se descartan las respuestas viejas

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
    if (t.facturado) td.appendChild(crearCartel(`Factura ${numeroDeFactura[t.factura_id] ?? ""}`.trim(), "cartel-azul"));
    else if (t.pagado) {
        const monto = t.monto_pagado.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        td.append(crearCartel("Pagada aparte", "cartel-verde"), ` ${t.metodo_pago} · $ ${monto}`);
    } else td.appendChild(crearCartel("No facturado", "cartel-rojo"));
    return td;
}

const pesos = (n) => `$ ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fechaCorta = (f) => f.split("-").reverse().join("/");

// Estado de cuenta: las facturas vigentes del cliente con lo que debe y lo que pagó (no depende de los filtros)
async function cargarFacturas() {
    const tabla = document.getElementById("tabla-facturas");
    const fila = (...celdas) => { const tr = document.createElement("tr"); tr.append(...celdas); return tr; };
    let cuenta;
    try {
        cuenta = await pedirJSON(API_MIS_FACTURAS);
    } catch (error) {
        console.error("Error al cargar las facturas:", error);
        const celda = crearCelda("No se pudieron cargar las facturas");
        celda.colSpan = 6;
        celda.className = "centrado";
        tabla.replaceChildren(fila(celda));
        return;
    }
    numeroDeFactura = Object.fromEntries(cuenta.facturas.map((f) => [f.id, f.numero_factura]));
    document.getElementById("estado-cuenta").textContent =
        `Debe ${pesos(cuenta.total_adeudado)} · Pagó ${pesos(cuenta.total_pagado)}`;
    if (cuenta.facturas.length === 0) {
        const celda = crearCelda("Todavía no hay facturas");
        celda.colSpan = 6;
        celda.className = "centrado";
        tabla.replaceChildren(fila(celda));
        return;
    }
    tabla.replaceChildren(...cuenta.facturas.map((f) => {
        const estado = document.createElement("td");
        if (f.pagado) estado.append(crearCartel("Pagada", "cartel-verde"), ` ${f.metodo_pago}`);
        else estado.appendChild(crearCartel("Pendiente", "cartel-rojo"));
        return fila(
            crearCelda(f.numero_factura),
            crearCelda(fechaCorta(f.fecha_factura)),
            crearCelda(`${fechaCorta(f.fecha_desde)} al ${fechaCorta(f.fecha_hasta)}`),
            crearCelda(f.cantidad_tickets),
            crearCelda(pesos(f.total)),
            estado,
        );
    }));
}

function mostrarFilaUnica(texto) {
    const fila = document.createElement("tr");
    const celda = crearCelda(texto);
    celda.colSpan = 6;
    celda.className = "centrado";
    fila.appendChild(celda);
    tablaPesadas.replaceChildren(fila);
}

// El backend filtra, pagina y ya devuelve solo lo del proveedor del cliente
function consultaDeLaTabla() {
    return consultaDeFiltros({
        facturado: { si: "true", no: "false" }[filtroEstado.value],
        desde: filtroDesde.value,
        hasta: filtroHasta.value,
    });
}

async function renderizar() {
    const pedido = ++ultimoPedido;
    mostrarPaginador(0, 0);
    if (rangoInvalido(filtroDesde.value, filtroHasta.value)) {
        contador.textContent = "";
        mostrarFilaUnica("La fecha Desde es posterior a Hasta");
        return;
    }

    let visibles, resumen;
    try {
        const consulta = consultaDeLaTabla();
        [visibles, resumen] = await Promise.all([
            pedirJSON(`${API_TICKETS}${consulta}&limit=${POR_PAGINA}&offset=${pagina * POR_PAGINA}`),
            pedirJSON(`${API_TICKETS}resumen${consulta}`),
        ]);
    } catch (error) {
        console.error("Error al cargar las pesadas:", error);
        mostrarFilaUnica("No se pudieron cargar las pesadas");
        return;
    }
    if (pedido !== ultimoPedido) return;

    contador.textContent = `${resumen.cantidad} ${resumen.cantidad === 1 ? "pesada" : "pesadas"} · ` +
        `${resumen.neto_cerrado.toLocaleString("es-AR")} kg netos (cerradas)`;

    if (visibles.length === 0) {
        const sinFiltros = filtroEstado.value === "" && filtroDesde.value === "" && filtroHasta.value === "";
        mostrarFilaUnica(sinFiltros ? "Todavía no hay pesadas registradas" : "Ninguna pesada coincide con los filtros");
        return;
    }
    mostrarPaginador(pagina, resumen.cantidad);

    tablaPesadas.replaceChildren(...visibles.map((t) => {
        const fila = document.createElement("tr");
        fila.append(
            crearCelda(numeroDeTicket(t)),
            crearCelda(t.fecha.split("-").reverse().join("/")),
            crearCelda(t.product_id === null ? "—" : (productosPorId[t.product_id] ?? t.product_id)),
            crearCelda(t.patente ?? "—"),
            crearCelda(t.peso_neto === null ? "—" : t.peso_neto.toLocaleString("es-AR")),
            celdaDeFacturacion(t),
        );
        return fila;
    }));
}

async function cargarTodo() {
    const facturasCargadas = cargarFacturas();  // la tabla de pesadas necesita sus números
    try {
        const [proveedores, productos] = await Promise.all([pedirJSON(API_PROVEEDORES), pedirJSON(API_PRODUCTOS)]);
        productosPorId = Object.fromEntries(productos.map((p) => [p.id, p.name]));
        const mio = proveedores.find((p) => Number(p.id) === Number(sesion.supplier_id));
        document.getElementById("nombre-proveedor").textContent = mio ? mio.name : `Proveedor #${sesion.supplier_id}`;
    } catch (error) {
        console.error("Error al cargar las pesadas:", error);
        mostrarFilaUnica("No se pudieron cargar las pesadas");
        return;
    }
    await facturasCargadas;
    await renderizar();
}

// Al cambiar un filtro se vuelve a la primera página
function alCambiarFiltros() {
    pagina = 0;
    renderizar();
}

for (const filtro of [filtroEstado, filtroDesde, filtroHasta]) {
    filtro.addEventListener("change", alCambiarFiltros);
}
document.getElementById("paginador-anterior").addEventListener("click", () => { pagina--; renderizar(); });
document.getElementById("paginador-siguiente").addEventListener("click", () => { pagina++; renderizar(); });
document.getElementById("btn-limpiar").addEventListener("click", () => {
    filtroEstado.value = "";
    filtroDesde.value = "";
    filtroHasta.value = "";
    alCambiarFiltros();
});
document.getElementById("btn-logout").addEventListener("click", cerrarSesion);

if (accesoPermitido) cargarTodo();
