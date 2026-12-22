// Usa de auth.js: API_BASE, obtenerSesion, borrarToken, cerrarSesion, fetchConToken
const API_TICKETS = `${API_BASE}/tickets/`;
const API_PROVEEDORES = `${API_BASE}/suppliers/`;
const API_PRODUCTOS = `${API_BASE}/products/`;
const PAGINA_LOGIN = "login.html";

// Guardia de rol (mismo patrón que admin.js)
const sesion = obtenerSesion();
const accesoPermitido = sesion !== null && sesion.rol === "cliente";

if (!accesoPermitido) {
    borrarToken();
    location.replace(PAGINA_LOGIN);
}

const buscador = document.getElementById("buscador");
const nombreProveedor = document.getElementById("nombre-proveedor");
const fechaHora = document.getElementById("fecha-hora");
const tablaTodos = document.getElementById("tabla-todos");
const tablaMes = document.getElementById("tabla-mes");

const statTotal = document.getElementById("stat-total");
const statVariacion = document.getElementById("stat-variacion");
const statAbiertas = document.getElementById("stat-abiertas");
const statNetoPromedio = document.getElementById("stat-neto-promedio");
const statNetoFiltrado = document.getElementById("stat-neto-filtrado");
const statCerradasFiltradas = document.getElementById("stat-cerradas-filtradas");
const filtroEmpresa = document.getElementById("filtro-empresa");
const filtroProducto = document.getElementById("filtro-producto");
const filtroDesde = document.getElementById("filtro-desde");
const filtroHasta = document.getElementById("filtro-hasta");
const avisoExportar = document.getElementById("aviso-exportar");

function rangoMesAnterior() {
    const hoy = new Date();
    return {
        desde: fechaLocalISO(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)),
        hasta: fechaLocalISO(new Date(hoy.getFullYear(), hoy.getMonth(), 0)), // día 0 = último del mes anterior
    };
}

let ticketsDelMes = [];
let resumenTotal = { cantidad: 0, abiertos: 0 };
let resumenMesAnterior = { cantidad: 0 };
let productosPorId = {};
let ticketsFiltrados = []; // la página que muestra "Todos los tickets"
let pagina = 0;
let ultimoPedido = 0;      // si cambian los filtros rápido, se descartan las respuestas viejas
let empresasPorId = {};      // las que el backend le deja ver a este cliente
let variasEmpresas = false;  // con una sola, la columna y el filtro de empresa no se muestran

let COLUMNAS_TODOS = 10;
let COLUMNAS_MES = 7;

// ---------- Utilidades ----------

