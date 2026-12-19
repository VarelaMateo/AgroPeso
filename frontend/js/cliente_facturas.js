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
const tablaPesadas = document.getElementById("tabla-pesadas");

let empresasPorId = {};      // las que el backend le deja ver a este cliente
let variasEmpresas = false;  // con una sola, la columna y el filtro de empresa no se muestran
let productosPorId = {};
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
    if (t.facturado) td.appendChild(crearCartel(`Factura ${t.numero_factura}`, "cartel-azul"));
    else if (t.pagado) {
        const monto = t.monto_pagado.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        td.append(crearCartel("Pagada aparte", "cartel-verde"), ` ${t.metodo_pago} · $ ${monto}`);
    } else td.appendChild(crearCartel("No facturado", "cartel-rojo"));
    return td;
}

const pesos = (n) => `$ ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fechaCorta = (f) => f.split("-").reverse().join("/");

// Estado de cuenta: las facturas vigentes del cliente con lo que debe y lo que pagó.
// Sigue solo al filtro de empresa (con varias empresas, sin elegir una suma las de todas)
let ultimoPedidoFacturas = 0;
async function cargarFacturas() {
    const tabla = document.getElementById("tabla-facturas");
    const fila = (...celdas) => { const tr = document.createElement("tr"); tr.append(...celdas); return tr; };
    const columnas = variasEmpresas ? 7 : 6;
    const pedido = ++ultimoPedidoFacturas;
    let cuenta;
    try {
        cuenta = await pedirJSON(API_MIS_FACTURAS + consultaDeFiltros({ supplier_id: filtroEmpresa.value }));
    } catch (error) {
        if (pedido !== ultimoPedidoFacturas) return;
        console.error("Error al cargar las facturas:", error);
        const celda = crearCelda("No se pudieron cargar las facturas");
        celda.colSpan = columnas;
        celda.className = "centrado";
        tabla.replaceChildren(fila(celda));
        return;
    }
    if (pedido !== ultimoPedidoFacturas) return; // llegó una respuesta más nueva
    document.getElementById("estado-cuenta").textContent =
        `Debe ${pesos(cuenta.total_adeudado)} · Pagó ${pesos(cuenta.total_pagado)}`;
    if (cuenta.facturas.length === 0) {
        const celda = crearCelda(filtroEmpresa.value === "" ? "Todavía no hay facturas" : "Esa empresa no tiene facturas");
        celda.colSpan = columnas;
        celda.className = "centrado";
        tabla.replaceChildren(fila(celda));
        return;
    }
    tabla.replaceChildren(...cuenta.facturas.map((f) => {
        const estado = document.createElement("td");
        if (f.pagado) estado.append(crearCartel("Pagada", "cartel-verde"), ` ${f.metodo_pago}`);
        else estado.appendChild(crearCartel("Pendiente", "cartel-rojo"));
        const tr = fila(
            crearCelda(f.numero_factura),
            crearCelda(fechaCorta(f.fecha_factura)),
            crearCelda(`${fechaCorta(f.fecha_desde)} al ${fechaCorta(f.fecha_hasta)}`),
            crearCelda(f.cantidad_tickets),
            crearCelda(pesos(f.total)),
            estado,
        );
        if (variasEmpresas) tr.children[1].after(crearCelda(empresasPorId[f.supplier_id] ?? `Proveedor #${f.supplier_id}`));
        return tr;
    }));
}

function mostrarFilaUnica(texto) {
    const fila = document.createElement("tr");
    const celda = crearCelda(texto);
    celda.colSpan = variasEmpresas ? 7 : 6;
    celda.className = "centrado";
    fila.appendChild(celda);
    tablaPesadas.replaceChildren(fila);
}

// El backend filtra, pagina y ya devuelve solo lo de las empresas del cliente
function consultaDeLaTabla() {
    return consultaDeFiltros({
        supplier_id: filtroEmpresa.value,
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
        const sinFiltros = filtroEmpresa.value === "" && filtroEstado.value === "" && filtroDesde.value === "" && filtroHasta.value === "";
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
        if (variasEmpresas) {
            fila.children[1].after(crearCelda(empresasPorId[t.supplier_id] ?? `Proveedor #${t.supplier_id}`));
        }
        return fila;
    }));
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
            document.getElementById("columna-empresa").style.display = "";
            document.getElementById("columna-empresa-facturas").style.display = "";
        }
    } catch (error) {
        console.error("Error al cargar las pesadas:", error);
        mostrarFilaUnica("No se pudieron cargar las pesadas");
        cargarFacturas();
        return;
    }
    cargarFacturas(); // después de saber si hay varias empresas (columna "Empresa")
    await renderizar();
}

// Al cambiar un filtro se vuelve a la primera página
function alCambiarFiltros() {
    pagina = 0;
    renderizar();
}

for (const filtro of [filtroEmpresa, filtroEstado, filtroDesde, filtroHasta]) {
    filtro.addEventListener("change", alCambiarFiltros);
}
filtroEmpresa.addEventListener("change", cargarFacturas);
document.getElementById("paginador-anterior").addEventListener("click", () => { pagina--; renderizar(); });
document.getElementById("paginador-siguiente").addEventListener("click", () => { pagina++; renderizar(); });
document.getElementById("btn-limpiar").addEventListener("click", () => {
    filtroEmpresa.value = "";
    filtroEstado.value = "";
    filtroDesde.value = "";
    filtroHasta.value = "";
    alCambiarFiltros();
    cargarFacturas();
});
document.getElementById("btn-logout").addEventListener("click", cerrarSesion);

if (accesoPermitido) {
    cargarTodo(); // también carga el estado de cuenta
}
