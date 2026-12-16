const API = API_BASE; // definido en auth.js
const API_TICKETS = `${API}/tickets/`;
const API_PROVEEDORES = `${API}/suppliers/`;
const API_PRODUCTOS = `${API}/products/`;
const API_USUARIOS = `${API}/users/`;
const PAGINA_LOGIN = "login.html";

// Guardia de rol. obtenerSesion, borrarToken y fetchConToken vienen de auth.js
const sesion = obtenerSesion();
const accesoPermitido = sesion !== null && (sesion.rol === "admin" || sesion.rol === "empleado");
const esEmpleado = accesoPermitido && sesion.rol === "empleado";

if (!accesoPermitido) {
    borrarToken();
    location.replace(PAGINA_LOGIN);
}

// Elementos y estado

const form = document.getElementById("form-pesaje");
const mensaje = document.getElementById("mensaje");
const botonSubmit = form.querySelector("button[type='submit']");
const tablaHistorial = document.getElementById("tabla-historial");
const tituloTabla = document.getElementById("titulo-tabla");
const buscador = document.getElementById("buscador");
const selectProveedores = document.getElementById("supplier_id");
const selectProductos = document.getElementById("product_id");
const statTicketsMes = document.getElementById("stat-tickets-mes");
const listaTopProveedores = document.getElementById("lista-top-proveedores");
const filtroProveedor = document.getElementById("filtro-proveedor");
const filtroProducto = document.getElementById("filtro-producto");
const filtroDesde = document.getElementById("filtro-desde");
const filtroHasta = document.getElementById("filtro-hasta");
const avisoExportar = document.getElementById("aviso-exportar");

let ticketsDelMes = [];  // para las estadísticas
let proveedoresPorId = {};
let productosPorId = {};
let ticketsVisibles = []; // la página que muestra la tabla
let pagina = 0;
let ultimoPedido = 0;     // si cambian los filtros rápido, se descartan las respuestas viejas


// Utilidades 

function mostrarMensaje(texto, tipo) {
    mensaje.textContent = texto;
    const color = tipo === "ok" ? "w3-pale-green w3-border-green" : "w3-pale-red w3-border-red";
    mensaje.className = `w3-panel w3-leftbar ${color}`;
    mensaje.style.display = "block";
}

function textoDeError(detail){
    if (typeof detail === "string") return detail;
    if(Array.isArray(detail)) {
        return detail.map((e) => `${e.loc[e.loc.length - 1]}: ${e.msg}`).join(" | ");
    }
    return "Error desconocido";
}

// Fecha local en formato YYYY-MM-DD
function fechaDeHoy() {
    const d = new Date();
    const mes = String(d.getMonth() + 1).padStart(2, "0");
    const dia = String(d.getDate()).padStart(2, "0");

    return `${d.getFullYear()}-${mes}-${dia}`;
}

function formatoFecha(fecha){
    return fecha.split("-").reverse().join("/");
}

// Hora local en formato HH:MM
function horaActual() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// Mismo control que TicketService.validar_hora: hoy, la hora no puede haber llegado todavía ("HH:MM" se compara como texto)
function horaFutura(fecha, hora) {
    return fecha === fechaDeHoy() && Boolean(hora) && hora.slice(0, 5) > horaActual();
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
    const etiqueta = document.createElement("span")
    etiqueta.className = { abierto: "w3-tag w3-orange", anulado: "w3-tag w3-grey" }[estado] ?? "w3-tag w3-green";
    etiqueta.textContent = estado;
    td.appendChild(etiqueta);

    return td;
}

function crearBotonAccion(texto, color, alHacerClic) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `w3-button w3-small w3-round-xxlarge ${color}`;
    btn.style.margin = "2px";
    btn.textContent = texto;
    btn.addEventListener("click", alHacerClic);
    return btn;
}

function crearCeldaAcciones(ticket) {
    const celda = document.createElement("td");
    celda.style.whiteSpace = "nowrap";
    if (ticket.estado === "abierto") {
        celda.appendChild(crearBotonAccion("Cerrar", "w3-green", () => cerrarTicket(ticket.id, numeroDeTicket(ticket))));
    }
    // Un ticket facturado no se edita ni se anula: para corregirlo hay que anular la factura primero
    if (!ticket.facturado && ticket.estado !== "anulado") {
        celda.appendChild(crearBotonAccion("Editar", "w3-light-grey", () => abrirModalEditar(ticket)));
        celda.appendChild(crearBotonAccion("Anular", "w3-red", () => anularTicket(ticket.id, numeroDeTicket(ticket))));
    }
    if (ticket.estado === "anulado") celda.title = `Anulado por ${ticket.anulado_por}: ${ticket.motivo_anulacion}`;

    return celda;
}

function mostrarFilaUnica(texto, tbody = tablaHistorial, columnas = 11) {
    const fila = document.createElement("tr");
    const celda = document.createElement("td");
    celda.colSpan = columnas;
    celda.className = "w3-center";
    celda.textContent = texto;
    fila.appendChild(celda);
    tbody.replaceChildren(fila);
}

// ---------- Modal (reemplaza prompt y alert) ----------

const modal = document.getElementById("modal");
const modalTitulo = document.getElementById("modal-titulo");
const modalTexto = document.getElementById("modal-texto");
const modalCampo = document.getElementById("modal-campo");
const modalInput = document.getElementById("modal-input");
const modalError = document.getElementById("modal-error");
const modalForm = document.getElementById("modal-form");
const modalCancelar = document.getElementById("modal-cancelar");
const modalAceptar = document.getElementById("modal-aceptar");

let resolverModal = null;
let validacionModal = null;

function cerrarModal(valor) {
    modal.style.display = "none";
    const resolver = resolverModal;
    resolverModal = null;
    validacionModal = null;
    if (resolver) resolver(valor);
}

function abrirModal({ titulo, texto = "", conCampo = false, tipo = "text", placeholder = "", valor = "",
                      validar = null, textoAceptar = "Aceptar", conCancelar = true }) {
    modalTitulo.textContent = titulo;
    modalTexto.textContent = texto;
    modalCampo.style.display = conCampo ? "block" : "none";
    modalInput.type = tipo;
    modalInput.placeholder = placeholder;
    modalInput.value = valor;
    modalError.style.display = "none";
    modalAceptar.textContent = textoAceptar;
    modalCancelar.style.display = conCancelar ? "inline-block" : "none";
    validacionModal = validar;
    modal.style.display = "block";
    setTimeout(() => (conCampo ? modalInput : modalAceptar).focus(), 50);

    return new Promise((resolver) => { resolverModal = resolver; });
}

// Devuelve el texto ingresado, o null si se cancela
function pedirDato(opciones) {
    return abrirModal({ ...opciones, conCampo: true });
}

// Muestra un mensaje con un solo botón
function avisar(texto, titulo = "Aviso") {
    return abrirModal({ titulo, texto, conCancelar: false });
}

function validarEnteroPositivo(valor) {
    return /^\d+$/.test(valor) && Number(valor) > 0 ? null : "Ingresá un número entero mayor a 0";
}

modalForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const valor = modalInput.value.trim();
    if (validacionModal) {
        const error = validacionModal(valor);
        if (error) {
            modalError.textContent = error;
            modalError.style.display = "block";
            return;
        }
    }
    cerrarModal(valor);
});