function fechaLocalISO(d = new Date()) {
    const mes = String(d.getMonth() + 1).padStart(2, "0");
    const dia = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${mes}-${dia}`;
}

function formatoFecha(fecha) {
    return fecha.split("-").reverse().join("/");
}

// "20/11/2026 14:35"; los tickets anteriores a la hora muestran solo la fecha
function formatoFechaHora(t) {
    return t.hora ? `${formatoFecha(t.fecha)} ${t.hora.slice(0, 5)}` : formatoFecha(t.fecha);
}

function formatoPeso(valor) {
    return valor === null ? "—" : valor.toLocaleString("es-AR");
}

// El producto es opcional: sin producto se muestra "—"; si no está en el mapa, su id
function nombreProducto(productId) {
    if (productId === null) return "—";
    return productosPorId[productId] ?? productId;
}

function crearCelda(texto) {
    const td = document.createElement("td");
    td.textContent = texto;
    return td;
}

function crearCeldaEstado(estado) {
    const td = document.createElement("td");
    const etiqueta = document.createElement("span");
    etiqueta.className = { abierto: "w3-tag w3-round w3-orange", anulado: "w3-tag w3-round w3-grey" }[estado] ?? "w3-tag w3-round estado-cerrado";
    etiqueta.textContent = estado;
    td.appendChild(etiqueta);
    return td;
}

function mostrarFilaUnica(tbody, texto, columnas) {
    const fila = document.createElement("tr");
    const celda = document.createElement("td");
    celda.colSpan = columnas;
    celda.className = "w3-center";
    celda.textContent = texto;
    fila.appendChild(celda);
    tbody.replaceChildren(fila);
}

function actualizarEstadisticas() {
    const delMes = ticketsDelMes.filter((t) => t.estado !== "anulado");  // igual que el resumen del mes anterior
    const cantidadMesAnterior = resumenMesAnterior.cantidad;

    statTotal.textContent = resumenTotal.cantidad.toLocaleString("es-AR");

    if (cantidadMesAnterior === 0) {
        statVariacion.textContent = `${delMes.length} este mes`;
    } else {
        const variacion = Math.round(((delMes.length - cantidadMesAnterior) / cantidadMesAnterior) * 100);
        statVariacion.textContent = `${variacion >= 0 ? "+" : ""}${variacion}% vs. mes anterior`;
    }

    statAbiertas.textContent = resumenTotal.abiertos.toLocaleString("es-AR");

    const netos = delMes.filter((t) => t.peso_neto !== null).map((t) => t.peso_neto);
    statNetoPromedio.textContent = netos.length === 0
        ? "—"
        : `${Math.round(netos.reduce((a, b) => a + b, 0) / netos.length).toLocaleString("es-AR")} kg`;
}

// ---------- Encabezado ----------

function actualizarReloj() {
    fechaHora.textContent = new Date().toLocaleString("es-AR", {
        dateStyle: "short",
        timeStyle: "medium",
    });
}

function nombreEmpresa(supplierId) {
    return empresasPorId[supplierId] ?? `Proveedor #${supplierId}`;
}

async function cargarEmpresas() {
    try {
        const respuesta = await fetchConToken(API_PROVEEDORES);
        if (!respuesta.ok) throw new Error(`GET /suppliers/ respondió ${respuesta.status}`);
        const proveedores = await respuesta.json();
        empresasPorId = Object.fromEntries(proveedores.map((p) => [p.id, p.name]));
        nombreProveedor.textContent = proveedores.length === 1 ? proveedores[0].name : `${proveedores.length} empresas`;
        nombreProveedor.title = proveedores.map((p) => p.name).join(", ");

        variasEmpresas = proveedores.length > 1;
        if (!variasEmpresas) return;
        actualizarSelectFiltro(filtroEmpresa, "Todas las empresas", empresasPorId);
        COLUMNAS_TODOS = 11;
        COLUMNAS_MES = 8;
        for (const id of ["filtro-empresa-caja", "columna-empresa-todos", "columna-empresa-mes"]) {
            document.getElementById(id).style.display = "";
        }
    } catch (error) {
        console.error("Error al cargar las empresas:", error);
        nombreProveedor.textContent = sesion.username;
    }
}

// Si falla, las tablas muestran el id del producto en lugar del nombre
async function cargarProductos() {
    try {
        const respuesta = await fetchConToken(API_PRODUCTOS);
        if (!respuesta.ok) throw new Error(`GET /products/ respondió ${respuesta.status}`);
        const productos = await respuesta.json();
        productosPorId = Object.fromEntries(productos.map((p) => [p.id, p.name]));
        actualizarSelectFiltro(filtroProducto, "Todos los productos", productosPorId);
    } catch (error) {
        console.error("Error al cargar los productos:", error);
    }
}

// ---------- Tablas ----------

function filaTicketCompleta(t) {
    const fila = document.createElement("tr");
    fila.append(
        crearCelda(numeroDeTicket(t)),
        crearCelda(formatoFechaHora(t)),
        crearCelda(t.chofer),
        crearCelda(t.patente ?? "—"),
        crearCelda(nombreProducto(t.product_id)),
        crearCelda(formatoPeso(t.peso_tara)),
        crearCelda(formatoPeso(t.peso_bruto)),
        crearCelda(formatoPeso(t.peso_neto)),
        crearCeldaEstado(t.estado),
        crearCeldaSolicitudes(t)
    );
    if (variasEmpresas) fila.children[1].after(crearCelda(nombreEmpresa(t.supplier_id)));
    return fila;
}

