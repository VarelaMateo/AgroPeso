// Panel admin: proveedores y productos.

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
