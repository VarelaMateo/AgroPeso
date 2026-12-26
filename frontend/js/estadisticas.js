// estadisticas.js: volumen, rankings, facturación y gastos del año (solo admin)

const API_ESTADISTICAS = `${API_BASE}/estadisticas/`;
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto",
               "Septiembre", "Octubre", "Noviembre", "Diciembre"];
// Los gráficos se dibujan en un canvas: el CSS no les llega y cada estilo trae acá sus colores (esEmpresarial: estilo.js)
const EMPRESARIAL = esEmpresarial();
const COLORES = EMPRESARIAL
    ? { verde: "#4f9474", azul: "#86b3e3", ambar: "#d9ac4e", rojo: "#bf5f5c", texto: "#e7ebe9",
        suave: "#a3aeaa", grilla: "#343d3d", tarjeta: "#1c2223" }
    : { verde: "#8bc34a", azul: "#2196f3", ambar: "#ffb300", rojo: "#ef5350", texto: "#e8ebe9",
        suave: "#9aa39e", grilla: "#2d3230", tarjeta: "#1d201f" };
const PALETA = EMPRESARIAL
    ? ["#4f9474", "#86b3e3", "#d9ac4e", "#9a7fbd", "#bf5f5c", "#57a9ad", "#b58a6a", "#8794a0"]
    : ["#8bc34a", "#2196f3", "#ffb300", "#ab47bc", "#26a69a", "#ef5350", "#8d6e63", "#78909c"];
const RADIO_BARRAS = EMPRESARIAL ? 0 : 4;

// Guardia de rol (obtenerSesion, borrarToken, fetchConToken y cerrarSesion vienen de auth.js)
const sesion = obtenerSesion();
if (sesion === null || sesion.rol !== "admin") {
    borrarToken();
    location.replace("login.html");
}

const $ = (id) => document.getElementById(id);
const selectorAnio = $("anio");
const mensaje = $("mensaje");
const graficos = {};   // id del canvas -> instancia de Chart, para destruirla al cambiar de año
let ultimoPedido = 0;  // si se cambia de año rápido, se descartan las respuestas viejas