function filaTicketMes(t) {
    const fila = document.createElement("tr");
    fila.append(
        crearCelda(numeroDeTicket(t)),
        crearCelda(formatoFechaHora(t)),
        crearCelda(t.patente ?? "—"),
        crearCelda(nombreProducto(t.product_id)),
        crearCelda(formatoPeso(t.peso_neto)),
        crearCeldaEstado(t.estado),
        crearCeldaSolicitudes(t)
    );
    if (variasEmpresas) fila.children[1].after(crearCelda(nombreEmpresa(t.supplier_id)));
    return fila;
}

function leerFiltros() {
    return {
        texto: buscador.value.trim(),
        supplierId: filtroEmpresa.value,
        productId: filtroProducto.value,
        desde: filtroDesde.value,
        hasta: filtroHasta.value,
    };
}

// Total neto de los tickets cerrados que pasan el filtro actual (todas las páginas)
function actualizarNetoFiltrado({ cerrados, neto_cerrado }) {
    statNetoFiltrado.textContent = `${neto_cerrado.toLocaleString("es-AR")} kg`;
    statCerradasFiltradas.textContent = `${cerrados} ${cerrados === 1 ? "pesada cerrada" : "pesadas cerradas"}`;
}

// El buscador mira patente y chofer; si se escribe una fecha (2026-11-20 o 20/11/2026) busca ese día
function consultaDeLaTabla(f) {
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(f.texto) ? f.texto
        : /^\d{2}\/\d{2}\/\d{4}$/.test(f.texto) ? f.texto.split("/").reverse().join("-") : null;
    if (dia === null) {
        return consultaDeFiltros({ buscar: f.texto, supplier_id: f.supplierId, product_id: f.productId, desde: f.desde, hasta: f.hasta });
    }
    return consultaDeFiltros({
        supplier_id: f.supplierId,
        product_id: f.productId,
        desde: f.desde > dia ? f.desde : dia,
        hasta: f.hasta !== "" && f.hasta < dia ? f.hasta : dia,
    });
}

async function dibujarTablaTodos() {
    const f = leerFiltros();
    const pedido = ++ultimoPedido;
    mostrarPaginador(0, 0);

    if (rangoInvalido(f.desde, f.hasta)) {
        ticketsFiltrados = [];
        actualizarNetoFiltrado({ cerrados: 0, neto_cerrado: 0 });
        mostrarFilaUnica(tablaTodos, "La fecha Desde es posterior a Hasta", COLUMNAS_TODOS);
        return;
    }

    try {
        const consulta = consultaDeLaTabla(f);
        const [lista, resumen] = await Promise.all([
            pedirJSON(`${API_TICKETS}${consulta}&limit=${POR_PAGINA}&offset=${pagina * POR_PAGINA}`),
            pedirJSON(`${API_TICKETS}resumen${consulta}`),
        ]);
        if (pedido !== ultimoPedido) return;
        ticketsFiltrados = lista;
        actualizarNetoFiltrado(resumen);

        if (resumenTotal.cantidad === 0) {
            mostrarFilaUnica(tablaTodos, "Todavía no hay pesadas registradas", COLUMNAS_TODOS);
        } else if (lista.length === 0) {
            mostrarFilaUnica(tablaTodos, "Ningún ticket coincide con los filtros", COLUMNAS_TODOS);
        } else {
            tablaTodos.replaceChildren(...lista.map(filaTicketCompleta));
            mostrarPaginador(pagina, resumen.cantidad);
        }
    } catch (error) {
        console.error("Error al cargar los tickets:", error);
        mostrarFilaUnica(tablaTodos, "No se pudo cargar el historial. ¿Está encendida la API?", COLUMNAS_TODOS);
    }
}

