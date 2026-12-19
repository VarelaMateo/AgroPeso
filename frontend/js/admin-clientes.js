// Panel admin: clientes.

// Clientes (modal propio): la lista elige a quién modificar; el formulario sirve para el alta y la modificación

const modalCliente = document.getElementById("modal-cliente");
const formCliente = document.getElementById("form-cliente");
const clienteUsername = document.getElementById("cliente-username");
const clientePassword = document.getElementById("cliente-password");
const clientePassword2 = document.getElementById("cliente-password2");
const clienteBuscarEmpresa = document.getElementById("cliente-buscar-empresa");
const clienteEmpresas = document.getElementById("cliente-empresas");
const clienteError = document.getElementById("cliente-error");
const clienteGuardar = document.getElementById("cliente-guardar");
const clienteBaja = document.getElementById("cliente-baja");
const listaClientes = document.getElementById("lista-clientes");

let clienteElegido = null;         // null: alta de un cliente nuevo
let empresasElegidas = new Set();  // ids; se guardan aparte para no perder las que oculta el buscador

function mostrarErrorCliente(texto) {
    clienteError.textContent = texto;
    clienteError.style.display = "block";
}

function mostrarCantidadDeEmpresas() {
    const n = empresasElegidas.size;
    document.getElementById("cliente-cantidad-empresas").textContent = `(${n} ${n === 1 ? "elegida" : "elegidas"})`;
}

function dibujarEmpresas() {
    const buscado = clienteBuscarEmpresa.value.trim().toLowerCase();
    const empresas = Object.entries(proveedoresPorId)
        .filter(([, nombre]) => nombre.toLowerCase().includes(buscado))
        .sort((a, b) => a[1].localeCompare(b[1]));

    const filas = empresas.map(([clave, nombre]) => {
        const id = Number(clave);
        const etiqueta = document.createElement("label");
        etiqueta.style.display = "block";
        const casilla = document.createElement("input");
        casilla.type = "checkbox";
        casilla.checked = empresasElegidas.has(id);
        casilla.addEventListener("change", () => {
            if (casilla.checked) empresasElegidas.add(id);
            else empresasElegidas.delete(id);
            mostrarCantidadDeEmpresas();
        });
        etiqueta.append(casilla, ` ${nombre}`);
        return etiqueta;
    });
    if (filas.length === 0) {
        const vacio = document.createElement("span");
        vacio.className = "w3-text-grey w3-small";
        vacio.textContent = buscado === "" ? "No hay proveedores cargados" : "Ninguna empresa coincide";
        filas.push(vacio);
    }
    clienteEmpresas.replaceChildren(...filas);
    mostrarCantidadDeEmpresas();
}

// cliente = null prepara el alta
function elegirCliente(cliente) {
    formCliente.reset();
    clienteError.style.display = "none";
    clienteElegido = cliente;
    empresasElegidas = new Set(cliente?.supplier_ids ?? []);

    clienteUsername.value = cliente?.username ?? "";
    clienteUsername.readOnly = cliente !== null;
    document.getElementById("cliente-titulo").textContent = cliente ? `Modificar "${cliente.username}"` : "Nuevo cliente";
    document.getElementById("cliente-ayuda-clave").textContent =
        cliente ? "(vacía = no cambia)" : "(mínimo 8 caracteres)";
    clienteGuardar.textContent = !cliente ? "Crear cliente" : cliente.activo ? "Guardar" : "Guardar y reactivar";
    clienteBaja.style.display = cliente?.activo ? "" : "none";
    dibujarEmpresas();
    (cliente ? clienteBuscarEmpresa : clienteUsername).focus();
}

async function cargarClientes() {
    mostrarFilaUnica("Cargando...", listaClientes, 3);
    try {
        const respuesta = await fetchConToken(API_USUARIOS);
        if (!respuesta.ok) throw new Error(`Error ${respuesta.status}`);
        const clientes = await respuesta.json();
        if (clientes.length === 0) return mostrarFilaUnica("No hay clientes cargados", listaClientes, 3);

        listaClientes.replaceChildren(...clientes.map((c) => {
            const fila = document.createElement("tr");
            const usuario = document.createElement("td");
            usuario.appendChild(crearBotonAccion(c.username, "w3-light-grey", () => elegirCliente(c)));
            const nombres = c.supplier_ids.map((id) => proveedoresPorId[id] ?? `#${id}`);
            const empresas = crearCelda(nombres.length === 1 ? nombres[0] : `${nombres.length} empresas`);
            empresas.title = nombres.join(", ");
            fila.append(usuario, empresas, crearCelda(c.activo ? "Activo" : "Dado de baja"));
            return fila;
        }));
    } catch (error) {
        console.error("Error al cargar los clientes:", error);
        mostrarFilaUnica("No se pudo cargar la lista de clientes", listaClientes, 3);
    }
}

