// gastos.js: lista de gastos de la báscula, pagados o pendientes de vencer (solo admin)

const API_GASTOS = `${API_BASE}/gastos/`;
const METODOS_DE_PAGO = ["Transferencia", "Efectivo", "Cheque", "E-Cheq", "Cuenta Corriente"];
// Sugerencias de la categoría: se suman las que ya se usaron. Se puede escribir cualquier otra
const CATEGORIAS_SUGERIDAS = ["Luz", "Gas", "Agua", "Internet", "Teléfono", "Sueldos", "Cargas sociales", "Combustible",
                              "Mantenimiento", "Impuestos", "Seguros", "Alquiler", "Insumos", "Honorarios", "Otros"];
const MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const DIAS_AVISO = 7; // un pendiente que vence dentro de una semana se marca en amarillo

// Guardia de rol (obtenerSesion, borrarToken, fetchConToken y cerrarSesion vienen de auth.js)
const sesion = obtenerSesion();
const accesoPermitido = sesion !== null && sesion.rol === "admin";
if (!accesoPermitido) {
    borrarToken();
    location.replace("login.html");
}

const $ = (id) => document.getElementById(id);
const mensaje = $("mensaje");
const tablaGastos = $("tabla-gastos");
const filtroEstado = $("filtro-estado");
const filtroCategoria = $("filtro-categoria");
const filtroDesde = $("filtro-desde");
const filtroHasta = $("filtro-hasta");
const filtroTexto = $("filtro-texto");
const modalGasto = $("modal-gasto");
const modalPago = $("modal-pago");
const modalBorrar = $("modal-borrar");
const gastoEstado = $("gasto-estado");
const gastoMetodo = $("gasto-metodo");
const MODALES = [modalGasto, modalPago, modalBorrar];

let gastos = [];            // del más nuevo al más viejo (así los manda la API)
let gastoEnEdicion = null;  // null: el formulario crea uno nuevo
let gastoEnAccion = null;   // el gasto a pagar o borrar

// Utilidades

function mostrarMensaje(texto, tipo) {
    mensaje.textContent = texto;
    mensaje.className = `aviso ${tipo === "ok" ? "aviso-ok" : "aviso-error"}`;
    mensaje.style.display = texto ? "block" : "none";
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

const formatoFecha = (fecha) => (fecha ? fecha.split("-").reverse().join("/") : "—");
const formatoPesos = (valor) => valor.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatoPeriodo = (periodo) => {
    if (!periodo) return "—";
    const [anio, mes] = periodo.split("-");
    return `${MESES_CORTOS[Number(mes) - 1]} ${anio}`;
};

function fechaDeHoy() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Días entre hoy y una fecha YYYY-MM-DD (negativo si ya pasó)
function diasHasta(fecha) {
    const [a, m, d] = fecha.split("-").map(Number);
    const hoy = new Date();
    return Math.round((Date.UTC(a, m - 1, d) - Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) / 86400000);
}

const estaVencido = (g) => !g.pagado && g.vencimiento !== null && diasHasta(g.vencimiento) < 0;

function crearCelda(texto, clase) {
    const td = document.createElement("td");
    td.textContent = texto;
    if (clase) td.className = clase;
    return td;
}

function crearCartel(texto, color) {
    const cartel = document.createElement("span");
    cartel.className = `cartel ${color}`;
    cartel.textContent = texto;
    return cartel;
}

function crearBoton(texto, clase, alHacerClic) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = `boton boton-chico ${clase}`;
    boton.textContent = texto;
    boton.addEventListener("click", alHacerClic);
    return boton;
}

function opcionesDeMetodo(select) {
    select.replaceChildren(...METODOS_DE_PAGO.map((m) => {
        const opcion = document.createElement("option");
        opcion.value = m;
        opcion.textContent = m;
        return opcion;
    }));
}

function filaUnica(texto) {
    const tr = document.createElement("tr");
    const td = crearCelda(texto, "centrado");
    td.colSpan = 9;
    tr.appendChild(td);
    tablaGastos.replaceChildren(tr);
}

// Resumen arriba de la lista: sobre todos los gastos, sin filtros

function tarjetaKpi(titulo, valor, detalle, color) {
    const tarjeta = document.createElement("div");
    tarjeta.className = "tarjeta";
    const partes = [["kpi-titulo", titulo], [`kpi-valor ${color}`, valor], ["kpi-detalle", detalle]];
    tarjeta.append(...partes.map(([clase, texto]) => {
        const div = document.createElement("div");
        div.className = clase;
        div.textContent = texto;
        return div;
    }));
    return tarjeta;
}