modalCancelar.addEventListener("click", () => cerrarModal(null));
modal.addEventListener("click", (event) => {
    if (event.target === modal) cerrarModal(null); // clic en el fondo oscuro
});
document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (modal.style.display === "block") cerrarModal(null);
    else if (modalCliente.style.display === "block") cerrarModalCliente();
    else if (modalEmpleado.style.display === "block") cerrarModalEmpleado();
    else if (modalEditar.style.display === "block") cerrarModalEditar();
    else if (modalLista.style.display === "block") cerrarLista();
});


// Tabla (filtra y pagina el backend)

function leerFiltros() {
    return {
        texto: buscador.value.trim(),
        supplierId: filtroProveedor.value,
        productId: filtroProducto.value,
        desde: filtroDesde.value,
        hasta: filtroHasta.value,
    };
}

function hayFiltrosActivos(f) {
    return Object.values(f).some((valor) => valor !== "");
}

// El buscador mira patente, chofer y nombre del proveedor
function consultaDeLaTabla(f) {
    return consultaDeFiltros({ buscar: f.texto, supplier_id: f.supplierId, product_id: f.productId, desde: f.desde, hasta: f.hasta });
}

async function renderizarTabla() {
    const filtros = leerFiltros();
    const pedido = ++ultimoPedido;
    mostrarPaginador(0, 0);

    if (rangoInvalido(filtros.desde, filtros.hasta)) {
        tituloTabla.textContent = "Resultado de los filtros";
        ticketsVisibles = [];
        mostrarFilaUnica("La fecha Desde es posterior a Hasta");
        return;
    }

    try {
        if (!hayFiltrosActivos(filtros)) {
            const hoy = fechaDeHoy();
            const lista = await pedirJSON(API_TICKETS + consultaDeFiltros({ estado: "abierto", desde: hoy, hasta: hoy }));
            if (pedido !== ultimoPedido) return;
            ticketsVisibles = lista;
            tituloTabla.textContent = "Lista de tickets abiertos de hoy";
        } else {
            // Con filtros se miran todos los tickets, abiertos y cerrados
            const consulta = consultaDeLaTabla(filtros);
            const [lista, resumen] = await Promise.all([
                pedirJSON(`${API_TICKETS}${consulta}&limit=${POR_PAGINA}&offset=${pagina * POR_PAGINA}`),
                pedirJSON(`${API_TICKETS}resumen${consulta}`),
            ]);
            if (pedido !== ultimoPedido) return;
            ticketsVisibles = lista;
            const n = resumen.cantidad;
            tituloTabla.textContent = `Resultado de los filtros (${n} ${n === 1 ? "ticket" : "tickets"})`;
            mostrarPaginador(pagina, n);
        }
    } catch (error) {
        console.error("Error al cargar los tickets: ", error);
        ticketsVisibles = [];
        mostrarFilaUnica("No se pudo cargar la lista");
        return;
    }

    const tickets = ticketsVisibles;
    if (tickets.length === 0) {
        mostrarFilaUnica(hayFiltrosActivos(filtros)
            ? "Ningun ticket coincide con los filtros" : "No hay tickets abiertos hoy");
        return;
    }

    const filas = tickets.map((t) => {
        const fila = document.createElement("tr");
        fila.append(
            crearCelda(numeroDeTicket(t)),
            crearCelda(formatoFechaHora(t)),
            crearCelda(t.chofer),
            crearCelda(t.patente ?? "—"),
            crearCelda(proveedoresPorId[t.supplier_id] ?? t.supplier_id),
            crearCelda(nombreProducto(t.product_id)),
            crearCelda(formatoPeso(t.peso_tara)),
            crearCelda(formatoPeso(t.peso_bruto)),
            crearCelda(formatoPeso(t.peso_neto)),
            crearCeldaEstado(t.estado),
            crearCeldaAcciones(t)
        );
        return fila;
    });
    tablaHistorial.replaceChildren(...filas);
}

// Estadísticas del mes (se calculan con la misma lista que ya trae la API)
function renderizarEstadisticas() {
    const mes = fechaDeHoy().slice(0, 7); // "YYYY-MM"
    const delMes = ticketsDelMes.filter((t) => t.estado !== "anulado");

    statTicketsMes.textContent = `${delMes.length} ${delMes.length === 1 ? "ticket" : "tickets"}`;

    const conteo = {};
    for (const t of delMes) conteo[t.supplier_id] = (conteo[t.supplier_id] ?? 0) + 1;

    const top = Object.entries(conteo)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3);

    if (top.length === 0) {
        const vacio = document.createElement("p");
        vacio.className = "w3-text-grey w3-small";
        vacio.textContent = "Sin tickets este mes";
        listaTopProveedores.replaceChildren(vacio);
        return;
    }

    const filas = top.map(([supplierId, cantidad]) => {
        const fila = document.createElement("div");
        fila.className = "w3-row w3-margin-bottom";

        const nombre = document.createElement("span");
        nombre.className = "w3-col s9 w3-text-grey";
        nombre.textContent = proveedoresPorId[supplierId] ?? `Proveedor ${supplierId}`;

        const total = document.createElement("span");
        total.className = "w3-col s3 w3-right-align";
        total.textContent = cantidad;

        fila.append(nombre, total);
        return fila;
    });
    listaTopProveedores.replaceChildren(...filas);
}

// Recarga las estadísticas (solo trae el mes actual) y la tabla
async function cargarTickets() {
    try {
        ticketsDelMes = await pedirJSON(API_TICKETS + consultaDeFiltros({ desde: `${fechaDeHoy().slice(0, 7)}-01` }));
        renderizarEstadisticas();
    } catch(error) {
        console.error("Error al cargar las estadísticas: ", error);
    }
    await renderizarTabla();
}

// Al cambiar un filtro se vuelve a la primera página; el buscador espera a que se deje de escribir
function alCambiarFiltros() {
    pagina = 0;
    renderizarTabla();
}

let esperaBuscador = null;
buscador.addEventListener("input", () => {
    clearTimeout(esperaBuscador);
    esperaBuscador = setTimeout(alCambiarFiltros, 300);
});
for (const filtro of [filtroProveedor, filtroProducto, filtroDesde, filtroHasta]) {
    filtro.addEventListener("change", alCambiarFiltros);
}
document.getElementById("paginador-anterior").addEventListener("click", () => { pagina--; renderizarTabla(); });
document.getElementById("paginador-siguiente").addEventListener("click", () => { pagina++; renderizarTabla(); });

document.getElementById("btn-limpiar-filtros").addEventListener("click", () => {
    buscador.value = "";
    filtroProveedor.value = "";
    filtroProducto.value = "";
    filtroDesde.value = "";
    filtroHasta.value = "";
    alCambiarFiltros();
});

