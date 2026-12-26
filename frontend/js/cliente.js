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
const tablaTickets = document.getElementById("tabla-tickets");
const tituloTabla = document.querySelector("#titulo-tabla b");

const statTotal = document.getElementById("stat-total");
const statVariacion = document.getElementById("stat-variacion");
const statAbiertas = document.getElementById("stat-abiertas");
const statNetoPromedio = document.getElementById("stat-neto-promedio");
const estadisticasEmpresa = document.getElementById("estadisticas-empresa");
const statFiltradas = document.getElementById("stat-filtradas");
const filtroEmpresa = document.getElementById("filtro-empresa");
const filtroEmpresaTexto = document.getElementById("filtro-empresa-texto");
const filtroEmpresaOpciones = document.getElementById("filtro-empresa-opciones");
const filtroProducto = document.getElementById("filtro-producto");
const filtroDesde = document.getElementById("filtro-desde");
const filtroHasta = document.getElementById("filtro-hasta");
const avisoExportar = document.getElementById("aviso-exportar");

function inicioDeMes() {
    return `${fechaLocalISO().slice(0, 7)}-01`;
}

function rangoMesAnterior() {
    const hoy = new Date();
    return {
        desde: fechaLocalISO(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)),
        hasta: fechaLocalISO(new Date(hoy.getFullYear(), hoy.getMonth(), 0)), // día 0 = último del mes anterior
    };
}

let productosPorId = {};
let pagina = 0;
let ultimoPedido = 0;      // si cambian los filtros rápido, se descartan las respuestas viejas
let ultimoPedidoEstadisticas = 0;
let empresasPorId = {};      // las que el backend le deja ver a este cliente
let variasEmpresas = false;  // con una sola, la columna y el filtro de empresa no se muestran

let COLUMNAS = 10;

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

function actualizarEstadisticas(resumenMes, resumenTotal, resumenMesAnterior) {
    const cantidadMesAnterior = resumenMesAnterior.cantidad;

    statTotal.textContent = resumenTotal.cantidad.toLocaleString("es-AR");

    if (cantidadMesAnterior === 0) {
        statVariacion.textContent = `${resumenMes.cantidad} este mes`;
    } else {
        const variacion = Math.round(((resumenMes.cantidad - cantidadMesAnterior) / cantidadMesAnterior) * 100);
        statVariacion.textContent = `${variacion >= 0 ? "+" : ""}${variacion}% vs. mes anterior`;
    }

    statAbiertas.textContent = resumenTotal.abiertos.toLocaleString("es-AR");

    statNetoPromedio.textContent = resumenMes.cerrados === 0
        ? "—"
        : `${Math.round(resumenMes.neto_cerrado / resumenMes.cerrados).toLocaleString("es-AR")} kg`;
}

// Total, abiertas y promedio de las empresas tildadas (ninguna = todas). Los demás filtros no las cambian
async function cargarEstadisticas() {
    const pedido = ++ultimoPedidoEstadisticas;
    const supplier_id = empresasElegidas();
    const resumen = (fechas) => pedirJSON(`${API_TICKETS}resumen${consultaDeFiltros({ supplier_id, ...fechas })}`);
    try {
        const resumenes = await Promise.all([resumen({ desde: inicioDeMes() }), resumen({}), resumen(rangoMesAnterior())]);
        if (pedido !== ultimoPedidoEstadisticas) return;
        actualizarEstadisticas(...resumenes);
    } catch (error) {
        if (pedido !== ultimoPedidoEstadisticas) return;
        console.error("Error al cargar las estadísticas:", error);
        // Mejor sin dato que con los números de la empresa anterior
        for (const stat of [statTotal, statAbiertas, statNetoPromedio]) stat.textContent = "—";
        statVariacion.textContent = "";
    }
    estadisticasEmpresa.textContent = supplier_id.length === 0 ? "Todas las empresas"
        : supplier_id.map(nombreEmpresa).join(", ");
}

// ---------- Filtro de empresas (una o varias) ----------

function armarFiltroEmpresas() {
    const pares = Object.entries(empresasPorId).sort((a, b) => a[1].localeCompare(b[1]));
    filtroEmpresaOpciones.replaceChildren(...pares.map(([id, nombre]) => {
        const casilla = document.createElement("input");
        casilla.type = "checkbox";
        casilla.value = id;
        const etiqueta = document.createElement("label");
        etiqueta.append(casilla, nombre);
        return etiqueta;
    }));
}

// Ids de las empresas tildadas; ninguna tildada es lo mismo que todas
function empresasElegidas() {
    return [...filtroEmpresaOpciones.querySelectorAll("input:checked")].map((c) => c.value);
}

