// facturas.js: facturas por proveedor y período (solo admin)

const API_TICKETS = `${API_BASE}/tickets/`;
const API_PROVEEDORES = `${API_BASE}/suppliers/`;
const API_PRODUCTOS = `${API_BASE}/products/`;
const API_FACTURAS = `${API_BASE}/facturas/`;
const API_TARIFAS = `${API_BASE}/tarifas/`;
const CAMPOS_TARIFA = ["normal", "mas_de_55", "mas_de_60", "hacienda"];
const PRODUCTO_HACIENDA = "Hacienda";  // se reconoce por el nombre exacto del producto
const METODOS_DE_PAGO = ["Transferencia", "Efectivo", "Cheque", "E-Cheq", "Cuenta Corriente"];

// Guardia de rol (obtenerSesion, borrarToken, fetchConToken y cerrarSesion vienen de auth.js)
const sesion = obtenerSesion();
const accesoPermitido = sesion !== null && sesion.rol === "admin";
if (!accesoPermitido) {
    borrarToken();
    location.replace("login.html");
}

// Elementos

const $ = (id) => document.getElementById(id);
const buscarProveedor = $("buscar-proveedor");
const fechaDesde = $("fecha-desde");
const fechaHasta = $("fecha-hasta");
const btnGenerar = $("btn-generar");
const mensaje = $("mensaje");
const tablaResumen = $("tabla-resumen");
const tablaDetalle = $("tabla-detalle");
const tablaFacturas = $("tabla-facturas");
const modalFactura = $("modal-generar-factura");
const facturaMetodo = $("factura-metodo");
const facturaEstado = $("factura-estado");
const modalPago = $("modal-pago");
const pagoMetodo = $("pago-metodo");
const modalConfirmar = $("modal-confirmar");
const modalContacto = $("modal-contacto");

// Estado

let tickets = [];            // sin proveedor elegido: las no facturadas de todos; con uno: las suyas en el rango
let ultimoPedido = 0;        // si se cambia de proveedor rápido, se descartan las respuestas viejas
let proveedores = [];        // [{ id, name, cuit, telefono }] ordenados por nombre
let productosPorId = {};
let tarifa = null;           // { normal, mas_de_55, mas_de_60, hacienda }
let facturas = [];           // ya vienen ordenadas de la más nueva a la más vieja
let proveedorElegido = null; // { id, name, cuit, telefono } o null (vista general)
let facturaEnAccion = null;  // la factura a pagar o anular
let pesadaEnAccion = null;   // la pesada a pagar por separado (null: el modal de pago es de una factura)
let seleccionadas = new Set(); // ids de las pesadas tildadas para facturar; arranca vacío

// Utilidades

function mostrarMensaje(texto, tipo) {
    mensaje.textContent = texto;
    mensaje.className = `aviso ${tipo === "ok" ? "aviso-ok" : "aviso-error"}`;
    mensaje.style.display = "block";
}

function textoDeError(detail) {
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) return detail.map((e) => e.msg.replace(/^Value error, /, "")).join(" | ");
    return "Error desconocido";
}

function mostrarError(elemento, texto) {
    elemento.textContent = texto;
    elemento.style.display = "block";
}

const formatoFecha = (fecha) => fecha.split("-").reverse().join("/");
const formatoKilos = (valor) => (valor === null ? "—" : `${valor.toLocaleString("es-AR")} kg`);
const formatoPesos = (valor) => valor.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// El CUIT se guarda con 11 números; se muestra 20-12345678-9
const formatoCuit = (cuit) => (cuit ? `${cuit.slice(0, 2)}-${cuit.slice(2, 10)}-${cuit.slice(10)}` : "—");
const nombreProveedor = (id) => proveedores.find((p) => p.id === id)?.name ?? `Proveedor ${id}`;

function fechaDeHoy() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function crearCelda(texto) {
    const td = document.createElement("td");
    td.textContent = texto;
    return td;
}

function crearCartel(texto, color) {
    const cartel = document.createElement("span");
    cartel.className = `cartel ${color}`; // cartel-azul | cartel-rojo | cartel-verde | cartel-amarillo | cartel-neutro
    cartel.textContent = texto;
    return cartel;
}