const suma = (lista) => lista.reduce((total, g) => total + g.monto, 0);
const cantidad = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;

function pintarKpis() {
    const pendientes = gastos.filter((g) => !g.pagado);
    const vencidos = pendientes.filter(estaVencido);
    const porVencer = pendientes.filter((g) => g.vencimiento !== null && diasHasta(g.vencimiento) >= 0
                                               && diasHasta(g.vencimiento) <= DIAS_AVISO);
    const anio = String(new Date().getFullYear());
    const pagadosDelAnio = gastos.filter((g) => g.pagado && g.fecha.startsWith(anio));
    $("kpis").replaceChildren(
        tarjetaKpi("Pendiente de pago", `$ ${formatoPesos(suma(pendientes))}`,
                   cantidad(pendientes.length, "gasto sin pagar", "gastos sin pagar"), "kpi-ambar"),
        tarjetaKpi("Vencidos", `$ ${formatoPesos(suma(vencidos))}`,
                   vencidos.length ? cantidad(vencidos.length, "gasto vencido", "gastos vencidos") : "Nada vencido", "kpi-rojo"),
        tarjetaKpi(`Vencen en ${DIAS_AVISO} días`, `$ ${formatoPesos(suma(porVencer))}`,
                   cantidad(porVencer.length, "gasto", "gastos"), "kpi-ambar"),
        tarjetaKpi(`Pagado en ${anio}`, `$ ${formatoPesos(suma(pagadosDelAnio))}`,
                   cantidad(pagadosDelAnio.length, "gasto", "gastos"), "kpi-verde"),
    );
}

// Filtros y lista

function categoriasUsadas() {
    return [...new Set(gastos.map((g) => g.categoria))].sort((a, b) => a.localeCompare(b, "es"));
}

function llenarCategorias() {
    const elegida = filtroCategoria.value;
    const usadas = categoriasUsadas();
    filtroCategoria.replaceChildren(new Option("Todas", ""), ...usadas.map((c) => new Option(c, c)));
    filtroCategoria.value = usadas.includes(elegida) ? elegida : "";
    // Sugerencias del formulario: las usadas primero, después las predefinidas que falten
    const sugeridas = [...usadas, ...CATEGORIAS_SUGERIDAS.filter((c) => !usadas.some((u) => u.toLowerCase() === c.toLowerCase()))];
    $("lista-categorias").replaceChildren(...sugeridas.map((c) => new Option(c)));
}

function pasaFiltros(g) {
    const estado = filtroEstado.value;
    if (estado === "pendiente" && g.pagado) return false;
    if (estado === "pagado" && !g.pagado) return false;
    if (estado === "vencido" && !estaVencido(g)) return false;
    if (filtroCategoria.value && g.categoria !== filtroCategoria.value) return false;
    if (filtroDesde.value && g.fecha < filtroDesde.value) return false;
    if (filtroHasta.value && g.fecha > filtroHasta.value) return false;
    const texto = filtroTexto.value.trim().toLowerCase();
    if (texto && ![g.descripcion, g.numero_factura, g.categoria].some((v) => v && v.toLowerCase().includes(texto))) return false;
    return true;
}

function celdaEstado(g) {
    const td = document.createElement("td");
    td.className = "nowrap";
    if (g.pagado) {
        td.append(crearCartel("Pagado", "cartel-verde"));
        const metodo = document.createElement("span");
        metodo.className = "metodo";
        metodo.textContent = g.metodo_pago;
        td.append(metodo);
        return td;
    }
    if (g.vencimiento === null) {
        td.append(crearCartel("Pendiente", "cartel-amarillo"));
        return td;
    }
    const dias = diasHasta(g.vencimiento);
    if (dias < 0) td.append(crearCartel(`Vencido hace ${cantidad(-dias, "día", "días")}`, "cartel-rojo"));
    else if (dias === 0) td.append(crearCartel("Vence hoy", "cartel-rojo"));
    else if (dias <= DIAS_AVISO) td.append(crearCartel(`Vence en ${cantidad(dias, "día", "días")}`, "cartel-amarillo"));
    else td.append(crearCartel("Pendiente", "cartel-neutro"));
    return td;
}

