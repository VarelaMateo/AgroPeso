// Panel admin: tabla de tickets, filtros, estadísticas, exportar, editar/cerrar/anular y nuevo ticket.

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
    await cargarSolicitudes(); // antes de la tabla: marca las pesadas con algo pendiente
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
    dibujarSolicitudesDeEdicion(ticket.id);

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