function celdaCon(...hijos) {
    const td = document.createElement("td");
    td.append(...hijos);
    return td;
}

function crearBoton(texto, clase, alHacerClic) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = `boton boton-chico ${clase}`;
    boton.textContent = texto;
    boton.addEventListener("click", alHacerClic);
    return boton;
}

function mostrarFilaUnica(tbody, texto, columnas) {
    const fila = document.createElement("tr");
    const celda = crearCelda(texto);
    celda.colSpan = columnas;
    celda.className = "centrado";
    fila.appendChild(celda);
    tbody.replaceChildren(fila);
}

function opcionesDeMetodo(select) {
    select.replaceChildren(...METODOS_DE_PAGO.map((m) => {
        const opcion = document.createElement("option");
        opcion.value = m;
        opcion.textContent = m;
        return opcion;
    }));
}

// Período y pesadas

// Abiertas y cerradas se facturan igual (la abierta se cobra aunque el camión no vuelva);
// una pesada pagada por separado ya no se factura. Las anuladas ya se descartan al cargar
const pendienteDeFacturar = (t) => t.estado !== "anulado" && !t.facturado && !t.pagado;
const sumaNeto = (lista) => lista.reduce((suma, t) => suma + (t.peso_neto ?? 0), 0);  // la abierta no tiene neto
const textoAbiertas = (lista) => {
    const n = lista.filter((t) => t.estado === "abierto").length;
    return n === 0 ? "" : ` (${n} ${n === 1 ? "abierta" : "abiertas"})`;
};
const rangoCompleto = () => fechaDesde.value !== "" && fechaHasta.value !== "";
const rangoInvalido = () => rangoCompleto() && fechaDesde.value > fechaHasta.value;

function enRango(t) {
    if (fechaDesde.value !== "" && t.fecha < fechaDesde.value) return false;
    if (fechaHasta.value !== "" && t.fecha > fechaHasta.value) return false;
    return true;
}

// Las del proveedor elegido que se ven en la tabla y se pueden tildar
function pesadasFacturables() {
    if (proveedorElegido === null || rangoInvalido()) return [];
    return tickets.filter((t) => t.supplier_id === proveedorElegido.id && enRango(t) && pendienteDeFacturar(t));
}

// Las tildadas: las que entran en la factura nueva
const pesadasAFacturar = () => pesadasFacturables().filter((t) => seleccionadas.has(t.id));
const totalDe = (lista) => Math.round(lista.reduce((suma, t) => suma + precioDe(t), 0) * 100) / 100;

// Al recargar se destildan las que ya no se ven o ya no se pueden facturar (pagadas, anuladas, otro filtro)
function depurarSeleccion() {
    const vigentes = new Set(pesadasFacturables().map((t) => t.id));
    seleccionadas = new Set([...seleccionadas].filter((id) => vigentes.has(id)));
}

function alternarPesada(t, tildada) {
    if (tildada) seleccionadas.add(t.id);
    else seleccionadas.delete(t.id);
    renderizarDetalle();
    actualizarBotonGenerar();
}

// Tilda todas las que se ven; si ya estaban todas, las destilda
function alternarTodas() {
    const visibles = pesadasFacturables();
    const todas = visibles.length > 0 && visibles.every((t) => seleccionadas.has(t.id));
    seleccionadas = todas ? new Set() : new Set(visibles.map((t) => t.id));
    renderizarDetalle();
    actualizarBotonGenerar();
}

function renderizarSeleccion() {
    const visibles = pesadasFacturables();
    const elegidas = pesadasAFacturar();
    const boton = $("btn-seleccionar-todas");
    boton.disabled = visibles.length === 0;
    boton.textContent = visibles.length > 0 && elegidas.length === visibles.length ? "Quitar selección" : "Seleccionar todas";
    $("resumen-seleccion").textContent = elegidas.length === 0
        ? (visibles.length === 0 ? "No hay pesadas para facturar" : "Ninguna pesada seleccionada")
        : `${elegidas.length} ${elegidas.length === 1 ? "seleccionada" : "seleccionadas"}${textoAbiertas(elegidas)} · ` +
          `$ ${formatoPesos(totalDe(elegidas))}`;
}

// Vista general: estado por proveedor

