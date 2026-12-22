// Botones de cada pesada del cliente: pedir el cambio de empresa, hacer una consulta y ver las respuestas.
// Se carga antes que cliente.js y usa sus datos y utilidades (empresasPorId, variasEmpresas, formatoFecha...).

const API_SOLICITUDES = `${API_BASE}/solicitudes/`;

const modalSolicitud = document.getElementById("modal-solicitud");
const formSolicitud = document.getElementById("form-solicitud");
const solicitudEmpresa = document.getElementById("solicitud-empresa");
const solicitudMensaje = document.getElementById("solicitud-mensaje");
const solicitudError = document.getElementById("solicitud-error");
const solicitudEnviar = document.getElementById("solicitud-enviar");

let misSolicitudes = [];     // de la más nueva a la más vieja
let solicitudEnCurso = null; // { ticket, tipo } del formulario abierto

// Si falla, las tablas se muestran igual: el servidor no deja mandar dos veces lo mismo
async function cargarSolicitudes() {
    try {
        misSolicitudes = await pedirJSON(`${API_SOLICITUDES}mias`);
    } catch (error) {
        console.error("Error al cargar las solicitudes:", error);
    }
}

function crearBotonSolicitud(texto, clase, ticket, tipo) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = `btn-limpiar btn-solicitud ${clase}`;
    boton.textContent = texto;
    boton.setAttribute("aria-label", `${texto}, ticket ${numeroDeTicket(ticket)}`);
    boton.addEventListener("click", () => abrirSolicitud(ticket, tipo));
    return boton;
}

function crearCeldaSolicitudes(ticket) {
    const celda = document.createElement("td");
    const delTicket = misSolicitudes.filter((s) => s.ticket_id === ticket.id);
    const pendiente = (tipo) => delTicket.some((s) => s.tipo === tipo && s.estado === "pendiente");

    if (pendiente("cambio_empresa")) {
        celda.append(crearBotonSolicitud("Cambio pendiente", "pendiente", ticket, null));
    } else if (variasEmpresas && !ticket.facturado && ticket.estado !== "anulado") { // mismas reglas que SolicitudService
        celda.append(crearBotonSolicitud("Cambiar empresa", "", ticket, "cambio_empresa"));
    }
    celda.append(pendiente("consulta")
        ? crearBotonSolicitud("Consulta pendiente", "pendiente", ticket, null)
        : crearBotonSolicitud("Consulta", "", ticket, "consulta"));
    if (delTicket.some((s) => s.estado !== "pendiente")) {
        celda.append(crearBotonSolicitud("Ver respuesta", "resuelta", ticket, null));
    }
    return celda;
}

function crearSolicitudPrevia(s) {
    const caja = document.createElement("div");
    caja.className = "solicitud-previa w3-small";
    const linea = (texto) => {
        const p = document.createElement("div");
        p.textContent = texto;
        caja.append(p);
    };
    const que = s.tipo === "consulta" ? "Consulta" : `Cambio a ${nombreEmpresa(s.supplier_id)}`;
    linea(`${formatoFecha(s.creada_en.slice(0, 10))} · ${que} · ${s.estado}`);
    if (s.mensaje) linea(`Vos: ${s.mensaje}`);
    if (s.respuesta) linea(`Respuesta: ${s.respuesta}`);
    return caja;
}

// tipo null: solo muestra lo que ya se mandó por esa pesada
function abrirSolicitud(ticket, tipo) {
    solicitudEnCurso = { ticket, tipo };
    const esCambio = tipo === "cambio_empresa";
    const mostrar = (id, visible) => { document.getElementById(id).style.display = visible ? "" : "none"; };
    document.getElementById("solicitud-titulo").textContent =
        { cambio_empresa: "Pedir cambio de empresa", consulta: "Hacer una consulta" }[tipo] ?? "Tus solicitudes";
    document.getElementById("solicitud-pesada").textContent =
        `Ticket ${numeroDeTicket(ticket)} · ${formatoFechaHora(ticket)} · ${nombreEmpresa(ticket.supplier_id)}`;
    document.getElementById("solicitud-previas").replaceChildren(...(tipo === null
        ? misSolicitudes.filter((s) => s.ticket_id === ticket.id).map(crearSolicitudPrevia) : []));
    document.getElementById("solicitud-mensaje-label").textContent = esCambio ? "Comentario (opcional)" : "Tu consulta";
    mostrar("solicitud-empresa-caja", esCambio);
    mostrar("solicitud-mensaje-caja", tipo !== null);
    mostrar("solicitud-enviar", tipo !== null);
    solicitudEmpresa.replaceChildren(...Object.entries(empresasPorId)
        .filter(([id]) => Number(id) !== ticket.supplier_id)
        .map(([id, nombre]) => new Option(nombre, id)));
    solicitudMensaje.value = "";
    solicitudMensaje.required = tipo === "consulta";
    solicitudError.style.display = "none";
    modalSolicitud.style.display = "block";
    (tipo === null ? document.getElementById("solicitud-cancelar") : esCambio ? solicitudEmpresa : solicitudMensaje).focus();
}

function cerrarSolicitud() {
    modalSolicitud.style.display = "none";
}

function mostrarErrorSolicitud(texto) {
    solicitudError.textContent = texto;
    solicitudError.style.display = "block";
}

formSolicitud.addEventListener("submit", async (event) => {
    event.preventDefault();
    const { ticket, tipo } = solicitudEnCurso;
    if (tipo === null) return;
    const mensaje = solicitudMensaje.value.trim();
    if (tipo === "consulta" && mensaje === "") return mostrarErrorSolicitud("Escribí tu consulta");

    solicitudEnviar.disabled = true;
    try {
        const respuesta = await fetchConToken(API_SOLICITUDES, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                ticket_id: ticket.id, tipo, mensaje: mensaje || null,
                supplier_id: tipo === "cambio_empresa" ? Number(solicitudEmpresa.value) : null,
            }),
        });
        if (!respuesta.ok) {
            const { detail } = await respuesta.json().catch(() => ({}));
            mostrarErrorSolicitud(typeof detail === "string" ? detail : `No se pudo enviar (error ${respuesta.status})`);
            return;
        }
        cerrarSolicitud();
        await cargarTickets(); // la API es la fuente de verdad
    } catch (error) {
        console.error("Error al enviar la solicitud:", error);
        mostrarErrorSolicitud("No se pudo conectar con el servidor");
    } finally {
        solicitudEnviar.disabled = false;
    }
});

document.getElementById("solicitud-cancelar").addEventListener("click", cerrarSolicitud);
modalSolicitud.addEventListener("click", (event) => {
    if (event.target === modalSolicitud) cerrarSolicitud(); // clic en el fondo oscuro
});
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cerrarSolicitud();
});