function actualizarTextoEmpresas() {
    const ids = empresasElegidas();
    filtroEmpresaTexto.textContent = ids.length === 0 ? "Todas las empresas"
        : ids.length === 1 ? nombreEmpresa(ids[0]) : `${ids.length} empresas`;
}

// ---------- Fechas rápidas ----------

const FECHAS_RAPIDAS = {
    "btn-fecha-todas": () => ({ desde: "", hasta: "" }),
    "btn-fecha-mes": () => ({ desde: inicioDeMes(), hasta: "" }),
    "btn-fecha-hoy": () => ({ desde: fechaLocalISO(), hasta: fechaLocalISO() }),
};

function elegirFechas({ desde, hasta }) {
    if (fechaEscrita() !== null) buscador.value = ""; // una fecha en el buscador taparía a la del botón
    filtroDesde.value = desde;
    filtroHasta.value = hasta;
    alCambiarFiltros();
}

// Marca el botón que corresponde a las fechas en uso (ninguno si se eligió otro rango a mano)
function marcarFechaRapida(f) {
    for (const [id, fechas] of Object.entries(FECHAS_RAPIDAS)) {
        const { desde, hasta } = fechas();
        document.getElementById(id).setAttribute("aria-pressed", String(f.desde === desde && f.hasta === hasta));
    }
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
        armarFiltroEmpresas();
        COLUMNAS = 11;
        for (const id of ["filtro-empresa-caja", "columna-empresa", "estadisticas-titulo"]) {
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

function filaTicket(t) {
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

// El día escrito en el buscador (2026-11-20 o 20/11/2026) como "YYYY-MM-DD"; null si no es una fecha
function fechaEscrita() {
    const texto = buscador.value.trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(texto) ? texto
        : /^\d{2}\/\d{2}\/\d{4}$/.test(texto) ? texto.split("/").reverse().join("-") : null;
}

// El buscador mira patente y chofer; si se escribe una fecha busca ese día, en lugar de Desde y Hasta
function leerFiltros() {
    const dia = fechaEscrita();
    return {
        texto: dia === null ? buscador.value.trim() : "",
        supplierIds: empresasElegidas(),
        productId: filtroProducto.value,
        desde: dia ?? filtroDesde.value,
        hasta: dia ?? filtroHasta.value,
    };
}

// "Tickets de Maíz de Don Ramón SRL desde 01/11": lo que se eligió en los filtros
function tituloDeFiltros(f) {
    const dia = (fecha) => formatoFecha(fecha).replace(`/${new Date().getFullYear()}`, ""); // el año solo si es otro
    const partes = ["Tickets"];
    if (f.productId !== "") partes.push(`de ${nombreProducto(f.productId)}`);
    if (f.supplierIds.length > 2) partes.push(`de ${f.supplierIds.length} empresas`);
    else if (f.supplierIds.length > 0) partes.push(`de ${f.supplierIds.map(nombreEmpresa).join(" y ")}`);
    if (f.texto !== "") partes.push(`con "${f.texto}"`);
    if (f.desde === inicioDeMes() && f.hasta === "") partes.push("del mes");
    else if (f.desde === fechaLocalISO() && f.hasta === f.desde) partes.push("de hoy");
    else if (f.desde !== "" && f.desde === f.hasta) partes.push(`del ${dia(f.desde)}`);
    else {
        if (f.desde !== "") partes.push(`desde ${dia(f.desde)}`);
        if (f.hasta !== "") partes.push(`hasta ${dia(f.hasta)}`);
    }
    return partes.length === 1 ? "Todos los tickets" : partes.join(" ");
}

function consultaDeLaTabla(f) {
    return consultaDeFiltros({ buscar: f.texto, supplier_id: f.supplierIds, product_id: f.productId, desde: f.desde, hasta: f.hasta });
}

async function dibujarTabla() {
    const f = leerFiltros();
    const pedido = ++ultimoPedido;
    mostrarPaginador(0, 0);
    const esDelMes = f.desde === inicioDeMes() && f.hasta === "";
    tituloTabla.textContent = tituloDeFiltros(f);
    marcarFechaRapida(f);

    if (rangoInvalido(f.desde, f.hasta)) {
        statFiltradas.textContent = "0";
        mostrarFilaUnica(tablaTickets, "La fecha Desde es posterior a Hasta", COLUMNAS);
        return;
    }

    try {
        const consulta = consultaDeLaTabla(f);
        const [lista, resumen] = await Promise.all([
            pedirJSON(`${API_TICKETS}${consulta}&limit=${POR_PAGINA}&offset=${pagina * POR_PAGINA}`),
            pedirJSON(`${API_TICKETS}resumen${consulta}`),
        ]);
        if (pedido !== ultimoPedido) return;
        statFiltradas.textContent = resumen.cantidad.toLocaleString("es-AR"); // todas las páginas, sin las anuladas

        const sinFiltros = Object.values(f).every((valor) => valor.length === 0);
        if (sinFiltros && lista.length === 0 && pagina === 0) {
            mostrarFilaUnica(tablaTickets, "Todavía no hay pesadas registradas", COLUMNAS);
        } else if (lista.length === 0) {
            mostrarFilaUnica(tablaTickets, esDelMes
                ? "Ningún ticket de este mes coincide. Para ver los anteriores, tocá Todas"
                : "Ningún ticket coincide con los filtros", COLUMNAS);
        } else {
            tablaTickets.replaceChildren(...lista.map(filaTicket));
            tablaTickets.closest(".panel-tabla").scrollTop = 0; // al pasar de página se arranca desde arriba
            mostrarPaginador(pagina, resumen.cantidad);
        }
    } catch (error) {
        console.error("Error al cargar los tickets:", error);
        mostrarFilaUnica(tablaTickets, "No se pudo cargar el historial. ¿Está encendida la API?", COLUMNAS);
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
    if (f.supplierIds.length > 2) partes.push(`${f.supplierIds.length} empresas`);
    else partes.push(...f.supplierIds.map(nombreEmpresa));
    if (f.productId !== "") partes.push(productosPorId[f.productId]);

    const contenido = generarCSV(
        tickets,
        (t) => nombreEmpresa(t.supplier_id),
        (t) => nombreProducto(t.product_id),
    );
    descargarCSV(nombreDeArchivo(partes, f.desde, f.hasta, fechaLocalISO()), contenido);
}

async function cargarTickets() {
    await cargarSolicitudes(); // antes de dibujar: cada fila muestra las suyas
    await Promise.all([cargarEstadisticas(), dibujarTabla()]);
}

// Al cambiar un filtro se vuelve a la primera página; el buscador espera a que se deje de escribir
function alCambiarFiltros() {
    pagina = 0;
    dibujarTabla();
}

function alCambiarEmpresas() {
    actualizarTextoEmpresas();
    cargarEstadisticas();
    alCambiarFiltros();
}

// ---------- Inicio ----------

document.getElementById("btn-salir").addEventListener("click", cerrarSesion);
document.getElementById("btn-buscar").addEventListener("click", () => buscador.focus());
let esperaBuscador = null;
buscador.addEventListener("input", () => {
    clearTimeout(esperaBuscador);
    esperaBuscador = setTimeout(alCambiarFiltros, 300);
});
filtroEmpresaOpciones.addEventListener("change", alCambiarEmpresas);
// El desplegable de empresas se cierra al tocar afuera o con Escape
document.addEventListener("click", (e) => { if (!filtroEmpresa.contains(e.target)) filtroEmpresa.open = false; });
filtroEmpresa.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    filtroEmpresa.open = false;
    filtroEmpresa.querySelector("summary").focus();
});
for (const [id, fechas] of Object.entries(FECHAS_RAPIDAS)) {
    document.getElementById(id).addEventListener("click", () => elegirFechas(fechas()));
}
for (const filtro of [filtroProducto, filtroDesde, filtroHasta]) {
    filtro.addEventListener("change", alCambiarFiltros);
}
document.getElementById("paginador-anterior").addEventListener("click", () => { pagina--; dibujarTabla(); });
document.getElementById("paginador-siguiente").addEventListener("click", () => { pagina++; dibujarTabla(); });
document.getElementById("btn-limpiar-filtros").addEventListener("click", () => {
    buscador.value = "";
    for (const casilla of filtroEmpresaOpciones.querySelectorAll("input")) casilla.checked = false;
    filtroProducto.value = "";
    filtroDesde.value = "";
    filtroHasta.value = "";
    alCambiarEmpresas();
});
document.getElementById("btn-descargar").addEventListener("click", descargarExcel);

if (accesoPermitido) {
    filtroDesde.value = ""; // la tabla arranca con todas las pesadas (sin lo que recuerde el navegador al recargar)
    filtroHasta.value = "";
    actualizarReloj();
    setInterval(actualizarReloj, 1000);
    Promise.all([cargarEmpresas(), cargarProductos()]).then(cargarTickets); // los nombres tienen que estar antes de dibujar
}