// propios: solo las pesadas sin facturar del proveedor (abiertas y cerradas)
function cartelDeProveedor(propios) {
    const pendientes = propios.filter(pendienteDeFacturar).length;
    if (pendientes > 0) return crearCartel(`${pendientes} sin facturar`, "cartel-rojo");
    // Lo que queda sin facturar son pesadas ya pagadas por separado
    if (propios.length > 0) return crearCartel("Todo pagado", "cartel-verde");
    return crearCartel("Nada para facturar", "cartel-azul");
}

function renderizarResumen() {
    const texto = buscarProveedor.value.trim().toLowerCase();
    const visibles = proveedores.filter((p) => p.name.toLowerCase().includes(texto));
    if (visibles.length === 0) {
        mostrarFilaUnica(tablaResumen, proveedores.length === 0
            ? "No hay proveedores cargados" : "Ningún proveedor coincide con la búsqueda", 3);
        return;
    }
    tablaResumen.replaceChildren(...visibles.map((p) => {
        const propios = tickets.filter((t) => t.supplier_id === p.id);
        const fila = document.createElement("tr");
        fila.className = "fila-proveedor";
        fila.title = `Ver las pesadas y facturas de ${p.name}`;
        fila.addEventListener("click", () => elegirProveedor(p));
        const nombre = document.createElement("strong");
        nombre.textContent = p.name;
        fila.append(
            celdaCon(nombre),
            crearCelda(`${propios.length}${textoAbiertas(propios)}`),
            celdaCon(cartelDeProveedor(propios)),
        );
        return fila;
    }));
}

// Vista de un proveedor: sus pesadas

function renderizarDatosEmpresa() {
    $("dato-cuit").textContent = formatoCuit(proveedorElegido.cuit);
    $("dato-telefono").textContent = proveedorElegido.telefono || "—";
}

function renderizarDetalle() {
    $("titulo-detalle").textContent = `Pesadas de ${proveedorElegido.name}`;
    renderizarDatosEmpresa();
    const resumen = $("resumen-detalle");
    if (rangoInvalido()) {
        resumen.textContent = "";
        renderizarSeleccion();
        mostrarFilaUnica(tablaDetalle, "La fecha Desde es posterior a Hasta", 10);
        return;
    }
    const propios = tickets.filter((t) => t.supplier_id === proveedorElegido.id && enRango(t));
    const pendientes = propios.filter(pendienteDeFacturar);
    resumen.textContent = `${propios.length} ${propios.length === 1 ? "pesada" : "pesadas"} · ` +
        `${pendientes.length} sin facturar${textoAbiertas(pendientes)} · neto pendiente: ${formatoKilos(sumaNeto(pendientes))}`;
    renderizarSeleccion();
    if (propios.length === 0) {
        mostrarFilaUnica(tablaDetalle, fechaDesde.value || fechaHasta.value
            ? "No hay pesadas en ese rango de fechas" : "Este proveedor no tiene pesadas", 10);
        return;
    }
    const numeroPorFactura = Object.fromEntries(facturas.map((f) => [f.id, f.numero_factura]));
    tablaDetalle.replaceChildren(...propios.map((t) => {
        const estado = celdaCon(t.facturado ? crearCartel("Facturado", "cartel-azul")
            : t.pagado ? crearCartel("Pagada", "cartel-verde") : crearCartel("No facturado", "cartel-rojo"));
        if (t.estado === "abierto") estado.append(crearCartel("Abierto", "cartel-neutro"));
        const fila = document.createElement("tr");
        if (seleccionadas.has(t.id)) fila.className = "fila-seleccionada";
        fila.append(
            celdaDeSeleccion(t),
            crearCelda(numeroDeTicket(t)),
            crearCelda(t.hora ? `${formatoFecha(t.fecha)} ${t.hora.slice(0, 5)}` : formatoFecha(t.fecha)),
            crearCelda(t.patente ?? "—"),
            crearCelda(t.product_id === null ? "—" : (productosPorId[t.product_id] ?? t.product_id)),
            crearCelda(formatoKilos(t.peso_neto)),
            estado,
            crearCelda(t.factura_id === null ? "—" : (numeroPorFactura[t.factura_id] ?? `#${t.factura_id}`)),
            celdaDePrecio(t),
            celdaDePago(t),
        );
        return fila;
    }));
}