// Exportar: sin filtros, la lista de hoy; con filtros, todos los que coinciden (no solo la página visible)
async function exportarExcel() {
    const f = leerFiltros();
    let tickets = ticketsVisibles;
    if (hayFiltrosActivos(f) && !rangoInvalido(f.desde, f.hasta)) {
        try {
            tickets = await pedirJSON(API_TICKETS + consultaDeLaTabla(f));
        } catch (error) {
            console.error("Error al exportar: ", error);
            mostrarAvisoInline(avisoExportar, "No se pudieron traer los tickets para exportar");
            return;
        }
    }
    if (tickets.length === 0) {
        mostrarAvisoInline(avisoExportar, "No hay tickets para exportar con los filtros seleccionados");
        return;
    }
    const partes = [NOMBRE_EMPRESA, f.supplierId === "" ? "General" : proveedoresPorId[f.supplierId]];
    if (f.productId !== "") partes.push(productosPorId[f.productId]);

    const contenido = generarCSV(
        tickets,
        (t) => proveedoresPorId[t.supplier_id] ?? t.supplier_id,
        (t) => nombreProducto(t.product_id),
    );
    descargarCSV(nombreDeArchivo(partes, f.desde, f.hasta, fechaDeHoy()), contenido);
}

document.getElementById("btn-exportar").addEventListener("click", exportarExcel);

// Proveedores

function crearOpcion(valor, texto, esPlaceholder = false) {
    const opcion = document.createElement("option");
    opcion.value = valor;
    opcion.textContent = texto;
    if (esPlaceholder) {
        opcion.disabled = true;
        opcion.defaultSelected = true; //form.reset() vuelve a esta opcn
    }

    return opcion;
}

async function cargarProveedores() {
    try{
        const respuesta = await fetchConToken(API_PROVEEDORES);
        if (!respuesta.ok) throw new Error (`Error ${respuesta.status}`);
        const proveedores = await respuesta.json();

        proveedoresPorId = Object.fromEntries(proveedores.map((p) => [p.id, p.name]));
        const textoInicial = proveedores.length === 0 ? "No hay proveedores cargados" : "Elegí un proveedor";
        const opciones = [crearOpcion("", textoInicial, true)];
        for (const p of proveedores) opciones.push(crearOpcion(p.id, p.name));
        selectProveedores.replaceChildren(...opciones);
        actualizarSelectFiltro(filtroProveedor, "Todos los proveedores", proveedoresPorId);
    } catch (error) {
        console.error("Error al cargar los proveedores: ", error);
        selectProveedores.replaceChildren(crearOpcion("", "No se pudieron cargar los proveedores", true));
    }
}

// Productos

async function cargarProductos() {
    try {
        const respuesta = await fetchConToken(API_PRODUCTOS);
        if (!respuesta.ok) throw new Error(`Error ${respuesta.status}`);
        const productos = await respuesta.json();

        productosPorId = Object.fromEntries(productos.map((p) => [p.id, p.name]));
        actualizarSelectFiltro(filtroProducto, "Todos los productos", productosPorId);

        // El producto es opcional: la primera opción se puede elegir y envía null
        const sinProducto = crearOpcion("", productos.length === 0 ? "No hay productos cargados" : "Sin producto");
        sinProducto.defaultSelected = true; // form.reset() vuelve a esta opción
        const opciones = [sinProducto];
        for (const p of productos) opciones.push(crearOpcion(p.id, p.name));
        selectProductos.replaceChildren(...opciones);
    } catch (error) {
        console.error("Error al cargar los productos: ", error);
        selectProductos.replaceChildren(crearOpcion("", "No se pudieron cargar los productos", true));
    }
}

// Proveedores y productos: la misma lista sirve para agregar, renombrar y borrar

const modalLista = document.getElementById("modal-lista");
const listaTitulo = document.getElementById("lista-titulo");
const listaItems = document.getElementById("lista-items");

const CATALOGOS = {
    proveedor: { titulo: "Proveedores", nombre: "proveedor", api: API_PROVEEDORES, placeholder: "Ej: Berg",
                 porId: () => proveedoresPorId, recargar: cargarProveedores },
    producto: { titulo: "Productos", nombre: "producto", api: API_PRODUCTOS, placeholder: "Ej: Soja",
                porId: () => productosPorId, recargar: cargarProductos },
};
let catalogo = null; // el que está abierto

function validarNombre(v) {
    if (v === "") return "El nombre es obligatorio";
    if (v.length > 200) return "Máximo 200 caracteres";
    return null;
}

function renderizarLista() {
    const items = Object.entries(catalogo.porId()).sort((a, b) => a[1].localeCompare(b[1]));
    if (items.length === 0) return mostrarFilaUnica(`No hay ${catalogo.titulo.toLowerCase()} cargados`, listaItems, 2);

    const filas = items.map(([id, nombre]) => {
        const fila = document.createElement("tr");
        const acciones = document.createElement("td");
        acciones.className = "w3-right-align";
        acciones.style.whiteSpace = "nowrap";
        // El empleado solo agrega: renombrar y borrar son del admin
        if (!esEmpleado) acciones.append(
            crearBotonAccion("Editar", "w3-light-grey", () => renombrarEnCatalogo(id, nombre)),
            crearBotonAccion("Borrar", "w3-red", () => borrarDeCatalogo(id, nombre)),
        );
        fila.append(crearCelda(nombre), acciones);
        return fila;
    });
    listaItems.replaceChildren(...filas);
}

function abrirLista(tipo) {
    catalogo = CATALOGOS[tipo];
    listaTitulo.textContent = catalogo.titulo;
    renderizarLista();
    modalLista.style.display = "block";
}

function cerrarLista() {
    modalLista.style.display = "none";
}

// POST, PUT o DELETE; si sale bien recarga la lista, los selects y la tabla de tickets (muestra los nombres)
async function enviarCatalogo(method, url, nombre, textoOk) {
    try {
        const opciones = { method };
        if (nombre !== null) {
            opciones.headers = { "Content-Type": "application/json" };
            opciones.body = JSON.stringify({ name: nombre });
        }
        const respuesta = await fetchConToken(url, opciones);
        if (!respuesta.ok) {
            const error = await respuesta.json().catch(() => ({}));
            await avisar(`No se pudo guardar el ${catalogo.nombre}: ${error.detail ? textoDeError(error.detail) : respuesta.status}`, "Error");
            return;
        }
        await catalogo.recargar();
        renderizarLista();
        renderizarTabla();
        renderizarEstadisticas();
        mostrarMensaje(textoOk, "ok");
    } catch (error) {
        console.error(`Error al guardar el ${catalogo.nombre}:`, error);
        await avisar("No se pudo conectar con el servidor.", "Error");
    }
}

async function agregarEnCatalogo() {
    const nombre = await pedirDato({
        titulo: `Agregar ${catalogo.nombre}`,
        texto: `Nombre del nuevo ${catalogo.nombre}`,
        placeholder: catalogo.placeholder,
        textoAceptar: "Guardar",
        validar: validarNombre,
    });
    if (nombre === null) return;
    await enviarCatalogo("POST", catalogo.api, nombre, `"${nombre}" creado`);
}

async function renombrarEnCatalogo(id, actual) {
    const nombre = await pedirDato({
        titulo: `Editar ${catalogo.nombre}`,
        texto: "Nuevo nombre",
        valor: actual,
        textoAceptar: "Guardar",
        validar: validarNombre,
    });
    if (nombre === null || nombre === actual) return;
    await enviarCatalogo("PUT", `${catalogo.api}${id}`, nombre, `"${actual}" ahora se llama "${nombre}"`);
}

