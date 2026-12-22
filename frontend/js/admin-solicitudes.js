// Panel admin: lo que los clientes piden o preguntan sobre una pesada (cambio de empresa y consultas).

const API_SOLICITUDES = `${API}/solicitudes/`;

const modalSolicitudes = document.getElementById("modal-solicitudes");
const listaSolicitudes = document.getElementById("lista-solicitudes");
const editarSolicitudes = document.getElementById("editar-solicitudes");
const botonPendientes = document.getElementById("btn-pendientes");

let solicitudesPendientes = []; // la más vieja primero
let ticketDeSolicitudes = null; // el modal muestra solo las de este ticket; null: todas

const pendientesDelTicket = (ticketId) => solicitudesPendientes.filter((s) => s.ticket_id === ticketId);

// Solo el admin las ve y las resuelve. Si falla, el panel sigue andando
async function cargarSolicitudes() {
    if (esEmpleado) return;
    try {
        solicitudesPendientes = await pedirJSON(`${API_SOLICITUDES}pendientes`);
        botonPendientes.textContent = `Pendientes (${solicitudesPendientes.length})`;
        botonPendientes.classList.toggle("w3-orange", solicitudesPendientes.length > 0);
        botonPendientes.classList.toggle("w3-light-grey", solicitudesPendientes.length === 0);
    } catch (error) {
        console.error("Error al cargar las solicitudes:", error);
        botonPendientes.textContent = "Pendientes (?)";
    }
}

function crearTarjetaSolicitud(s) {
    const t = s.ticket;
    const esCambio = s.tipo === "cambio_empresa";
    const tarjeta = document.createElement("div");
    tarjeta.className = "w3-panel w3-leftbar w3-border-orange w3-small";
    tarjeta.style.overflowWrap = "anywhere";
    const linea = (texto, etiqueta = "div") => {
        const el = document.createElement(etiqueta);
        el.textContent = texto;
        tarjeta.append(el);
    };
    const [dia, hora] = s.creada_en.split("T");
    linea(esCambio
        ? `Cambio de empresa: ${proveedoresPorId[t.supplier_id] ?? t.supplier_id} → ${proveedoresPorId[s.supplier_id] ?? s.supplier_id}`
        : "Consulta", "b");
    linea(`Ticket ${numeroDeTicket(t)} · ${formatoFechaHora(t)} · ${t.patente ?? "sin patente"} · ${t.chofer} · ${proveedoresPorId[t.supplier_id] ?? t.supplier_id}`);
    linea(`${s.usuario}, ${formatoFecha(dia)} ${hora.slice(0, 5)}${s.mensaje ? `: ${s.mensaje}` : ""}`);
    if (esCambio && t.facturado) linea(`Está en la factura ${t.numero_factura}: para aprobar hay que anularla primero.`);

    const acciones = document.createElement("div");
    if (esCambio) {
        const aprobar = crearBotonAccion("Aprobar", "w3-green", () => aprobarCambio(s));
        aprobar.disabled = t.facturado || t.estado === "anulado";
        acciones.append(aprobar, crearBotonAccion("Rechazar", "w3-red", () => rechazarCambio(s)));
    } else {
        acciones.append(crearBotonAccion("Responder", "w3-green", () => responderConsulta(s)));
    }
    tarjeta.append(acciones);
    return tarjeta;
}

async function aprobarCambio(s) {
    const t = s.ticket;
    const pago = t.pagado ? ` Ya está pagada (${t.metodo_pago}): el pago pasa a la nueva empresa.` : "";
    const ok = await abrirModal({
        titulo: `Aprobar cambio del ticket ${numeroDeTicket(t)}`,
        texto: `La pesada pasa a ${proveedoresPorId[s.supplier_id] ?? s.supplier_id}.${pago}`,
        textoAceptar: "Aprobar",
    });
    if (ok !== null) await resolverSolicitud(s, { estado: "aprobada" });
}

async function rechazarCambio(s) {
    const respuesta = await pedirDato({
        titulo: `Rechazar cambio del ticket ${numeroDeTicket(s.ticket)}`,
        texto: "Motivo para el cliente (opcional)",
        textoAceptar: "Rechazar",
        validar: (v) => (v.length <= 500 ? null : "Hasta 500 caracteres"),
    });
    if (respuesta !== null) await resolverSolicitud(s, { estado: "rechazada", respuesta });
}

async function responderConsulta(s) {
    const respuesta = await pedirDato({
        titulo: `Responder a ${s.usuario}`,
        texto: s.mensaje,
        placeholder: "Tu respuesta",
        textoAceptar: "Responder",
        validar: (v) => (v.length >= 1 && v.length <= 500 ? null : "Escribí una respuesta de hasta 500 caracteres"),
    });
    if (respuesta !== null) await resolverSolicitud(s, { estado: "respondida", respuesta });
}

async function resolverSolicitud(s, datos) {
    try {
        const r = await fetchConToken(`${API_SOLICITUDES}${s.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(datos),
        });
        if (!r.ok) {
            const cuerpo = await r.json().catch(() => ({}));
            await avisar(cuerpo.detail ? textoDeError(cuerpo.detail) : `Error ${r.status}`, "No se pudo resolver");
        } else if (datos.estado === "aprobada" && ticketEnEdicion?.id === s.ticket_id) {
            cerrarModalEditar(); // el formulario tiene la empresa vieja: guardarlo desharía el cambio
        }
        await cargarTickets(); // también si falló: otro admin pudo resolverla antes
    } catch (error) {
        console.error("Error al resolver la solicitud:", error);
        await avisar("No se pudo conectar con el servidor.", "Error");
    }
    if (modalSolicitudes.style.display === "block") dibujarSolicitudes();
    if (ticketEnEdicion) dibujarSolicitudesDeEdicion(ticketEnEdicion.id);
}

function dibujarSolicitudes() {
    const lista = ticketDeSolicitudes === null ? solicitudesPendientes : pendientesDelTicket(ticketDeSolicitudes);
    if (lista.length > 0) {
        listaSolicitudes.replaceChildren(...lista.map(crearTarjetaSolicitud));
        return;
    }
    const vacio = document.createElement("p");
    vacio.className = "w3-text-grey";
    vacio.textContent = "No hay nada pendiente";
    listaSolicitudes.replaceChildren(vacio);
}

function dibujarSolicitudesDeEdicion(ticketId) {
    editarSolicitudes.replaceChildren(...pendientesDelTicket(ticketId).map(crearTarjetaSolicitud));
}

async function abrirSolicitudes(ticketId = null) {
    ticketDeSolicitudes = ticketId;
    dibujarSolicitudes();
    modalSolicitudes.style.display = "block";
    await cargarSolicitudes(); // pudo llegar algo desde que se abrió el panel
    dibujarSolicitudes();
}

function cerrarSolicitudes() {
    modalSolicitudes.style.display = "none";
}

botonPendientes.addEventListener("click", () => abrirSolicitudes());
document.getElementById("solicitudes-cerrar").addEventListener("click", cerrarSolicitudes);
modalSolicitudes.addEventListener("click", (event) => {
    if (event.target === modalSolicitudes) cerrarSolicitudes(); // clic en el fondo oscuro
});