// Cuadradito para elegir la pesada; solo en las que se pueden facturar
function celdaDeSeleccion(t) {
    const celda = celdaCon();
    celda.className = "col-seleccion";
    if (!pendienteDeFacturar(t)) return celda;
    const casilla = document.createElement("input");
    casilla.type = "checkbox";
    casilla.className = "casilla-pesada";
    casilla.checked = seleccionadas.has(t.id);
    casilla.setAttribute("aria-label", `Facturar el ticket ${numeroDeTicket(t)}`);
    casilla.addEventListener("change", () => alternarPesada(t, casilla.checked));
    celda.appendChild(casilla);
    return celda;
}

// Precio: misma regla que precio_predeterminado() en backend/models/tarifa_model.py.
// La abierta no tiene bruto: va a tarifa normal (si era un camión pesado, se le pone el precio a mano)
function precioPredeterminado(t) {
    if (productosPorId[t.product_id] === PRODUCTO_HACIENDA) return tarifa.hacienda;
    if (t.peso_bruto > 60000) return tarifa.mas_de_60;
    if (t.peso_bruto > 55000) return tarifa.mas_de_55;
    return tarifa.normal;
}

const precioDe = (t) => t.precio ?? precioPredeterminado(t);

// Solo se edita mientras está sin pagar ni facturar (abierta o cerrada); vacío vuelve al predeterminado
function celdaDePrecio(t) {
    if (t.facturado || t.pagado) return crearCelda("—");
    const campo = document.createElement("input");
    campo.type = "number";
    campo.min = "0.01";
    campo.step = "0.01";
    campo.className = "campo campo-precio";
    campo.value = precioDe(t);
    campo.title = t.precio === null ? "Precio predeterminado: escribí otro para cambiarlo" : "Precio puesto a mano: borralo para volver al predeterminado";
    campo.setAttribute("aria-label", `Precio del ticket ${numeroDeTicket(t)}`);
    campo.addEventListener("change", () => guardarPrecio(t, campo.value));
    return celdaCon(campo);
}

async function guardarPrecio(t, valor) {
    const precio = valor === "" ? null : Number(valor);
    if (precio !== null && !(precio > 0)) return mostrarMensaje("El precio tiene que ser mayor a 0", "error");
    mensaje.className = "aviso aviso-error";  // si falla, enviar muestra el error en el aviso
    const actualizado = await enviar(`${API_TICKETS}${t.id}/precio`, "PATCH", { precio }, mensaje);
    if (actualizado === null) return;
    mostrarMensaje(`Ticket ${numeroDeTicket(actualizado)}: $ ${formatoPesos(precioDe(actualizado))}` +
        (actualizado.precio === null ? " (predeterminado)" : ""), "ok");
    await recargarTickets();
}

// Facturada: se paga con su factura (bloqueado). Abierta o cerrada sin facturar: se paga sola
function celdaDePago(t) {
    const celda = celdaCon();
    celda.style.whiteSpace = "nowrap";
    if (t.facturado) celda.textContent = "Con la factura";
    else if (t.pagado) {
        celda.append(`${t.metodo_pago} · $ ${formatoPesos(t.monto_pagado)} `,
            crearBoton("Quitar pago", "boton-gris", () => quitarPagoPesada(t)));
    } else celda.append(crearBoton("Registrar pago", "boton-principal", () => abrirPagoPesada(t)));
    return celda;
}

// Facturas (todas o las del proveedor elegido)