async function borrarDeCatalogo(id, nombre) {
    const confirmado = await abrirModal({
        titulo: `Borrar ${catalogo.nombre}`,
        texto: `¿Borrar "${nombre}"? Solo se puede si no tiene tickets cargados; si los tiene, podés renombrarlo.`,
        textoAceptar: "Sí, borrar",
    });
    if (confirmado === null) return;
    await enviarCatalogo("DELETE", `${catalogo.api}${id}`, null, `"${nombre}" borrado`);
}

document.getElementById("lista-agregar").addEventListener("click", agregarEnCatalogo);
document.getElementById("lista-cerrar").addEventListener("click", cerrarLista);
modalLista.addEventListener("click", (event) => {
    if (event.target === modalLista) cerrarLista(); // clic en el fondo oscuro
});

// Clientes (modal propio: tiene varios campos)

const modalCliente = document.getElementById("modal-cliente");
const formCliente = document.getElementById("form-cliente");
const clienteUsername = document.getElementById("cliente-username");
const clientePassword = document.getElementById("cliente-password");
const clientePassword2 = document.getElementById("cliente-password2");
const clienteProveedor = document.getElementById("cliente-proveedor");
const clienteError = document.getElementById("cliente-error");
const clienteGuardar = document.getElementById("cliente-guardar");

function mostrarErrorCliente(texto) {
    clienteError.textContent = texto;
    clienteError.style.display = "block";
}

// El mismo formulario sirve para Modificar/Agregar o para Eliminar (este no pide contraseña)
const clienteModoGuardar = document.getElementById("cliente-modo-guardar");
const clienteModoEliminar = document.getElementById("cliente-modo-eliminar");
let modoEliminarCliente = false;

function ponerModoCliente(eliminar) {
    modoEliminarCliente = eliminar;
    clienteModoGuardar.classList.toggle("w3-green", !eliminar);
    clienteModoEliminar.classList.toggle("w3-red", eliminar);
    clienteModoGuardar.setAttribute("aria-pressed", String(!eliminar));
    clienteModoEliminar.setAttribute("aria-pressed", String(eliminar));
    document.getElementById("cliente-claves").style.display = eliminar ? "none" : "block";
    clienteGuardar.textContent = eliminar ? "Eliminar cliente" : "Crear cliente";
    clienteGuardar.classList.toggle("w3-green", !eliminar);
    clienteGuardar.classList.toggle("w3-red", eliminar);
    clientePassword.value = clientePassword2.value = "";
    clienteError.style.display = "none";
}

clienteModoGuardar.addEventListener("click", () => ponerModoCliente(false));
clienteModoEliminar.addEventListener("click", () => ponerModoCliente(true));

async function eliminarCliente(username, supplierId) {
    if (supplierId === "") return mostrarErrorCliente("Elegí un proveedor");
    if (username.length < 3) return mostrarErrorCliente("Escribí el usuario a eliminar");

    const nombreProveedor = proveedoresPorId[supplierId] ?? "";
    const confirmado = await abrirModal({
        titulo: "Eliminar cliente",
        texto: `¿Desactivar al usuario "${username}" del proveedor ${nombreProveedor}? No va a poder entrar más. Se puede reactivar cargándolo de nuevo.`,
        textoAceptar: "Sí, eliminar",
    });
    if (confirmado === null) return;

    clienteGuardar.disabled = true;
    try {
        const respuesta = await fetchConToken(
            `${API_USUARIOS}${encodeURIComponent(username)}?supplier_id=${Number(supplierId)}`, { method: "DELETE" });
        if (!respuesta.ok) {
            const cuerpo = await respuesta.json().catch(() => ({}));
            mostrarErrorCliente(cuerpo.detail ? textoDeError(cuerpo.detail) : `Error ${respuesta.status}`);
            return;
        }
        cerrarModalCliente();
        mostrarMensaje(`Cliente "${username}" eliminado`, "ok");
    } catch (error) {
        console.error("Error al eliminar el cliente:", error);
        mostrarErrorCliente("No se pudo conectar con el servidor.");
    } finally {
        clienteGuardar.disabled = false;
    }
}

// Lista de clientes cargados: elegir uno completa usuario y proveedor para modificarlo o darlo de baja
const listaClientes = document.getElementById("lista-clientes");

async function cargarClientes() {
    mostrarFilaUnica("Cargando...", listaClientes, 3);
    try {
        const respuesta = await fetchConToken(API_USUARIOS);
        if (!respuesta.ok) throw new Error(`Error ${respuesta.status}`);
        const clientes = await respuesta.json();
        if (clientes.length === 0) return mostrarFilaUnica("No hay clientes cargados", listaClientes, 3);

        const filas = clientes.map((c) => {
            const fila = document.createElement("tr");
            const usuario = document.createElement("td");
            usuario.appendChild(crearBotonAccion(c.username, "w3-light-grey", () => {
                clienteUsername.value = c.username;
                clienteProveedor.value = String(c.supplier_id);
                usuarioSugerido = "";
                (modoEliminarCliente ? clienteGuardar : clientePassword).focus();
            }));
            fila.append(
                usuario,
                crearCelda(proveedoresPorId[c.supplier_id] ?? c.supplier_id),
                crearCelda(c.activo ? "Activo" : "Dado de baja"),
            );
            return fila;
        });
        listaClientes.replaceChildren(...filas);
    } catch (error) {
        console.error("Error al cargar los clientes:", error);
        mostrarFilaUnica("No se pudo cargar la lista de clientes", listaClientes, 3);
    }
}

function abrirModalCliente() {
    formCliente.reset();
    ponerModoCliente(false);
    cargarClientes();

    // Mismos proveedores que el formulario de tickets, ya cargados en proveedoresPorId
    const proveedores = Object.entries(proveedoresPorId).sort((a, b) => a[1].localeCompare(b[1]));
    const textoInicial = proveedores.length === 0 ? "No hay proveedores cargados" : "Elegí un proveedor";
    const opciones = [crearOpcion("", textoInicial, true)];
    for (const [id, nombre] of proveedores) opciones.push(crearOpcion(id, nombre));
    clienteProveedor.replaceChildren(...opciones);

    modalCliente.style.display = "block";
    setTimeout(() => clienteProveedor.focus(), 50);
}

function cerrarModalCliente() {
    modalCliente.style.display = "none";
    formCliente.reset(); // no dejar la contraseña escrita en el DOM
    usuarioSugerido = "";
}

// Mismas reglas que ClienteCreate en el backend
function validarCliente(username, password, password2, supplierId) {
    if (supplierId === "") return "Elegí un proveedor";
    return validarUsuarioYClave(username, password, password2);
}

// Mismas reglas que EmpleadoCreate en el backend (el cliente suma el proveedor)
function validarUsuarioYClave(username, password, password2) {
    if (username.length < 3 || username.length > 50) return "El usuario debe tener entre 3 y 50 caracteres";
    if (password.length < 8) return "La contraseña debe tener al menos 8 caracteres";
    if (password.trim().toLowerCase() === username.toLowerCase()) return "La contraseña no puede ser igual al usuario";
    if (new TextEncoder().encode(password).length > 72) return "La contraseña puede tener hasta 72 bytes";
    if (password !== password2) return "Las contraseñas no coinciden";
    return null;
}