function abrirModalCliente() {
    modalCliente.style.display = "block";
    elegirCliente(null);
    cargarClientes();
}

function cerrarModalCliente() {
    modalCliente.style.display = "none";
    formCliente.reset(); // no dejar la contraseña escrita en el DOM
}

// Mismas reglas que EmpleadoCreate en el backend (el cliente suma sus empresas)
function validarUsuarioYClave(username, password, password2) {
    if (username.length < 3 || username.length > 50) return "El usuario debe tener entre 3 y 50 caracteres";
    if (password.length < 8) return "La contraseña debe tener al menos 8 caracteres";
    if (password.trim().toLowerCase() === username.toLowerCase()) return "La contraseña no puede ser igual al usuario";
    if (new TextEncoder().encode(password).length > 72) return "La contraseña puede tener hasta 72 bytes";
    if (password !== password2) return "Las contraseñas no coinciden";
    return null;
}

// Mismas reglas que ClienteCreate y ClienteUpdate: al modificar, la contraseña vacía deja la que tiene
function validarCliente(username, password, password2) {
    if (empresasElegidas.size === 0) return "Elegí al menos una empresa";
    if (clienteElegido && password === "" && password2 === "") return null;
    return validarUsuarioYClave(username, password, password2);
}

// Devuelve true si salió bien; si no, deja el error en el modal para no perder lo que se escribió
async function enviarCliente(url, opciones) {
    clienteGuardar.disabled = clienteBaja.disabled = true;
    try {
        const respuesta = await fetchConToken(url, opciones);
        if (respuesta.ok) return true;
        const cuerpo = await respuesta.json().catch(() => ({}));
        mostrarErrorCliente(cuerpo.detail ? textoDeError(cuerpo.detail) : `Error ${respuesta.status}`);
    } catch (error) {
        console.error("Error al guardar el cliente:", error);
        mostrarErrorCliente("No se pudo conectar con el servidor.");
    } finally {
        clienteGuardar.disabled = clienteBaja.disabled = false;
    }
    return false;
}

formCliente.addEventListener("submit", async (event) => {
    event.preventDefault();
    clienteError.style.display = "none";
    const username = clienteUsername.value.trim();
    const password = clientePassword.value; // la contraseña no se recorta
    const error = validarCliente(username, password, clientePassword2.value);
    if (error) return mostrarErrorCliente(error);

    const datos = { username, supplier_ids: [...empresasElegidas] };
    if (password !== "") datos.password = password;
    const modificando = clienteElegido !== null;
    const guardado = await enviarCliente(API_USUARIOS, {
        method: modificando ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(datos),
    });
    if (!guardado) return;
    cerrarModalCliente();
    mostrarMensaje(`Cliente "${username}" ${modificando ? "modificado" : "creado"}`, "ok");
});

clienteBaja.addEventListener("click", async () => {
    const { username } = clienteElegido;
    const confirmado = await abrirModal({
        titulo: "Dar de baja",
        texto: `¿Dar de baja a "${username}"? No va a poder entrar más. Se puede reactivar desde esta misma pantalla.`,
        textoAceptar: "Sí, dar de baja",
    });
    if (confirmado === null) return;
    if (!await enviarCliente(`${API_USUARIOS}${encodeURIComponent(username)}`, { method: "DELETE" })) return;
    cerrarModalCliente();
    mostrarMensaje(`Cliente "${username}" dado de baja`, "ok");
});

clienteBuscarEmpresa.addEventListener("input", dibujarEmpresas);
clienteBuscarEmpresa.addEventListener("keydown", (event) => {
    if (event.key === "Enter") event.preventDefault(); // Enter en el buscador no guarda el formulario
});
document.getElementById("cliente-nuevo").addEventListener("click", () => elegirCliente(null));
document.getElementById("cliente-cancelar").addEventListener("click", cerrarModalCliente);
modalCliente.addEventListener("click", (event) => {
    if (event.target === modalCliente) cerrarModalCliente(); // clic en el fondo oscuro
});