function renderizarFacturas() {
    const deUno = proveedorElegido !== null;
    $("titulo-facturas").textContent = deUno ? `Historial de facturas de ${proveedorElegido.name}` : "Últimas facturas emitidas";
    $("col-proveedor").style.display = deUno ? "none" : "";
    const lista = deUno ? facturas.filter((f) => f.supplier_id === proveedorElegido.id) : facturas;
    if (lista.length === 0) {
        mostrarFilaUnica(tablaFacturas, "Todavía no hay facturas", 9);
        return;
    }
    tablaFacturas.replaceChildren(...lista.map((f) => {
        const acciones = celdaCon();
        acciones.style.whiteSpace = "nowrap";
        if (f.anulada) {
            acciones.append(crearCartel("Anulada", "cartel-neutro"));
            acciones.title = `Anulada por ${f.anulado_por} el ${formatoFecha(f.anulado_en.slice(0, 10))}: ${f.motivo_anulacion}`;
        } else {
            if (!f.pagado) acciones.append(crearBoton("Registrar pago", "boton-principal", () => abrirPago(f)));
            acciones.append(crearBoton("Anular", "boton-rojo-contorno", () => abrirAnular(f)));
        }

        const fila = document.createElement("tr");
        fila.append(crearCelda(f.numero_factura), crearCelda(formatoFecha(f.fecha_factura)));
        if (!deUno) fila.append(crearCelda(nombreProveedor(f.supplier_id)));
        fila.append(
            crearCelda(`${formatoFecha(f.fecha_desde)} al ${formatoFecha(f.fecha_hasta)}`),
            crearCelda(f.cantidad_tickets),
            crearCelda(formatoPesos(f.total)),
            celdaCon(f.pagado ? crearCartel("Pagada", "cartel-verde") : crearCartel("Pendiente", "cartel-amarillo")),
            crearCelda(f.metodo_pago ?? "—"),
            acciones,
        );
        return fila;
    }));
}

// Navegación

function actualizarBotonGenerar() {
    const cantidad = pesadasAFacturar().length;
    btnGenerar.disabled = cantidad === 0;
    if (proveedorElegido === null) btnGenerar.title = "Elegí un proveedor";
    else if (rangoInvalido()) btnGenerar.title = "La fecha Desde es posterior a Hasta";
    else if (cantidad === 0) btnGenerar.title = "Tildá las pesadas que querés facturar";
    else btnGenerar.title = `Facturar ${cantidad} ${cantidad === 1 ? "pesada" : "pesadas"} de ${proveedorElegido.name}`;
}

function renderizar() {
    const deUno = proveedorElegido !== null;
    $("vista-resumen").style.display = deUno ? "none" : "block";
    $("vista-detalle").style.display = deUno ? "block" : "none";
    if (deUno) renderizarDetalle();
    else renderizarResumen();
    renderizarFacturas();
    actualizarBotonGenerar();
}

function elegirProveedor(proveedor) {
    proveedorElegido = proveedor;
    seleccionadas = new Set();
    buscarProveedor.value = proveedor.name;
    recargarTickets();
}

// Si lo escrito coincide con un proveedor (sin importar mayúsculas), se elige; si no, filtra el resumen
function alEscribirProveedor() {
    const antes = proveedorElegido?.id;
    const texto = buscarProveedor.value.trim().toLowerCase();
    proveedorElegido = proveedores.find((p) => p.name.toLowerCase() === texto) ?? null;
    if (proveedorElegido?.id !== antes) {
        seleccionadas = new Set();  // otro proveedor: arranca sin ninguna tildada
        recargarTickets();
    }
    else renderizar();
}

// Carga de datos (la API es la fuente de verdad)

async function pedirJSON(url) {
    const respuesta = await fetchConToken(url);
    if (!respuesta.ok) throw new Error(`Error ${respuesta.status} en ${url}`);
    return respuesta.json();
}

// Trae solo lo que muestra la vista actual (no todas las pesadas de la historia).
// Devuelve false si mientras tanto se pidió otra cosa (esa respuesta es la que vale).
async function cargarTickets() {
    const pedido = ++ultimoPedido;
    let consulta = "?facturado=false";
    if (proveedorElegido !== null) {
        consulta = `?supplier_id=${proveedorElegido.id}`;
        if (!rangoInvalido() && fechaDesde.value !== "") consulta += `&desde=${fechaDesde.value}`;
        if (!rangoInvalido() && fechaHasta.value !== "") consulta += `&hasta=${fechaHasta.value}`;
    }
    const lista = await pedirJSON(API_TICKETS + consulta);
    if (pedido !== ultimoPedido) return false;
    tickets = lista.filter((t) => t.estado !== "anulado");  // no se facturan ni cuentan
    depurarSeleccion();
    return true;
}

