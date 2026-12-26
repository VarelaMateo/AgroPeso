// exportar.js: filtros, paginación y exportación a CSV (Excel), compartido por admin y las páginas del cliente.

const COLUMNAS_CSV = [
    "N° Ticket", "Fecha y Hora", "Estado", "Proveedor", "Producto",
    "Patente", "Chofer", "Peso Tara (kg)", "Peso Bruto (kg)", "Peso Neto (kg)",
];

// ---------- Filtros ----------

// true si "desde" es posterior a "hasta" (las fechas vienen como "YYYY-MM-DD", se comparan como texto)
function rangoInvalido(desde, hasta) {
    return desde !== "" && hasta !== "" && desde > hasta;
}

// ---------- Pedidos a la API (el filtrado y la paginación los hace el backend) ----------

const POR_PAGINA = 50;

async function pedirJSON(url) {
    const respuesta = await fetchConToken(url);
    if (!respuesta.ok) throw new Error(`Error ${respuesta.status} en ${url}`);
    return respuesta.json();
}

// "?supplier_id=3&desde=2026-11-01" con los filtros que tienen valor ("" o null no filtran).
// Una lista repite el parámetro: { supplier_id: [3, 5] } -> "?supplier_id=3&supplier_id=5" (vacía no filtra)
function consultaDeFiltros(filtros) {
    const pares = Object.entries(filtros).flatMap(([clave, valor]) => [valor].flat().map((v) => [clave, v]));
    return "?" + new URLSearchParams(pares.filter(([, v]) => v !== "" && v != null));
}

// Paginador Anterior / Siguiente del HTML (ids "paginador-..."); se oculta si todo entra en una página
function mostrarPaginador(pagina, total) {
    const hasta = Math.min((pagina + 1) * POR_PAGINA, total);
    document.getElementById("paginador").style.display = total > POR_PAGINA ? "" : "none";
    document.getElementById("paginador-texto").textContent = `${pagina * POR_PAGINA + 1}–${hasta} de ${total}`;
    document.getElementById("paginador-anterior").disabled = pagina === 0;
    document.getElementById("paginador-siguiente").disabled = hasta >= total;
}

// ---------- CSV ----------

// Una celda de texto: siempre entre comillas, con las comillas internas duplicadas.
// Si empieza con = + @ (o tab/retorno) o con "-" seguido de algo, Excel la interpretaría como
// fórmula: se antepone un apóstrofo. Un "-" solo (campo vacío) se deja como está.
function celdaTexto(valor) {
    let texto = String(valor ?? "");
    if (/^(?:[=+@\t\r]|-.)/s.test(texto)) texto = "'" + texto;
    return `"${texto.replace(/"/g, '""')}"`;
}

// Números sin separador de miles para que Excel los tome como números; "-" si no hay valor
function celdaNumero(valor) {
    return valor === null || valor === undefined ? "-" : String(valor);
}

// nombreProveedor(t) y nombreProducto(t) devuelven el texto a mostrar para cada ticket
// (los tickets sin producto salen como "-", igual que los pesos vacíos)
function generarCSV(tickets, nombreProveedor, nombreProducto) {
    const filas = [COLUMNAS_CSV.map(celdaTexto).join(";")];

    for (const t of tickets) {
        filas.push([
            celdaNumero(numeroDeTicket(t)),
            celdaTexto(t.fecha.split("-").reverse().join("/") + (t.hora ? ` ${t.hora.slice(0, 5)}` : "")),
            celdaTexto({ cerrado: "Cerrado", abierto: "Abierto", anulado: "Anulado" }[t.estado]),
            celdaTexto(nombreProveedor(t)),
            celdaTexto(t.product_id === null ? "-" : nombreProducto(t)),
            celdaTexto(t.patente ?? "-"),
            celdaTexto(t.chofer),
            celdaNumero(t.peso_tara),
            celdaNumero(t.peso_bruto),
            celdaNumero(t.peso_neto),
        ].join(";"));
    }

    // Fila vacía de separación y fila de totales
    const validos = tickets.filter((t) => t.estado !== "anulado");  // los anulados se listan pero no suman
    const cerrados = tickets.filter((t) => t.estado === "cerrado");
    const suma = (lista, campo) => lista.reduce((total, t) => total + (t[campo] ?? 0), 0);
    filas.push("");
    filas.push([
        celdaTexto("TOTALES"),
        celdaTexto(""),
        celdaTexto(`${cerrados.length} cerradas de ${validos.length}`),
        celdaTexto(""), celdaTexto(""), celdaTexto(""), celdaTexto(""),
        celdaNumero(suma(validos, "peso_tara")),
        celdaNumero(suma(cerrados, "peso_bruto")),
        celdaNumero(suma(cerrados, "peso_neto")),
    ].join(";"));

    // BOM para que Excel lea el archivo como UTF-8 (tildes y ñ) y CRLF como fin de línea
    return "﻿" + filas.join("\r\n") + "\r\n";
}

// ---------- Archivo ----------

// Quita caracteres que Windows no acepta en nombres de archivo y cambia espacios por "_"
function textoParaArchivo(texto) {
    return String(texto).trim().replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, "_");
}

// Ej: [NOMBRE_EMPRESA, "Berg"] + 2026-11-01 / 2026-11-20 -> AgroPeso_Berg_2026-11-01_a_2026-11-20.csv
function nombreDeArchivo(partes, desde, hasta, hoy) {
    let fechas;
    if (desde && hasta) fechas = `${desde}_a_${hasta}`;
    else if (desde) fechas = `desde_${desde}`;
    else if (hasta) fechas = `hasta_${hasta}`;
    else fechas = hoy;
    return [...partes.map(textoParaArchivo), fechas].join("_") + ".csv";
}

function descargarCSV(nombreArchivo, contenido) {
    const blob = new Blob([contenido], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = nombreArchivo;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    URL.revokeObjectURL(url);
}

// Muestra un aviso breve al lado de los filtros (sin alert ni innerHTML)
function mostrarAvisoInline(elemento, texto) {
    elemento.textContent = texto;
    elemento.style.display = "inline";
    clearTimeout(elemento._temporizador);
    elemento._temporizador = setTimeout(() => { elemento.style.display = "none"; }, 4000);
}

// Opciones de un <select> de filtro: "Todos los ..." + una por elemento
function opcionesDeFiltro(textoTodos, pares) {
    const todos = document.createElement("option");
    todos.value = "";
    todos.textContent = textoTodos;
    const opciones = [todos];
    for (const [id, nombre] of pares) {
        const opcion = document.createElement("option");
        opcion.value = String(id);
        opcion.textContent = nombre;
        opciones.push(opcion);
    }
    return opciones;
}

// Reemplaza las opciones de un select conservando lo que estaba elegido (si sigue existiendo)
function actualizarSelectFiltro(select, textoTodos, porId) {
    const elegido = select.value;
    const pares = Object.entries(porId).sort((a, b) => a[1].localeCompare(b[1]));
    select.replaceChildren(...opcionesDeFiltro(textoTodos, pares));
    if (elegido in porId) select.value = elegido;
}
