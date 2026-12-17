// Panel admin: clientes.

// Clientes (modal propio: tiene varios campos)

const modalCliente = document.getElementById("modal-cliente");
const formCliente = document.getElementById("form-cliente");
const clienteUsername = document.getElementById("cliente-username");
const clientePassword = document.getElementById("cliente-password");
const clientePassword2 = document.getElementById("cliente-password2");
const clienteProveedor = document.getElementById("cliente-proveedor");
const clienteError = document.getElementById("cliente-error");
const clienteGuardar = document.getElementById("cliente-guardar");

function mostrarErrorCliente(texto) {
    clienteError.textContent = texto;
    clienteError.style.display = "block";
}

// El mismo formulario sirve para Modificar/Agregar o para Eliminar (este no pide contraseña)
const clienteModoGuardar = document.getElementById("cliente-modo-guardar");
const clienteModoEliminar = document.getElementById("cliente-modo-eliminar");
let modoEliminarCliente = false;

function ponerModoCliente(eliminar) {
    modoEliminarCliente = eliminar;
    clienteModoGuardar.classList.toggle("w3-green", !eliminar);
    clienteModoEliminar.classList.toggle("w3-red", eliminar);
    clienteModoGuardar.setAttribute("aria-pressed", String(!eliminar));
    clienteModoEliminar.setAttribute("aria-pressed", String(eliminar));
    document.getElementById("cliente-claves").style.display = eliminar ? "none" : "block";
    clienteGuardar.textContent = eliminar ? "Eliminar cliente" : "Crear cliente";
    clienteGuardar.classList.toggle("w3-green", !eliminar);
    clienteGuardar.classList.toggle("w3-red", eliminar);
    clientePassword.value = clientePassword2.value = "";
    clienteError.style.display = "none";
}

clienteModoGuardar.addEventListener("click", () => ponerModoCliente(false));
clienteModoEliminar.addEventListener("click", () => ponerModoCliente(true));

async function eliminarCliente(username, supplierId) {
    if (supplierId === "") return mostrarErrorCliente("Elegí un proveedor");
    if (username.length < 3) return mostrarErrorCliente("Escribí el usuario a eliminar");

    const nombreProveedor = proveedoresPorId[supplierId] ?? "";
    const confirmado = await abrirModal({
        titulo: "Eliminar cliente",
        texto: `¿Desactivar al usuario "${username}" del proveedor ${nombreProveedor}? No va a poder entrar más. Se puede reactivar cargándolo de nuevo.`,
        textoAceptar: "Sí, eliminar",
    });
    if (confirmado === null) return;

    clienteGuardar.disabled = true;
    try {
        const respuesta = await fetchConToken(
            `${API_USUARIOS}${encodeURIComponent(username)}?supplier_id=${Number(supplierId)}`, { method: "DELETE" });
        if (!respuesta.ok) {
            const cuerpo = await respuesta.json().catch(() => ({}));
            mostrarErrorCliente(cuerpo.detail ? textoDeError(cuerpo.detail) : `Error ${respuesta.status}`);
            return;
        }
        cerrarModalCliente();
        mostrarMensaje(`Cliente "${username}" eliminado`, "ok");
    } catch (error) {
        console.error("Error al eliminar el cliente:", error);
        mostrarErrorCliente("No se pudo conectar con el servidor.");
    } finally {
        clienteGuardar.disabled = false;
    }
}

// Lista de clientes cargados: elegir uno completa usuario y proveedor para modificarlo o darlo de baja
const listaClientes = document.getElementById("lista-clientes");

async function cargarClientes() {
    mostrarFilaUnica("Cargando...", listaClientes, 3);
    try {
        const respuesta = await fetchConToken(API_USUARIOS);
        if (!respuesta.ok) throw new Error(`Error ${respuesta.status}`);
        const clientes = await respuesta.json();
        if (clientes.length === 0) return mostrarFilaUnica("No hay clientes cargados", listaClientes, 3);

        const filas = clientes.map((c) => {
            const fila = document.createElement("tr");
            const usuario = document.createElement("td");
            usuario.appendChild(crearBotonAccion(c.username, "w3-light-grey", () => {
                clienteUsername.value = c.username;
                clienteProveedor.value = String(c.supplier_id);
                usuarioSugerido = "";
                (modoEliminarCliente ? clienteGuardar : clientePassword).focus();
            }));
            fila.append(
                usuario,
                crearCelda(proveedoresPorId[c.supplier_id] ?? c.supplier_id),
                crearCelda(c.activo ? "Activo" : "Dado de baja"),
            );
            return fila;
        });
        listaClientes.replaceChildren(...filas);
    } catch (error) {
        console.error("Error al cargar los clientes:", error);
        mostrarFilaUnica("No se pudo cargar la lista de clientes", listaClientes, 3);
    }
}