async function recargarTickets() {
    try {
        if (await cargarTickets()) renderizar();
    } catch (error) {
        console.error("Error al cargar las pesadas:", error);
        mostrarFilaUnica(proveedorElegido === null ? tablaResumen : tablaDetalle, "No se pudieron cargar las pesadas",
            proveedorElegido === null ? 3 : 10);
    }
}

async function cargarTodo() {
    try {
        let listaProveedores, listaProductos;
        [listaProveedores, listaProductos, facturas, tarifa] = await Promise.all([
            pedirJSON(API_PROVEEDORES), pedirJSON(API_PRODUCTOS), pedirJSON(API_FACTURAS), pedirJSON(API_TARIFAS),
        ]);
        for (const campo of CAMPOS_TARIFA) $(`tarifa-${campo}`).value = tarifa[campo];
        proveedores = listaProveedores.map((p) => ({ id: p.id, name: p.name, cuit: p.cuit, telefono: p.telefono })).sort((a, b) => a.name.localeCompare(b.name));
        productosPorId = Object.fromEntries(listaProductos.map((p) => [p.id, p.name]));
        $("lista-proveedores").replaceChildren(...proveedores.map((p) => {
            const opcion = document.createElement("option");
            opcion.value = p.name;
            return opcion;
        }));
        if (proveedorElegido !== null) proveedorElegido = proveedores.find((p) => p.id === proveedorElegido.id) ?? null;
        if (await cargarTickets()) renderizar();
    } catch (error) {
        console.error("Error al cargar los datos:", error);
        mostrarFilaUnica(tablaResumen, "No se pudieron cargar los datos", 3);
        mostrarFilaUnica(tablaFacturas, "No se pudieron cargar las facturas", 9);
    }
}

// Pedidos a la API con el error dentro del modal (400 / 404 / 409 / 422)

async function enviar(url, metodo, cuerpo, elementoError) {
    try {
        const respuesta = await fetchConToken(url, {
            method: metodo,
            headers: { "Content-Type": "application/json" },
            body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        });
        if (respuesta.ok) return respuesta.status === 204 ? {} : await respuesta.json();
        const error = await respuesta.json().catch(() => ({}));
        mostrarError(elementoError, error.detail ? textoDeError(error.detail) : `Error ${respuesta.status}`);
    } catch (error) {
        console.error(`Error en ${metodo} ${url}:`, error);
        mostrarError(elementoError, "No se pudo conectar con el servidor.");
    }
    return null;
}

const cerrarModal = (modal) => { modal.style.display = "none"; };

// Generar factura

function abrirGenerar() {
    const lote = pesadasAFacturar();
    if (lote.length === 0) return;
    // El período de la factura va de la primera a la última pesada tildada (lo mismo calcula el backend)
    const fechas = lote.map((t) => t.fecha).sort();
    $("factura-resumen").textContent =
        `${proveedorElegido.name} · del ${formatoFecha(fechas[0])} al ${formatoFecha(fechas.at(-1))} · ` +
        `${lote.length} ${lote.length === 1 ? "pesada" : "pesadas"}${textoAbiertas(lote)} · ${formatoKilos(sumaNeto(lote))} netos`;
    $("form-factura").reset();
    $("factura-fecha").value = fechaDeHoy();
    $("factura-total").value = totalDe(lote);
    actualizarMetodoFactura();
    $("factura-error").style.display = "none";
    modalFactura.style.display = "block";
    setTimeout(() => $("factura-numero").focus(), 50);
}

// El método de pago solo se elige (y es obligatorio) si la factura está pagada
function actualizarMetodoFactura() {
    facturaMetodo.disabled = facturaEstado.value !== "pagada";
}

$("form-factura").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorEl = $("factura-error");
    const pagado = facturaEstado.value === "pagada";
    const datos = {
        supplier_id: proveedorElegido.id,
        numero_factura: $("factura-numero").value.trim(),
        fecha_factura: $("factura-fecha").value,
        ticket_ids: pesadasAFacturar().map((t) => t.id),  // el backend rechaza (409) si alguna cambió mientras tanto
        total: Number($("factura-total").value),
        pagado,
        metodo_pago: pagado ? facturaMetodo.value : null,
    };
    if (datos.numero_factura === "") return mostrarError(errorEl, "El N° de factura es obligatorio");
    if (datos.fecha_factura === "") return mostrarError(errorEl, "La fecha de factura es obligatoria");
    if (!(datos.total > 0)) return mostrarError(errorEl, "El total tiene que ser mayor a 0");

    const guardar = $("factura-guardar");
    guardar.disabled = true;
    const creada = await enviar(API_FACTURAS, "POST", datos, errorEl);
    guardar.disabled = false;
    if (creada === null) return;
    cerrarModal(modalFactura);
    seleccionadas = new Set();
    mostrarMensaje(`Factura ${creada.numero_factura} generada con ${creada.cantidad_tickets} ${creada.cantidad_tickets === 1 ? "pesada" : "pesadas"}`, "ok");
    await cargarTodo();
});