const kilos = (v) => `${Math.round(v).toLocaleString("es-AR")} kg`;
const toneladas = (kg) => (kg / 1000).toLocaleString("es-AR", { maximumFractionDigits: 1 });
const pesos = (v) => `$ ${v.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const numero = (v) => v.toLocaleString("es-AR", { maximumFractionDigits: 1 });

Chart.defaults.color = COLORES.suave;
Chart.defaults.borderColor = COLORES.grilla;
Chart.defaults.font.family = EMPRESARIAL ? "'Archivo Narrow', sans-serif" : "Poppins, sans-serif";
Chart.defaults.maintainAspectRatio = false;

function mostrarMensaje(texto, tipo) {
    mensaje.textContent = texto;
    mensaje.className = `aviso ${tipo === "ok" ? "aviso-ok" : "aviso-error"}`;
    mensaje.style.display = texto ? "block" : "none";
}

function celda(texto, clase) {
    const td = document.createElement("td");
    td.textContent = texto;
    if (clase) td.className = clase;
    return td;
}

// Selector de año: los años con datos más el actual y el elegido

function llenarAnios(anios, elegido) {
    const lista = [...new Set([new Date().getFullYear(), elegido, ...anios])].sort((a, b) => b - a);
    selectorAnio.replaceChildren(...lista.map((anio) => {
        const opcion = document.createElement("option");
        opcion.value = anio;
        opcion.textContent = anio;
        opcion.selected = anio === elegido;
        return opcion;
    }));
}

// Tarjetas de indicadores

function tarjetaKpi(titulo, valor, detalle, claseValor = "") {
    const tarjeta = document.createElement("div");
    tarjeta.className = "tarjeta";
    const partes = [["kpi-titulo", titulo], [`kpi-valor ${claseValor}`, valor], ["kpi-detalle", detalle]];
    tarjeta.append(...partes.map(([clase, texto]) => {
        const div = document.createElement("div");
        div.className = clase;
        div.textContent = texto;
        return div;
    }));
    return tarjeta;
}

function pintarKpis(k) {
    // Volumen operado no se muestra: va a ir en la pantalla del cliente (otro ticket)
    $("kpis").replaceChildren(
        tarjetaKpi("Flujo de camiones", numero(k.camiones), `Media: ${numero(k.promedio_camiones_mes)} camiones por mes`),
        tarjetaKpi("Facturación actual", pesos(k.total_cobrado), "Lo que ya se cobró en el año"),
        // La anual se muestra neta: cobrado + pendiente menos todos los gastos del año
        tarjetaKpi("Facturación anual esperada", pesos(k.neto_esperado),
                   `Cobrado + pendiente ${pesos(k.total_esperado)} − gastos ${pesos(k.total_gastos)}`),
        tarjetaKpi("Pendiente de liquidar", pesos(k.pendiente_cobro),
                   `Incluye ${numero(k.tickets_sin_facturar)} pesadas sin facturar a su precio`),
        tarjetaKpi("Gastos anuales", pesos(k.total_gastos),
                   k.gastos_pendientes ? `${pesos(k.gastos_pendientes)} todavía sin pagar` : "Todos pagados", "kpi-rojo"),
    );
}

// Gráficos

function dibujar(id, config) {
    graficos[id]?.destroy();
    graficos[id] = new Chart($(id), config);
}

function destruirGraficos() {
    for (const id of Object.keys(graficos)) {
        graficos[id].destroy();
        delete graficos[id];
    }
}

const ejeSinGrilla = { grid: { display: false } };

function barrasHorizontales(id, etiquetas, valores, color, formato) {
    dibujar(id, {
        type: "bar",
        data: { labels: etiquetas, datasets: [{ data: valores, backgroundColor: color, borderRadius: RADIO_BARRAS }] },
        options: {
            indexAxis: "y",
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => formato(c.raw, c.dataIndex) } } },
            scales: { y: ejeSinGrilla },
        },
    });
}

function pintarGraficos(datos) {
    const meses = datos.meses;
    const cortos = MESES.map((m) => m.slice(0, 3));

    dibujar("g-carga", {
        data: {
            labels: cortos,
            datasets: [
                { type: "bar", label: "Toneladas netas", data: meses.map((m) => m.kg_netos / 1000),
                  backgroundColor: COLORES.verde, borderRadius: RADIO_BARRAS, yAxisID: "y", order: 2 },
                { type: "line", label: "Camiones", data: meses.map((m) => m.camiones),
                  borderColor: COLORES.azul, backgroundColor: COLORES.azul, cubicInterpolationMode: "monotone", yAxisID: "y1", order: 1 },
            ],
        },
        options: {
            interaction: { mode: "index", intersect: false },
            scales: {
                x: ejeSinGrilla,
                y: { beginAtZero: true, title: { display: true, text: "tn" } },
                y1: { beginAtZero: true, position: "right", grid: { display: false },
                      ticks: { precision: 0 }, title: { display: true, text: "camiones" } },
            },
        },
    });

    dibujar("g-facturacion", {
        type: "bar",
        data: {
            labels: cortos,
            datasets: [
                { label: "Cobrado", data: meses.map((m) => m.cobrado), backgroundColor: COLORES.verde },
                { label: "Pendiente", data: meses.map((m) => m.pendiente), backgroundColor: COLORES.ambar },
            ],
        },
        options: {
            interaction: { mode: "index", intersect: false },
            plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${pesos(c.raw)}` } } },
            scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true } },
        },
    });

    dibujar("g-gastos", {
        type: "bar",
        data: {
            labels: cortos,
            datasets: [
                { label: "Pagado", data: meses.map((m) => m.gastos_pagados), backgroundColor: COLORES.rojo },
                { label: "Sin pagar", data: meses.map((m) => m.gastos_pendientes), backgroundColor: COLORES.ambar },
            ],
        },
        options: {
            interaction: { mode: "index", intersect: false },
            plugins: { tooltip: { callbacks: {
                label: (c) => `${c.dataset.label}: ${pesos(c.raw)}`,
                footer: (items) => `Total: ${pesos(meses[items[0].dataIndex].gastos)}`,
            } } },
            scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true } },
        },
    });

    // De mayor a menor (así lo manda la API): la primera barra es la categoría que más se gastó
    const categorias = datos.gastos_por_categoria;
    barrasHorizontales("g-gastos-categoria", categorias.map((c) => c.categoria), categorias.map((c) => c.monto),
        COLORES.rojo, (monto, i) => `${pesos(monto)} (${numero(categorias[i].porcentaje)} %) · ${numero(categorias[i].cantidad)} gastos`);
    $("ayuda-gastos").textContent = categorias.length
        ? `La que más pesó en ${datos.anio}: ${categorias[0].categoria}, ${pesos(categorias[0].monto)} (${numero(categorias[0].porcentaje)} % de los gastos).`
        : `No hay gastos cargados en ${datos.anio}.`;

    barrasHorizontales("g-top-volumen", datos.top_volumen.map((p) => p.proveedor),
        datos.top_volumen.map((p) => p.kg_netos / 1000), COLORES.verde, (tn, i) => `${numero(tn)} tn (${numero(datos.top_volumen[i].porcentaje)} %)`);
    barrasHorizontales("g-top-viajes", datos.top_viajes.map((p) => p.proveedor),
        datos.top_viajes.map((p) => p.camiones), COLORES.azul, (c) => `${numero(c)} camiones`);

    dibujar("g-productos", {
        type: "doughnut",
        data: {
            labels: datos.productos.map((p) => p.producto),
            datasets: [{ data: datos.productos.map((p) => p.kg_netos / 1000),
                         backgroundColor: datos.productos.map((_, i) => PALETA[i % PALETA.length]),
                         borderColor: COLORES.tarjeta }],
        },
        options: {
            plugins: {
                legend: { position: "bottom", labels: { color: COLORES.texto } },
                tooltip: { callbacks: { label: (c) => {
                    const p = datos.productos[c.dataIndex];
                    return `${numero(c.raw)} tn (${numero(p.porcentaje)} %) · ${numero(p.camiones)} camiones`;
                } } },
            },
        },
    });

    dibujar("g-horas", {
        type: "bar",
        data: {
            labels: datos.franja_horaria.map((_, h) => `${String(h).padStart(2, "0")}h`),
            datasets: [{ label: "Camiones", data: datos.franja_horaria, backgroundColor: COLORES.verde, borderRadius: RADIO_BARRAS }],
        },
        options: { plugins: { legend: { display: false } }, scales: { x: ejeSinGrilla, y: { ticks: { precision: 0 } } } },
    });
    $("ayuda-horas").textContent = datos.tickets_sin_hora
        ? `${numero(datos.tickets_sin_hora)} pesadas viejas no tienen hora guardada y no aparecen acá.`
        : "";
}

