// Panel admin: constantes, sesión, utilidades y modal. Se carga primero; las demás partes (admin-*.js) usan lo de acá.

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
    const pendientes = pendientesDelTicket(ticket.id);
    if (pendientes.length > 0) {
        const texto = pendientes.some((s) => s.tipo === "cambio_empresa") ? "Pide cambio" : "Consulta";
        celda.appendChild(crearBotonAccion(texto, "w3-orange", () => abrirSolicitudes(ticket.id)));
    }
    if (ticket.estado === "abierto") {
        celda.appendChild(crearBotonAccion("Cerrar", "w3-green", () => cerrarTicket(ticket.id, numeroDeTicket(ticket))));
    }
    // Un ticket facturado no se edita ni se anula: para corregirlo hay que anular la factura primero
    if (ticket.facturado) {
        const factura = document.createElement("span");
        factura.className = "w3-tag w3-round w3-blue w3-small";
        factura.textContent = `Factura ${ticket.numero_factura}`;
        celda.appendChild(factura);
    }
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
    else if (modalSolicitudes.style.display === "block") cerrarSolicitudes();
    else if (modalLista.style.display === "block") cerrarLista();
});