// "Juan Varela S.A." -> "juan_varela_s_a": minúsculas, sin acentos ni símbolos
function sugerirUsuario(nombre) {
    return nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 50);
}

// Al elegir proveedor se sugiere el usuario, sin pisar lo que el admin haya escrito a mano
let usuarioSugerido = "";
clienteProveedor.addEventListener("change", () => {
    const actual = clienteUsername.value.trim();
    if (actual !== "" && actual !== usuarioSugerido) return;
    usuarioSugerido = sugerirUsuario(proveedoresPorId[clienteProveedor.value] ?? "");
    clienteUsername.value = usuarioSugerido;
});

// Se parecen si, comparando solo letras y números, uno contiene al otro
function usuarioCoincideConProveedor(username, nombreProveedor) {
    const u = sugerirUsuario(username).replace(/_/g, "");
    const p = sugerirUsuario(nombreProveedor).replace(/_/g, "");
    return u.includes(p) || p.includes(u);
}

formCliente.addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = clienteUsername.value.trim();
    const password = clientePassword.value; // la contraseña no se recorta
    const supplierId = clienteProveedor.value;
    if (modoEliminarCliente) return eliminarCliente(username, supplierId);

    const error = validarCliente(username, password, clientePassword2.value, supplierId);
    if (error) {
        mostrarErrorCliente(error);
        return;
    }

    // Aviso (no bloqueo) para no asignar el usuario de un proveedor a otro por error
    const nombreProveedor = proveedoresPorId[supplierId] ?? "";
    if (!usuarioCoincideConProveedor(username, nombreProveedor)) {
        const seguir = await abrirModal({
            titulo: "¿Usuario y proveedor correctos?",
            texto: `El usuario "${username}" no se parece al proveedor "${nombreProveedor}". ¿Querés asignarlo igual a ese proveedor?`,
            textoAceptar: "Sí, es correcto",
        });
        if (seguir === null) return;
    }

    clienteGuardar.disabled = true;
    try {
        const pedido = (method) => fetchConToken(API_USUARIOS, {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password, supplier_id: Number(supplierId) }),
        });
        let respuesta = await pedido("POST");
        let modificado = false;
        if (respuesta.status === 409) {
            // El usuario ya existe: ofrecer cambiarle contraseña y proveedor
            const confirmado = await abrirModal({
                titulo: "El usuario ya existe",
                texto: `"${username}" ya está creado. ¿Querés modificarlo con la nueva contraseña y el proveedor ${nombreProveedor}?`,
                textoAceptar: "Sí, modificar",
            });
            if (confirmado === null) return; // eligió que no: el formulario queda como estaba
            respuesta = await pedido("PUT");
            modificado = true;
        }
        if (!respuesta.ok) {
            // El error se muestra dentro del modal para no perder lo que se escribió
            const cuerpo = await respuesta.json().catch(() => ({}));
            mostrarErrorCliente(cuerpo.detail ? textoDeError(cuerpo.detail) : `Error ${respuesta.status}`);
            return;
        }
        const creado = await respuesta.json();
        cerrarModalCliente();
        mostrarMensaje(`Cliente "${creado.username}" ${modificado ? "modificado" : "creado"} para ${proveedoresPorId[creado.supplier_id] ?? "el proveedor " + creado.supplier_id}`, "ok");
    } catch (error) {
        console.error("Error al crear el cliente:", error);
        mostrarErrorCliente("No se pudo conectar con el servidor.");
    } finally {
        clienteGuardar.disabled = false;
    }
});

document.getElementById("cliente-cancelar").addEventListener("click", cerrarModalCliente);
modalCliente.addEventListener("click", (event) => {
    if (event.target === modalCliente) cerrarModalCliente(); // clic en el fondo oscuro
});


// Empleados (solo admin): como los clientes, sin proveedor. El empleado no cambia su clave: se la cambia el admin acá

const API_EMPLEADOS = `${API_USUARIOS}empleados`;
const modalEmpleado = document.getElementById("modal-empleado");
const formEmpleado = document.getElementById("form-empleado");
const empleadoUsername = document.getElementById("empleado-username");
const empleadoPassword = document.getElementById("empleado-password");
const empleadoPassword2 = document.getElementById("empleado-password2");
const empleadoError = document.getElementById("empleado-error");
const empleadoGuardar = document.getElementById("empleado-guardar");
const empleadoModoGuardar = document.getElementById("empleado-modo-guardar");
const empleadoModoEliminar = document.getElementById("empleado-modo-eliminar");
const listaEmpleados = document.getElementById("lista-empleados");
let modoEliminarEmpleado = false;

function mostrarErrorEmpleado(texto) {
    empleadoError.textContent = texto;
    empleadoError.style.display = "block";
}

async function errorDeRespuesta(respuesta) {
    const cuerpo = await respuesta.json().catch(() => ({}));
    return cuerpo.detail ? textoDeError(cuerpo.detail) : `Error ${respuesta.status}`;
}

function ponerModoEmpleado(eliminar) {
    modoEliminarEmpleado = eliminar;
    empleadoModoGuardar.classList.toggle("w3-green", !eliminar);
    empleadoModoEliminar.classList.toggle("w3-red", eliminar);
    empleadoModoGuardar.setAttribute("aria-pressed", String(!eliminar));
    empleadoModoEliminar.setAttribute("aria-pressed", String(eliminar));
    document.getElementById("empleado-claves").style.display = eliminar ? "none" : "block";
    empleadoGuardar.textContent = eliminar ? "Eliminar empleado" : "Crear empleado";
    empleadoGuardar.classList.toggle("w3-green", !eliminar);
    empleadoGuardar.classList.toggle("w3-red", eliminar);
    empleadoPassword.value = empleadoPassword2.value = "";
    empleadoError.style.display = "none";
}

empleadoModoGuardar.addEventListener("click", () => ponerModoEmpleado(false));
empleadoModoEliminar.addEventListener("click", () => ponerModoEmpleado(true));

async function cargarEmpleados() {
    mostrarFilaUnica("Cargando...", listaEmpleados, 2);
    try {
        const respuesta = await fetchConToken(API_EMPLEADOS);
        if (!respuesta.ok) throw new Error(`Error ${respuesta.status}`);
        const empleados = await respuesta.json();
        if (empleados.length === 0) return mostrarFilaUnica("No hay empleados cargados", listaEmpleados, 2);

        listaEmpleados.replaceChildren(...empleados.map((e) => {
            const fila = document.createElement("tr");
            const usuario = document.createElement("td");
            usuario.appendChild(crearBotonAccion(e.username, "w3-light-grey", () => {
                empleadoUsername.value = e.username;
                (modoEliminarEmpleado ? empleadoGuardar : empleadoPassword).focus();
            }));
            fila.append(usuario, crearCelda(e.activo ? "Activo" : "Dado de baja"));
            return fila;
        }));
    } catch (error) {
        console.error("Error al cargar los empleados:", error);
        mostrarFilaUnica("No se pudo cargar la lista de empleados", listaEmpleados, 2);
    }
}

function abrirModalEmpleado() {
    formEmpleado.reset();
    ponerModoEmpleado(false);
    cargarEmpleados();
    modalEmpleado.style.display = "block";
    setTimeout(() => empleadoUsername.focus(), 50);
}