// Descarga todos los tickets que coinciden con los filtros, no solo la página visible (el backend ya limita a sus empresas)
async function descargarExcel() {
    const f = leerFiltros();
    let tickets = [];
    if (!rangoInvalido(f.desde, f.hasta)) {
        try {
            tickets = await pedirJSON(API_TICKETS + consultaDeLaTabla(f));
        } catch (error) {
            console.error("Error al exportar:", error);
            mostrarAvisoInline(avisoExportar, "No se pudieron traer los tickets para exportar");
            return;
        }
    }
    if (tickets.length === 0) {
        mostrarAvisoInline(avisoExportar, "No hay tickets para exportar con los filtros seleccionados");
        return;
    }
    const partes = ["MisPesadas"];
    if (f.supplierId !== "") partes.push(nombreEmpresa(f.supplierId));
    if (f.productId !== "") partes.push(productosPorId[f.productId]);

    const contenido = generarCSV(
        tickets,
        (t) => nombreEmpresa(t.supplier_id),
        (t) => nombreProducto(t.product_id),
    );
    descargarCSV(nombreDeArchivo(partes, f.desde, f.hasta, fechaLocalISO()), contenido);
}

function dibujarTablaMes() {
    const delMes = ticketsDelMes;

    if (delMes.length === 0) {
        mostrarFilaUnica(tablaMes, "No hay pesadas este mes", COLUMNAS_MES);
    } else {
        tablaMes.replaceChildren(...delMes.map(filaTicketMes));
    }
}

// Estadísticas y "Este mes" (solo trae el mes actual y los totales), después "Todos los tickets"
async function cargarTickets() {
    try {
        [ticketsDelMes, resumenTotal, resumenMesAnterior] = await Promise.all([
            pedirJSON(API_TICKETS + consultaDeFiltros({ desde: `${fechaLocalISO().slice(0, 7)}-01` })),
            pedirJSON(`${API_TICKETS}resumen`),
            pedirJSON(`${API_TICKETS}resumen${consultaDeFiltros(rangoMesAnterior())}`),
            cargarSolicitudes(),
        ]);
        actualizarEstadisticas();
        dibujarTablaMes();
    } catch (error) {
        console.error("Error al cargar los tickets:", error);
        const msg = "No se pudo cargar el historial. ¿Está encendida la API?";
        mostrarFilaUnica(tablaTodos, msg, COLUMNAS_TODOS);
        mostrarFilaUnica(tablaMes, msg, COLUMNAS_MES);
        return;
    }
    await dibujarTablaTodos();
}

// Al cambiar un filtro se vuelve a la primera página; el buscador espera a que se deje de escribir
function alCambiarFiltros() {
    pagina = 0;
    dibujarTablaTodos();
}

// ---------- Inicio ----------

document.getElementById("btn-salir").addEventListener("click", cerrarSesion);
document.getElementById("btn-buscar").addEventListener("click", () => buscador.focus());
let esperaBuscador = null;
buscador.addEventListener("input", () => {
    clearTimeout(esperaBuscador);
    esperaBuscador = setTimeout(alCambiarFiltros, 300);
});
for (const filtro of [filtroEmpresa, filtroProducto, filtroDesde, filtroHasta]) {
    filtro.addEventListener("change", alCambiarFiltros);
}
document.getElementById("paginador-anterior").addEventListener("click", () => { pagina--; dibujarTablaTodos(); });
document.getElementById("paginador-siguiente").addEventListener("click", () => { pagina++; dibujarTablaTodos(); });
document.getElementById("btn-limpiar-filtros").addEventListener("click", () => {
    buscador.value = "";
    filtroEmpresa.value = "";
    filtroProducto.value = "";
    filtroDesde.value = "";
    filtroHasta.value = "";
    alCambiarFiltros();
});
document.getElementById("btn-descargar").addEventListener("click", descargarExcel);

if (accesoPermitido) {
    actualizarReloj();
    setInterval(actualizarReloj, 1000);
    Promise.all([cargarEmpresas(), cargarProductos()]).then(cargarTickets); // los nombres tienen que estar antes de dibujar
}