// Tabla resumen

function filaMes(nombre, camiones, kg, promedio, facturado, cobrado, gastos) {
    const tr = document.createElement("tr");
    const neto = facturado - gastos;
    tr.append(celda(nombre), celda(numero(camiones), "numero"), celda(toneladas(kg), "numero"),
              celda(kilos(promedio), "numero"), celda(pesos(facturado), "numero"), celda(pesos(cobrado), "numero"),
              celda(pesos(gastos), "numero"), celda(pesos(neto), neto < 0 ? "numero negativo" : "numero"));
    return tr;
}

function pintarTabla(datos) {
    $("tabla-meses").replaceChildren(...datos.meses.map((m) =>
        filaMes(MESES[m.mes - 1], m.camiones, m.kg_netos, m.promedio_kg_camion, m.facturado, m.cobrado, m.gastos)));
    const k = datos.kpis;
    const cobrado = datos.meses.reduce((suma, m) => suma + m.cobrado, 0);
    $("tabla-totales").replaceChildren(
        filaMes("TOTALES Y PROMEDIOS ANUALES", k.camiones, k.kg_netos, k.promedio_kg_camion, k.total_facturado, cobrado,
                k.total_gastos));
}

// Carga

async function cargar(anio) {
    const pedido = ++ultimoPedido;
    mostrarMensaje("", "ok");
    try {
        const respuesta = await fetchConToken(`${API_ESTADISTICAS}?anio=${encodeURIComponent(anio)}`);
        if (pedido !== ultimoPedido) return;
        if (!respuesta.ok) {
            const error = await respuesta.json().catch(() => ({}));
            throw new Error(typeof error.detail === "string" ? error.detail : `Error ${respuesta.status}`);
        }
        const datos = await respuesta.json();
        if (pedido !== ultimoPedido) return;

        llenarAnios(datos.anios, datos.anio);
        pintarKpis(datos.kpis);
        pintarTabla(datos);
        const vacio = datos.kpis.camiones === 0 && datos.kpis.total_facturado === 0 && datos.kpis.total_gastos === 0;
        $("panel-graficos").style.display = vacio ? "none" : "";
        if (vacio) {
            destruirGraficos();
            mostrarMensaje(`No hay pesadas cerradas, facturas ni gastos en ${datos.anio}.`, "ok");
        } else {
            pintarGraficos(datos);
        }
    } catch (error) {
        if (pedido !== ultimoPedido) return;
        mostrarMensaje(`No se pudieron cargar las estadísticas: ${error.message}`, "error");
    }
}

selectorAnio.addEventListener("change", () => cargar(Number(selectorAnio.value)));
$("btn-logout").addEventListener("click", cerrarSesion);

if (sesion !== null && sesion.rol === "admin") {
    $("nombre-usuario").textContent = sesion.username;
    cargar(new Date().getFullYear());
}