function cerrarModalEmpleado() {
    modalEmpleado.style.display = "none";
    formEmpleado.reset(); // no dejar la contraseña escrita en el DOM
}

async function eliminarEmpleado(username) {
    if (username.length < 3) return mostrarErrorEmpleado("Escribí el usuario a eliminar");
    const confirmado = await abrirModal({
        titulo: "Eliminar empleado",
        texto: `¿Desactivar al empleado "${username}"? No va a poder entrar más. Se puede reactivar cargándolo de nuevo.`,
        textoAceptar: "Sí, eliminar",
    });
    if (confirmado === null) return;

    empleadoGuardar.disabled = true;
    try {
        const respuesta = await fetchConToken(`${API_EMPLEADOS}/${encodeURIComponent(username)}`, { method: "DELETE" });
        if (!respuesta.ok) return mostrarErrorEmpleado(await errorDeRespuesta(respuesta));
        cerrarModalEmpleado();
        mostrarMensaje(`Empleado "${username}" eliminado`, "ok");
    } catch (error) {
        console.error("Error al eliminar el empleado:", error);
        mostrarErrorEmpleado("No se pudo conectar con el servidor.");
    } finally {
        empleadoGuardar.disabled = false;
    }
}

formEmpleado.addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = empleadoUsername.value.trim();
    const password = empleadoPassword.value; // la contraseña no se recorta
    if (modoEliminarEmpleado) return eliminarEmpleado(username);

    const error = validarUsuarioYClave(username, password, empleadoPassword2.value);
    if (error) return mostrarErrorEmpleado(error);

    empleadoGuardar.disabled = true;
    try {
        const pedido = (method) => fetchConToken(API_EMPLEADOS, {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password }),
        });
        let respuesta = await pedido("POST");
        let modificado = false;
        if (respuesta.status === 409) {
            // Ya existe: ofrecer cambiarle la contraseña (y reactivarlo si estaba dado de baja)
            const confirmado = await abrirModal({
                titulo: "El usuario ya existe",
                texto: `"${username}" ya está creado. ¿Querés cambiarle la contraseña? Si estaba dado de baja, vuelve a quedar activo.`,
                textoAceptar: "Sí, modificar",
            });
            if (confirmado === null) return;
            respuesta = await pedido("PUT");
            modificado = true;
        }
        // El error se muestra dentro del modal para no perder lo que se escribió
        if (!respuesta.ok) return mostrarErrorEmpleado(await errorDeRespuesta(respuesta));
        cerrarModalEmpleado();
        mostrarMensaje(`Empleado "${username}" ${modificado ? "modificado" : "creado"}`, "ok");
    } catch (error) {
        console.error("Error al guardar el empleado:", error);
        mostrarErrorEmpleado("No se pudo conectar con el servidor.");
    } finally {
        empleadoGuardar.disabled = false;
    }
});

document.getElementById("empleado-cancelar").addEventListener("click", cerrarModalEmpleado);
modalEmpleado.addEventListener("click", (event) => {
    if (event.target === modalEmpleado) cerrarModalEmpleado(); // clic en el fondo oscuro
});

// Editar ticket (abierto o cerrado)

const modalEditar = document.getElementById("modal-editar-ticket");
const formEditar = document.getElementById("form-editar");
const editarTitulo = document.getElementById("editar-titulo");
const editarFecha = document.getElementById("editar-fecha");
const editarHora = document.getElementById("editar-hora");
const editarChofer = document.getElementById("editar-chofer");
const editarNumero = document.getElementById("editar-numero");
const editarPatente = document.getElementById("editar-patente");
const editarProveedor = document.getElementById("editar-proveedor");
const editarProducto = document.getElementById("editar-producto");
const editarTara = document.getElementById("editar-tara");
const editarBruto = document.getElementById("editar-bruto");
const editarBrutoLabel = document.getElementById("editar-bruto-label");
const editarAyuda = document.getElementById("editar-ayuda");
const editarNeto = document.getElementById("editar-neto");
const editarError = document.getElementById("editar-error");
const editarGuardar = document.getElementById("editar-guardar");

const editarCambiosLista = document.getElementById("editar-cambios-lista");
let ticketEnEdicion = null;

const NOMBRES_DE_CAMPO = {
    fecha: "Fecha", hora: "Hora", numero_ticket: "N° de ticket", chofer: "Chofer", patente: "Patente",
    supplier_id: "Proveedor", product_id: "Producto", peso_tara: "Tara", peso_bruto: "Bruto", estado: "Estado",
    motivo_anulacion: "Motivo de anulación",
};

// El valor guardado como texto, como lo ve el usuario (ids -> nombres, kilos, fechas)
function valorDeCambio(campo, valor) {
    if (valor === null) return "—";
    if (campo === "supplier_id") return proveedoresPorId[valor] ?? `#${valor}`;
    if (campo === "product_id") return productosPorId[valor] ?? `#${valor}`;
    if (campo === "peso_tara" || campo === "peso_bruto") return `${Number(valor).toLocaleString("es-AR")} kg`;
    if (campo === "fecha") return formatoFecha(valor);
    if (campo === "hora") return valor.slice(0, 5);
    return valor;
}

async function cargarCambiosDelTicket(id) {
    editarCambiosLista.replaceChildren(crearItemCambio("Cargando..."));
    try {
        const respuesta = await fetchConToken(`${API_TICKETS}${id}/cambios`);
        if (!respuesta.ok) throw new Error(`Error ${respuesta.status}`);
        const cambios = await respuesta.json();
        if (ticketEnEdicion?.id !== id) return; // se cerró o se abrió otro mientras cargaba
        editarCambiosLista.replaceChildren(...(cambios.length === 0
            ? [crearItemCambio("Sin cambios desde que se cargó.")]
            : cambios.map((c) => {
                const [dia, hora] = c.fecha_hora.split("T");
                return crearItemCambio(`${formatoFecha(dia)} ${hora.slice(0, 5)} · ${c.usuario}: ` +
                    `${NOMBRES_DE_CAMPO[c.campo] ?? c.campo} ${valorDeCambio(c.campo, c.antes)} → ${valorDeCambio(c.campo, c.despues)}`);
            })));
    } catch (error) {
        console.error("Error al cargar los cambios del ticket:", error);
        editarCambiosLista.replaceChildren(crearItemCambio("No se pudo cargar el historial."));
    }
}

function crearItemCambio(texto) {
    const item = document.createElement("li");
    item.textContent = texto;
    return item;
}

function mostrarErrorEditar(texto) {
    editarError.textContent = texto;
    editarError.style.display = "block";
}

// Opciones a partir de un mapa id -> nombre, ordenadas por nombre
function opcionesOrdenadas(porId) {
    return Object.entries(porId)
        .sort((a, b) => a[1].localeCompare(b[1]))
        .map(([id, nombre]) => crearOpcion(id, nombre));
}

// Vista previa del neto: bruto - tara si los dos son números válidos
function actualizarNetoEditar() {
    const tara = Number(editarTara.value);
    const bruto = Number(editarBruto.value);
    if (editarBruto.value === "" || editarTara.value === "") {
        editarNeto.textContent = "—";
        editarNeto.className = "";
    } else {
        editarNeto.textContent = `${(bruto - tara).toLocaleString("es-AR")} kg`;
        editarNeto.className = bruto > tara ? "w3-text-green" : "w3-text-red";
    }
}