// Registrar pago

function abrirModalPago(titulo, conMonto) {
    $("pago-titulo").textContent = titulo;
    $("pago-error").style.display = "none";
    $("pago-monto-fila").style.display = conMonto ? "" : "none";
    $("pago-monto").value = "";
    pagoMetodo.value = METODOS_DE_PAGO[0];
    modalPago.style.display = "block";
}

function abrirPago(factura) {
    facturaEnAccion = factura;
    pesadaEnAccion = null;
    abrirModalPago(`Registrar pago de ${factura.numero_factura}`, false);
}

function abrirPagoPesada(t) {
    pesadaEnAccion = t;
    abrirModalPago(`Pago del ticket ${numeroDeTicket(t)}`, true);
    $("pago-monto").value = precioDe(t);
    setTimeout(() => $("pago-monto").focus(), 50);
}

async function guardarPagoPesada() {
    const monto = Number($("pago-monto").value);
    if (!(monto > 0)) return mostrarError($("pago-error"), "El monto tiene que ser mayor a 0");
    const pagada = await enviar(`${API_TICKETS}${pesadaEnAccion.id}/pago`, "PATCH",
        { pagado: true, metodo_pago: pagoMetodo.value, monto }, $("pago-error"));
    if (pagada === null) return;
    cerrarModal(modalPago);
    mostrarMensaje(`Ticket ${numeroDeTicket(pagada)} pagado: $ ${formatoPesos(pagada.monto_pagado)} (${pagada.metodo_pago})`, "ok");
    await recargarTickets();
}

async function quitarPagoPesada(t) {
    if (!confirm(`¿Quitar el pago del ticket ${numeroDeTicket(t)}? Vuelve a quedar sin facturar.`)) return;
    mensaje.className = "aviso aviso-error";  // si falla, enviar muestra el error en el aviso
    const pendiente = await enviar(`${API_TICKETS}${t.id}/pago`, "PATCH", { pagado: false }, mensaje);
    if (pendiente === null) return;
    mostrarMensaje(`Se quitó el pago del ticket ${numeroDeTicket(pendiente)}`, "ok");
    await recargarTickets();
}

$("pago-guardar").addEventListener("click", async () => {
    if (pesadaEnAccion !== null) return guardarPagoPesada();
    const actualizada = await enviar(`${API_FACTURAS}${facturaEnAccion.id}/pago`, "PATCH",
        { pagado: true, metodo_pago: pagoMetodo.value }, $("pago-error"));
    if (actualizada === null) return;
    cerrarModal(modalPago);
    mostrarMensaje(`Factura ${actualizada.numero_factura} pagada (${actualizada.metodo_pago})`, "ok");
    await cargarTodo();
});

// Datos de la empresa (CUIT y teléfono, opcionales)

function abrirContacto() {
    $("contacto-titulo").textContent = `Datos de ${proveedorElegido.name}`;
    $("contacto-cuit").value = proveedorElegido.cuit ? formatoCuit(proveedorElegido.cuit) : "";
    $("contacto-telefono").value = proveedorElegido.telefono ?? "";
    $("contacto-error").style.display = "none";
    modalContacto.style.display = "block";
    setTimeout(() => $("contacto-cuit").focus(), 50);
}