function filaGasto(g) {
    const tr = document.createElement("tr");
    const acciones = document.createElement("td");
    acciones.className = "nowrap";
    if (!g.pagado) acciones.append(crearBoton("Pagar", "boton-principal", () => abrirPago(g)));
    acciones.append(crearBoton("Editar", "boton-gris", () => abrirFormulario(g)),
                    crearBoton("Borrar", "boton-rojo-contorno", () => abrirBorrar(g)));
    tr.append(
        crearCelda(formatoFecha(g.fecha), "nowrap"),
        crearCelda(g.categoria),
        crearCelda(g.descripcion ?? "—"),
        crearCelda(formatoPeriodo(g.periodo), "nowrap"),
        crearCelda(g.numero_factura ?? "—", "nowrap"),
        crearCelda(formatoFecha(g.vencimiento), "nowrap"),
        crearCelda(formatoPesos(g.monto), "numero"),
        celdaEstado(g),
        acciones,
    );
    return tr;
}

function pintarTabla() {
    const visibles = gastos.filter(pasaFiltros);
    if (gastos.length === 0) filaUnica("Todavía no hay gastos cargados. Tocá + Nuevo gasto para agregar el primero.");
    else if (visibles.length === 0) filaUnica("Ningún gasto coincide con los filtros.");
    else tablaGastos.replaceChildren(...visibles.map(filaGasto));

    const pendiente = suma(visibles.filter((g) => !g.pagado));
    const tr = document.createElement("tr");
    const etiqueta = crearCelda(`TOTAL (${cantidad(visibles.length, "gasto", "gastos")})`);
    etiqueta.colSpan = 6;
    const detalle = crearCelda(pendiente ? `$ ${formatoPesos(pendiente)} sin pagar` : "");
    detalle.colSpan = 2;
    tr.append(etiqueta, crearCelda(formatoPesos(suma(visibles)), "numero"), detalle);
    $("tabla-totales").replaceChildren(...(visibles.length ? [tr] : []));
}

function pintarTodo() {
    llenarCategorias();
    pintarKpis();
    pintarTabla();
}

async function cargar() {
    try {
        const respuesta = await fetchConToken(API_GASTOS);
        if (!respuesta.ok) throw new Error(`Error ${respuesta.status}`);
        gastos = await respuesta.json();
        pintarTodo();
    } catch (error) {
        console.error("Error al cargar los gastos:", error);
        filaUnica("No se pudieron cargar los gastos");
    }
}

// Pedidos a la API con el error dentro del modal (404 / 422)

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

const abrirModal = (modal) => { modal.style.display = "block"; };
const cerrarModal = (modal) => { modal.style.display = "none"; };

// Nuevo / editar

function actualizarMetodo() {
    const pagado = gastoEstado.value === "pagado";
    gastoMetodo.disabled = !pagado;
    if (pagado && !gastoMetodo.value) gastoMetodo.value = METODOS_DE_PAGO[0];
}

function abrirFormulario(gasto = null) {
    gastoEnEdicion = gasto;
    $("gasto-titulo").textContent = gasto ? "Editar gasto" : "Nuevo gasto";
    $("gasto-error").style.display = "none";
    $("gasto-fecha").value = gasto?.fecha ?? fechaDeHoy();
    $("gasto-categoria").value = gasto?.categoria ?? "";
    $("gasto-monto").value = gasto?.monto ?? "";
    $("gasto-descripcion").value = gasto?.descripcion ?? "";
    $("gasto-periodo").value = gasto?.periodo ?? "";
    $("gasto-numero").value = gasto?.numero_factura ?? "";
    $("gasto-vencimiento").value = gasto?.vencimiento ?? "";
    gastoEstado.value = gasto?.pagado ? "pagado" : "pendiente";
    gastoMetodo.value = gasto?.metodo_pago ?? METODOS_DE_PAGO[0];
    actualizarMetodo();
    abrirModal(modalGasto);
    $(gasto ? "gasto-monto" : "gasto-categoria").focus();
}

function leerFormulario() {
    const fecha = $("gasto-fecha").value;
    const categoria = $("gasto-categoria").value.trim();
    const monto = Number($("gasto-monto").value);
    const periodo = $("gasto-periodo").value.trim();
    if (!fecha) return "La fecha es obligatoria.";
    if (!categoria) return "La categoría es obligatoria.";
    if ($("gasto-monto").value === "" || !(monto > 0)) return "El monto tiene que ser mayor a 0.";
    if (periodo && !/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)) return "El período tiene que ser un mes (ej. 2026-11).";
    const pagado = gastoEstado.value === "pagado";
    return {
        fecha,
        categoria,
        monto,
        descripcion: $("gasto-descripcion").value.trim() || null,
        periodo: periodo || null,
        numero_factura: $("gasto-numero").value.trim() || null,
        vencimiento: $("gasto-vencimiento").value || null,
        pagado,
        metodo_pago: pagado ? gastoMetodo.value : null,
    };
}