function abrirModalEditar(ticket) {
    ticketEnEdicion = ticket;
    const cerrado = ticket.estado === "cerrado";
    editarError.style.display = "none";
    editarTitulo.textContent = `Editar ticket ${numeroDeTicket(ticket)} (${ticket.estado})`;

    editarProveedor.replaceChildren(...opcionesOrdenadas(proveedoresPorId));
    const sinProducto = crearOpcion("", "Sin producto");
    editarProducto.replaceChildren(sinProducto, ...opcionesOrdenadas(productosPorId));

    editarFecha.value = ticket.fecha;
    editarFecha.max = fechaDeHoy();
    editarHora.value = ticket.hora ? ticket.hora.slice(0, 5) : "";
    editarChofer.value = ticket.chofer;
    editarNumero.value = ticket.numero_ticket ?? "";
    editarPatente.value = ticket.patente ?? "";
    editarProveedor.value = String(ticket.supplier_id);
    editarProducto.value = ticket.product_id === null ? "" : String(ticket.product_id);
    editarTara.value = ticket.peso_tara;
    editarBruto.value = ticket.peso_bruto ?? "";

    // Cerrado: el bruto es obligatorio. Abierto: se puede dejar vacío o cargarlo para cerrarlo
    editarBruto.required = cerrado;
    editarBrutoLabel.textContent = cerrado ? "Peso bruto (kg) *" : "Peso bruto (kg)";
    editarAyuda.textContent = cerrado
        ? "El peso neto se recalcula al guardar."
        : "Dejá el peso bruto vacío para que siga abierto, o cargalo para cerrarlo.";
    actualizarNetoEditar();
    cargarCambiosDelTicket(ticket.id);

    modalEditar.style.display = "block";
    setTimeout(() => editarChofer.focus(), 50);
}

function cerrarModalEditar() {
    modalEditar.style.display = "none";
    ticketEnEdicion = null;
}

// Mismas reglas que TicketUpdate y TicketService.editar_ticket en el backend
function validarEdicion(datos, cerrado) {
    if (datos.fecha === "") return "La fecha es obligatoria";
    if (datos.fecha > fechaDeHoy()) return "La fecha no puede ser posterior a hoy";
    if (horaFutura(datos.fecha, datos.hora ?? ticketEnEdicion.hora)) return "La hora no puede ser posterior a la actual";
    if (datos.chofer === "") return "El chofer es obligatorio";
    if (datos.numero_ticket !== null && !(Number.isInteger(datos.numero_ticket) && datos.numero_ticket > 0)) return "El N° de ticket debe ser un entero mayor a 0";
    if (!Number.isInteger(datos.peso_tara) || datos.peso_tara <= 0) return "La tara debe ser un entero mayor a 0";
    if (datos.peso_bruto === null) return cerrado ? "El peso bruto es obligatorio en un ticket cerrado" : null;
    if (!Number.isInteger(datos.peso_bruto) || datos.peso_bruto <= 0) return "El peso bruto debe ser un entero mayor a 0";
    if (datos.peso_bruto <= datos.peso_tara) return "El peso bruto debe ser mayor a la tara";
    return null;
}