function abrirModalCliente() {
    formCliente.reset();
    ponerModoCliente(false);
    cargarClientes();

    // Mismos proveedores que el formulario de tickets, ya cargados en proveedoresPorId
    const proveedores = Object.entries(proveedoresPorId).sort((a, b) => a[1].localeCompare(b[1]));
    const textoInicial = proveedores.length === 0 ? "No hay proveedores cargados" : "Elegí un proveedor";
    const opciones = [crearOpcion("", textoInicial, true)];
    for (const [id, nombre] of proveedores) opciones.push(crearOpcion(id, nombre));
    clienteProveedor.replaceChildren(...opciones);

    modalCliente.style.display = "block";
    setTimeout(() => clienteProveedor.focus(), 50);
}

function cerrarModalCliente() {
    modalCliente.style.display = "none";
    formCliente.reset(); // no dejar la contraseña escrita en el DOM
    usuarioSugerido = "";
}

// Mismas reglas que ClienteCreate en el backend
function validarCliente(username, password, password2, supplierId) {
    if (supplierId === "") return "Elegí un proveedor";
    return validarUsuarioYClave(username, password, password2);
}

// Mismas reglas que EmpleadoCreate en el backend (el cliente suma el proveedor)
function validarUsuarioYClave(username, password, password2) {
    if (username.length < 3 || username.length > 50) return "El usuario debe tener entre 3 y 50 caracteres";
    if (password.length < 8) return "La contraseña debe tener al menos 8 caracteres";
    if (password.trim().toLowerCase() === username.toLowerCase()) return "La contraseña no puede ser igual al usuario";
    if (new TextEncoder().encode(password).length > 72) return "La contraseña puede tener hasta 72 bytes";
    if (password !== password2) return "Las contraseñas no coinciden";
    return null;
}

// "Juan Varela S.A." -> "juan_varela_s_a": minúsculas, sin acentos ni símbolos
function sugerirUsuario(nombre) {
    return nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 50);
}

// Al elegir proveedor se sugiere el usuario, sin pisar lo que el admin haya escrito a mano
let usuarioSugerido = "";
clienteProveedor.addEventListener("change", () => {
    const actual = clienteUsername.value.trim();
    if (actual !== "" && actual !== usuarioSugerido) return;
    usuarioSugerido = sugerirUsuario(proveedoresPorId[clienteProveedor.value] ?? "");
    clienteUsername.value = usuarioSugerido;
});

// Se parecen si, comparando solo letras y números, uno contiene al otro
function usuarioCoincideConProveedor(username, nombreProveedor) {
    const u = sugerirUsuario(username).replace(/_/g, "");
    const p = sugerirUsuario(nombreProveedor).replace(/_/g, "");
    return u.includes(p) || p.includes(u);
}

formCliente.addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = clienteUsername.value.trim();
    const password = clientePassword.value; // la contraseña no se recorta
    const supplierId = clienteProveedor.value;
    if (modoEliminarCliente) return eliminarCliente(username, supplierId);

    const error = validarCliente(username, password, clientePassword2.value, supplierId);
    if (error) {
        mostrarErrorCliente(error);
        return;
    }

    // Aviso (no bloqueo) para no asignar el usuario de un proveedor a otro por error
    const nombreProveedor = proveedoresPorId[supplierId] ?? "";
    if (!usuarioCoincideConProveedor(username, nombreProveedor)) {
        const seguir = await abrirModal({
            titulo: "¿Usuario y proveedor correctos?",
            texto: `El usuario "${username}" no se parece al proveedor "${nombreProveedor}". ¿Querés asignarlo igual a ese proveedor?`,
            textoAceptar: "Sí, es correcto",
        });
        if (seguir === null) return;
    }

    clienteGuardar.disabled = true;
    try {
        const pedido = (method) => fetchConToken(API_USUARIOS, {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password, supplier_id: Number(supplierId) }),
        });
        let respuesta = await pedido("POST");
        let modificado = false;
        if (respuesta.status === 409) {
            // El usuario ya existe: ofrecer cambiarle contraseña y proveedor
            const confirmado = await abrirModal({
                titulo: "El usuario ya existe",
                texto: `"${username}" ya está creado. ¿Querés modificarlo con la nueva contraseña y el proveedor ${nombreProveedor}?`,
                textoAceptar: "Sí, modificar",
            });
            if (confirmado === null) return; // eligió que no: el formulario queda como estaba
            respuesta = await pedido("PUT");
            modificado = true;
        }
        if (!respuesta.ok) {
            // El error se muestra dentro del modal para no perder lo que se escribió
            const cuerpo = await respuesta.json().catch(() => ({}));
            mostrarErrorCliente(cuerpo.detail ? textoDeError(cuerpo.detail) : `Error ${respuesta.status}`);
            return;
        }
        const creado = await respuesta.json();
        cerrarModalCliente();
        mostrarMensaje(`Cliente "${creado.username}" ${modificado ? "modificado" : "creado"} para ${proveedoresPorId[creado.supplier_id] ?? "el proveedor " + creado.supplier_id}`, "ok");
    } catch (error) {
        console.error("Error al crear el cliente:", error);
        mostrarErrorCliente("No se pudo conectar con el servidor.");
    } finally {
        clienteGuardar.disabled = false;
    }
});

document.getElementById("cliente-cancelar").addEventListener("click", cerrarModalCliente);
modalCliente.addEventListener("click", (event) => {
    if (event.target === modalCliente) cerrarModalCliente(); // clic en el fondo oscuro
});