$("form-gasto").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorEl = $("gasto-error");
    errorEl.style.display = "none";
    const datos = leerFormulario();
    if (typeof datos === "string") {
        mostrarError(errorEl, datos);
        return;
    }
    const boton = $("gasto-guardar");
    boton.disabled = true;
    const guardado = gastoEnEdicion
        ? await enviar(`${API_GASTOS}${gastoEnEdicion.id}`, "PUT", datos, errorEl)
        : await enviar(API_GASTOS, "POST", datos, errorEl);
    boton.disabled = false;
    if (guardado === null) return;
    cerrarModal(modalGasto);
    mostrarMensaje(`${gastoEnEdicion ? "Gasto actualizado" : "Gasto agregado"}: ${guardado.categoria} $ ${formatoPesos(guardado.monto)}`, "ok");
    await cargar();
});

// Pagar

function abrirPago(gasto) {
    gastoEnAccion = gasto;
    $("pago-titulo").textContent = `Pagar ${gasto.categoria} ($ ${formatoPesos(gasto.monto)})`;
    $("pago-error").style.display = "none";
    $("pago-metodo").value = METODOS_DE_PAGO[0];
    abrirModal(modalPago);
}

$("pago-guardar").addEventListener("click", async () => {
    const boton = $("pago-guardar");
    boton.disabled = true;
    const pagado = await enviar(`${API_GASTOS}${gastoEnAccion.id}/pago`, "PATCH",
        { pagado: true, metodo_pago: $("pago-metodo").value }, $("pago-error"));
    boton.disabled = false;
    if (pagado === null) return;
    cerrarModal(modalPago);
    mostrarMensaje(`${pagado.categoria} pagado con ${pagado.metodo_pago}`, "ok");
    await cargar();
});

// Borrar

function abrirBorrar(gasto) {
    gastoEnAccion = gasto;
    $("borrar-texto").textContent = `¿Borrar el gasto de ${gasto.categoria} del ${formatoFecha(gasto.fecha)} por `
        + `$ ${formatoPesos(gasto.monto)}? No se puede deshacer.`;
    $("borrar-error").style.display = "none";
    abrirModal(modalBorrar);
}

$("borrar-aceptar").addEventListener("click", async () => {
    const boton = $("borrar-aceptar");
    boton.disabled = true;
    const borrado = await enviar(`${API_GASTOS}${gastoEnAccion.id}`, "DELETE", undefined, $("borrar-error"));
    boton.disabled = false;
    if (borrado === null) return;
    cerrarModal(modalBorrar);
    mostrarMensaje("Gasto borrado", "ok");
    await cargar();
});

// Eventos

opcionesDeMetodo(gastoMetodo);
opcionesDeMetodo($("pago-metodo"));
gastoEstado.addEventListener("change", actualizarMetodo);
$("btn-nuevo").addEventListener("click", () => abrirFormulario());
$("gasto-cancelar").addEventListener("click", () => cerrarModal(modalGasto));
$("pago-cancelar").addEventListener("click", () => cerrarModal(modalPago));
$("borrar-cancelar").addEventListener("click", () => cerrarModal(modalBorrar));
for (const modal of MODALES) {
    modal.addEventListener("click", (event) => { if (event.target === modal) cerrarModal(modal); }); // fondo oscuro
}
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") MODALES.forEach(cerrarModal);
});
for (const filtro of [filtroEstado, filtroCategoria, filtroDesde, filtroHasta]) filtro.addEventListener("change", pintarTabla);
filtroTexto.addEventListener("input", pintarTabla);
$("btn-limpiar").addEventListener("click", () => {
    for (const filtro of [filtroEstado, filtroCategoria, filtroDesde, filtroHasta, filtroTexto]) filtro.value = "";
    mostrarMensaje("", "ok");
    pintarTabla();
});
$("btn-logout").addEventListener("click", cerrarSesion);

if (accesoPermitido) {
    $("nombre-usuario").textContent = sesion.username;
    cargar();
}