formEditar.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (ticketEnEdicion === null) return;
    const id = ticketEnEdicion.id;

    const brutoTexto = editarBruto.value.trim();
    const datos = {
        fecha: editarFecha.value,
        hora: editarHora.value || null, // vacío: se conserva la que tenía
        chofer: editarChofer.value.trim(),
        patente: editarPatente.value.trim() || null,
        peso_tara: Number(editarTara.value),
        peso_bruto: brutoTexto === "" ? null : Number(brutoTexto),
        supplier_id: Number(editarProveedor.value),
        product_id: editarProducto.value === "" ? null : Number(editarProducto.value),
        numero_ticket: editarNumero.value.trim() === "" ? null : Number(editarNumero.value),
    };

    const error = validarEdicion(datos, ticketEnEdicion.estado === "cerrado");
    if (error) {
        mostrarErrorEditar(error);
        return;
    }

    editarGuardar.disabled = true;
    try {
        const respuesta = await fetchConToken(`${API_TICKETS}${id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(datos),
        });
        if (!respuesta.ok) {
            // 400 / 404 / 422: el error queda dentro del modal sin perder lo escrito
            const cuerpo = await respuesta.json().catch(() => ({}));
            mostrarErrorEditar(cuerpo.detail ? textoDeError(cuerpo.detail) : `Error ${respuesta.status}`);
            return;
        }
        cerrarModalEditar();
        mostrarMensaje(`Ticket ${numeroDeTicket(ticketEnEdicion ?? { id })} actualizado`, "ok");
        await cargarTickets(); // la API es la fuente de verdad
    } catch (error) {
        console.error("Error al editar el ticket:", error);
        mostrarErrorEditar("No se pudo conectar con el servidor.");
    } finally {
        editarGuardar.disabled = false;
    }
});

editarTara.addEventListener("input", actualizarNetoEditar);
editarBruto.addEventListener("input", actualizarNetoEditar);
document.getElementById("editar-cancelar").addEventListener("click", cerrarModalEditar);
modalEditar.addEventListener("click", (event) => {
    if (event.target === modalEditar) cerrarModalEditar(); // clic en el fondo oscuro
});

// Cerrar ticket

async function cerrarTicket(id, numero = id) {
     const entrada = await pedirDato({
        titulo: `Cerrar ticket ${numero}`,
        texto: "Ingresá el peso bruto (kg)",
        tipo: "number",
        placeholder: "Ej: 48260",
        textoAceptar: "Cerrar ticket",
        validar: validarEnteroPositivo,
    });
    if (entrada === null) return;

    try {
        const respuesta = await fetchConToken(`${API_TICKETS}${id}/cerrar`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ peso_bruto: Number(entrada) }),
        });
        if (!respuesta.ok) {
            const error = await respuesta.json().catch(() => ({}));
            await avisar(`No se pudo cerrar el ticket: ${error.detail ? textoDeError(error.detail) : respuesta.status}`, "Error");
            return;
        }
        await cargarTickets();
    } catch (error) {
        console.error("Error al cerrar el ticket:", error);
        await avisar("No se pudo conectar con el servidor.", "Error");
    }
}
// Anular ticket (cargado por error): pide el motivo; el ticket queda guardado pero no suma ni se factura
async function anularTicket(id, numero = id) {
    const motivo = await pedirDato({
        titulo: `Anular ticket ${numero}`,
        texto: "Motivo de la anulación (no se puede deshacer)",
        placeholder: "Ej: pesada duplicada",
        textoAceptar: "Anular ticket",
        validar: (v) => (v.length >= 3 && v.length <= 200 ? null : "El motivo debe tener entre 3 y 200 caracteres"),
    });
    if (motivo === null) return;

    try {
        const respuesta = await fetchConToken(`${API_TICKETS}${id}/anular`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ motivo }),
        });
        if (!respuesta.ok) {
            const error = await respuesta.json().catch(() => ({}));
            await avisar(`No se pudo anular el ticket: ${error.detail ? textoDeError(error.detail) : respuesta.status}`, "Error");
            return;
        }
        await cargarTickets();
    } catch (error) {
        console.error("Error al anular el ticket:", error);
        await avisar("No se pudo conectar con el servidor.", "Error");
    }
}

// Botón central: pide el N° que se ve en la tabla, busca el ticket abierto y reutiliza cerrarTicket
async function cerrarTicketPorId() {
    const entrada = await pedirDato({
        titulo: "Cerrar ticket",
        texto: "N° del ticket a cerrar",
        tipo: "number",
        placeholder: "Ej: 12",
        textoAceptar: "Continuar",
        validar: validarEnteroPositivo,
    });
    if (entrada === null) return;
    const numero = Number(entrada);
    let abiertos;
    try {
        abiertos = await pedirJSON(`${API_TICKETS}?numero=${numero}&estado=abierto&limit=2`);
    } catch (error) {
        console.error("Error al buscar el ticket:", error);
        await avisar("No se pudo conectar con el servidor.", "Error");
        return;
    }
    if (abiertos.length === 0) return avisar(`No hay un ticket abierto con el N° ${numero}`, "Error");
    if (abiertos.length > 1) return avisar(`Hay más de un ticket abierto con el N° ${numero}: cerralo desde la tabla`, "Error");
    cerrarTicket(abiertos[0].id, numero);
}

// ---------- Formulario Nuevo ticket ----------

// La fecha arranca en hoy y no deja elegir días futuros (se puede cambiar para cargar tickets viejos)
function prepararCampoFecha() {
    form.fecha.value = fechaDeHoy();
    form.fecha.max = fechaDeHoy();
    form.hora.value = horaActual();
    fechaHoraEditada = false;
}

// Si el panel queda abierto, fecha y hora envejecen: sin tocarlas, al guardar se usa el momento actual
let fechaHoraEditada = false;
form.fecha.addEventListener("input", () => { fechaHoraEditada = true; });
form.hora.addEventListener("input", () => { fechaHoraEditada = true; });

form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const brutoTexto = form.peso_bruto.value.trim();
    const fecha = fechaHoraEditada && form.fecha.value ? form.fecha.value : fechaDeHoy();
    if (fecha > fechaDeHoy()) {
        mostrarMensaje("La fecha no puede ser posterior a hoy", "error");
        return;
    }
    const hora = fechaHoraEditada && form.hora.value ? form.hora.value : horaActual(); // idem con la hora de entrada
    if (horaFutura(fecha, hora)) {
        mostrarMensaje("La hora no puede ser posterior a la actual", "error");
        return;
    }
    const datos = {
        fecha, // se manda la fecha local: así no depende de la zona horaria del servidor
        hora,
        chofer: form.chofer.value.trim(),
        patente: form.patente.value.trim() || null,
        peso_tara: Number(form.peso_tara.value),
        peso_bruto: brutoTexto === "" ? null : Number(brutoTexto),
        supplier_id: Number(form.supplier_id.value),
        product_id: form.product_id.value === "" ? null : Number(form.product_id.value),
        numero_ticket: form.numero_ticket.value.trim() === "" ? null : Number(form.numero_ticket.value),
    };

    botonSubmit.disabled = true;
    try {
        const respuesta = await fetchConToken(API_TICKETS, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(datos),
        });

        let cuerpo = null;
        try { cuerpo = await respuesta.json(); } catch (_) { /* no era JSON */ }

        if (respuesta.ok) {
            mostrarMensaje(`Pesada registrada. N° ${numeroDeTicket(cuerpo)}`, "ok");
            form.reset();
            prepararCampoFecha();
            await cargarTickets();
        } else if (cuerpo && cuerpo.detail) {
            mostrarMensaje(textoDeError(cuerpo.detail), "error");
        } else {
            mostrarMensaje(`Error ${respuesta.status}: no se pudo registrar la pesada`, "error");
        }
    } catch (error) {
        if (error.message !== "Sesion vencida o invalida") {
            mostrarMensaje("No se pudo conectar con el servidor. ¿Está encendida la API?", "error");
        }
    } finally {
        botonSubmit.disabled = false;
    }
});

// ---------- Copia de seguridad de la base ----------

// Solo se descarga cuando el admin toca el botón (si se descargara solo, lo haría en cada PC
// donde se abra el panel). El respaldo automático diario lo hace el servidor.
const API_BACKUP = `${API}/backup/descargar`;
const botonBackup = document.getElementById("btn-backup");
let descargandoBackup = false;

// El nombre lo decide el servidor (con su fecha); si no llega el encabezado, se usa la fecha local
function nombreDelBackup(respuesta) {
    const encabezado = respuesta.headers.get("Content-Disposition") ?? "";
    const coincidencia = encabezado.match(/filename="([^"]+)"/);
    return coincidencia ? coincidencia[1] : `agropeso_backup_${fechaDeHoy()}.sql`;
}

// Devuelve el nombre del archivo descargado, o null si falló
async function descargarBackup() {
    if (descargandoBackup) return null;
    descargandoBackup = true;
    botonBackup.disabled = true;
    try {
        const respuesta = await fetchConToken(API_BACKUP);
        if (!respuesta.ok) {
            const cuerpo = await respuesta.json().catch(() => ({}));
            mostrarMensaje(`No se pudo generar el backup: ${cuerpo.detail ? textoDeError(cuerpo.detail) : respuesta.status}`, "error");
            return null;
        }
        const nombre = nombreDelBackup(respuesta);
        const url = URL.createObjectURL(await respuesta.blob());
        const enlace = document.createElement("a");
        enlace.href = url;
        enlace.download = nombre;
        document.body.appendChild(enlace);
        enlace.click();
        enlace.remove();
        URL.revokeObjectURL(url);
        return nombre;
    } catch (error) {
        console.error("Error al descargar el backup:", error);
        mostrarMensaje("No se pudo conectar con el servidor para descargar el backup.", "error");
        return null;
    } finally {
        descargandoBackup = false;
        botonBackup.disabled = false;
    }
}

async function descargarBackupManual() {
    const nombre = await descargarBackup();
    if (nombre) mostrarMensaje(`Copia de seguridad descargada: ${nombre}`, "ok");
}

// ---------- Botones y arranque ----------

document.getElementById("btn-logout").addEventListener("click", cerrarSesion);
document.getElementById("btn-cerrar").addEventListener("click", cerrarTicketPorId);
document.getElementById("btn-proveedor").addEventListener("click", () => abrirLista("proveedor"));
document.getElementById("btn-producto").addEventListener("click", () => abrirLista("producto"));
document.getElementById("btn-cliente").addEventListener("click", abrirModalCliente);
document.getElementById("btn-empleado").addEventListener("click", abrirModalEmpleado);
botonBackup.addEventListener("click", descargarBackupManual);

// El empleado maneja tickets y agrega proveedores y productos: se esconde lo que el servidor igual le rechazaría
const SOLO_ADMIN = ["btn-estadisticas", "btn-facturas", "btn-clave", "btn-empleado", "btn-cliente", "btn-backup"];

async function iniciar() {
    if (esEmpleado) for (const id of SOLO_ADMIN) document.getElementById(id).style.display = "none";
    document.getElementById("nombre-usuario").textContent = sesion.username;
    prepararCampoFecha();
    await Promise.all([cargarProveedores(), cargarProductos()]);
    await cargarTickets();
}


if (accesoPermitido) iniciar();