$("form-contacto").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorEl = $("contacto-error");
    const cuit = $("contacto-cuit").value.trim();
    const telefono = $("contacto-telefono").value.trim();
    if (cuit !== "" && cuit.replace(/\D/g, "").length !== 11) return mostrarError(errorEl, "El CUIT tiene que tener 11 números");
    const guardar = $("contacto-guardar");
    guardar.disabled = true;
    const actualizado = await enviar(`${API_PROVEEDORES}${proveedorElegido.id}/contacto`, "PATCH",
        { cuit: cuit || null, telefono: telefono || null }, errorEl);
    guardar.disabled = false;
    if (actualizado === null) return;
    // Se actualiza en la lista y en el elegido (son el mismo objeto)
    Object.assign(proveedorElegido, { cuit: actualizado.cuit, telefono: actualizado.telefono });
    cerrarModal(modalContacto);
    renderizarDatosEmpresa();
    mostrarMensaje(`Datos de ${actualizado.name} guardados`, "ok");
});

// Precios predeterminados

$("form-tarifas").addEventListener("submit", async (event) => {
    event.preventDefault();
    const datos = Object.fromEntries(CAMPOS_TARIFA.map((c) => [c, Number($(`tarifa-${c}`).value)]));
    mensaje.className = "aviso aviso-error";
    const guardada = await enviar(API_TARIFAS, "PUT", datos, mensaje);
    if (guardada === null) return;
    tarifa = guardada;
    mostrarMensaje("Precios guardados: las pesadas sin precio a mano ya usan los nuevos", "ok");
    renderizar();
});

// Anular factura

function abrirAnular(factura) {
    facturaEnAccion = factura;
    $("confirmar-texto").textContent =
        `Se va a anular la factura ${factura.numero_factura} de ${nombreProveedor(factura.supplier_id)}. ` +
        `Sus ${factura.cantidad_tickets} ${factura.cantidad_tickets === 1 ? "pesada vuelve" : "pesadas vuelven"} a quedar sin facturar.`;
    $("confirmar-motivo").value = "";
    $("confirmar-error").style.display = "none";
    modalConfirmar.style.display = "block";
    setTimeout(() => $("confirmar-motivo").focus(), 50);
}

$("confirmar-aceptar").addEventListener("click", async () => {
    const motivo = $("confirmar-motivo").value.trim();
    if (motivo.length < 3) return mostrarError($("confirmar-error"), "El motivo debe tener al menos 3 caracteres");
    const anulada = await enviar(`${API_FACTURAS}${facturaEnAccion.id}/anular`, "PATCH", { motivo }, $("confirmar-error"));
    if (anulada === null) return;
    cerrarModal(modalConfirmar);
    mostrarMensaje(`Factura ${facturaEnAccion.numero_factura} anulada`, "ok");
    await cargarTodo();
});

// Eventos y arranque

opcionesDeMetodo(facturaMetodo);
opcionesDeMetodo(pagoMetodo);
facturaEstado.addEventListener("change", actualizarMetodoFactura);
buscarProveedor.addEventListener("input", alEscribirProveedor);
fechaDesde.addEventListener("change", recargarTickets);
fechaHasta.addEventListener("change", recargarTickets);
btnGenerar.addEventListener("click", abrirGenerar);
$("btn-seleccionar-todas").addEventListener("click", alternarTodas);
$("btn-editar-contacto").addEventListener("click", abrirContacto);
$("contacto-cancelar").addEventListener("click", () => cerrarModal(modalContacto));
$("factura-cancelar").addEventListener("click", () => cerrarModal(modalFactura));
$("pago-cancelar").addEventListener("click", () => cerrarModal(modalPago));
$("confirmar-cancelar").addEventListener("click", () => cerrarModal(modalConfirmar));
for (const modal of [modalFactura, modalPago, modalConfirmar, modalContacto]) {
    modal.addEventListener("click", (event) => { if (event.target === modal) cerrarModal(modal); }); // fondo oscuro
}
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") [modalFactura, modalPago, modalConfirmar, modalContacto].forEach(cerrarModal);
});
$("btn-limpiar").addEventListener("click", () => {
    buscarProveedor.value = "";
    fechaDesde.value = "";
    fechaHasta.value = "";
    proveedorElegido = null;
    seleccionadas = new Set();
    mensaje.style.display = "none";
    recargarTickets();
});
$("btn-logout").addEventListener("click", cerrarSesion);

if (accesoPermitido) {
    $("nombre-usuario").textContent = sesion.username;
    cargarTodo();
}
