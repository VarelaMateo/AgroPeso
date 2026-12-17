// Panel admin: empleados.

// Empleados (solo admin): como los clientes, sin proveedor. El empleado no cambia su clave: se la cambia el admin acá

const API_EMPLEADOS = `${API_USUARIOS}empleados`;
const modalEmpleado = document.getElementById("modal-empleado");
const formEmpleado = document.getElementById("form-empleado");
const empleadoUsername = document.getElementById("empleado-username");
const empleadoPassword = document.getElementById("empleado-password");
const empleadoPassword2 = document.getElementById("empleado-password2");
const empleadoError = document.getElementById("empleado-error");
const empleadoGuardar = document.getElementById("empleado-guardar");
const empleadoModoGuardar = document.getElementById("empleado-modo-guardar");
const empleadoModoEliminar = document.getElementById("empleado-modo-eliminar");
const listaEmpleados = document.getElementById("lista-empleados");
let modoEliminarEmpleado = false;

function mostrarErrorEmpleado(texto) {
    empleadoError.textContent = texto;
    empleadoError.style.display = "block";
}

async function errorDeRespuesta(respuesta) {
    const cuerpo = await respuesta.json().catch(() => ({}));
    return cuerpo.detail ? textoDeError(cuerpo.detail) : `Error ${respuesta.status}`;
}

function ponerModoEmpleado(eliminar) {
    modoEliminarEmpleado = eliminar;
    empleadoModoGuardar.classList.toggle("w3-green", !eliminar);
    empleadoModoEliminar.classList.toggle("w3-red", eliminar);
    empleadoModoGuardar.setAttribute("aria-pressed", String(!eliminar));
    empleadoModoEliminar.setAttribute("aria-pressed", String(eliminar));
    document.getElementById("empleado-claves").style.display = eliminar ? "none" : "block";
    empleadoGuardar.textContent = eliminar ? "Eliminar empleado" : "Crear empleado";
    empleadoGuardar.classList.toggle("w3-green", !eliminar);
    empleadoGuardar.classList.toggle("w3-red", eliminar);
    empleadoPassword.value = empleadoPassword2.value = "";
    empleadoError.style.display = "none";
}

empleadoModoGuardar.addEventListener("click", () => ponerModoEmpleado(false));
empleadoModoEliminar.addEventListener("click", () => ponerModoEmpleado(true));

async function cargarEmpleados() {
    mostrarFilaUnica("Cargando...", listaEmpleados, 2);
    try {
        const respuesta = await fetchConToken(API_EMPLEADOS);
        if (!respuesta.ok) throw new Error(`Error ${respuesta.status}`);
        const empleados = await respuesta.json();
        if (empleados.length === 0) return mostrarFilaUnica("No hay empleados cargados", listaEmpleados, 2);

        listaEmpleados.replaceChildren(...empleados.map((e) => {
            const fila = document.createElement("tr");
            const usuario = document.createElement("td");
            usuario.appendChild(crearBotonAccion(e.username, "w3-light-grey", () => {
                empleadoUsername.value = e.username;
                (modoEliminarEmpleado ? empleadoGuardar : empleadoPassword).focus();
            }));
            fila.append(usuario, crearCelda(e.activo ? "Activo" : "Dado de baja"));
            return fila;
        }));
    } catch (error) {
        console.error("Error al cargar los empleados:", error);
        mostrarFilaUnica("No se pudo cargar la lista de empleados", listaEmpleados, 2);
    }
}

function abrirModalEmpleado() {
    formEmpleado.reset();
    ponerModoEmpleado(false);
    cargarEmpleados();
    modalEmpleado.style.display = "block";
    setTimeout(() => empleadoUsername.focus(), 50);
}

function cerrarModalEmpleado() {
    modalEmpleado.style.display = "none";
    formEmpleado.reset(); // no dejar la contraseña escrita en el DOM
}

async function eliminarEmpleado(username) {
    if (username.length < 3) return mostrarErrorEmpleado("Escribí el usuario a eliminar");
    const confirmado = await abrirModal({
        titulo: "Eliminar empleado",
        texto: `¿Desactivar al empleado "${username}"? No va a poder entrar más. Se puede reactivar cargándolo de nuevo.`,
        textoAceptar: "Sí, eliminar",
    });
    if (confirmado === null) return;

    empleadoGuardar.disabled = true;
    try {
        const respuesta = await fetchConToken(`${API_EMPLEADOS}/${encodeURIComponent(username)}`, { method: "DELETE" });
        if (!respuesta.ok) return mostrarErrorEmpleado(await errorDeRespuesta(respuesta));
        cerrarModalEmpleado();
        mostrarMensaje(`Empleado "${username}" eliminado`, "ok");
    } catch (error) {
        console.error("Error al eliminar el empleado:", error);
        mostrarErrorEmpleado("No se pudo conectar con el servidor.");
    } finally {
        empleadoGuardar.disabled = false;
    }
}

formEmpleado.addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = empleadoUsername.value.trim();
    const password = empleadoPassword.value; // la contraseña no se recorta
    if (modoEliminarEmpleado) return eliminarEmpleado(username);

    const error = validarUsuarioYClave(username, password, empleadoPassword2.value);
    if (error) return mostrarErrorEmpleado(error);

    empleadoGuardar.disabled = true;
    try {
        const pedido = (method) => fetchConToken(API_EMPLEADOS, {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password }),
        });
        let respuesta = await pedido("POST");
        let modificado = false;
        if (respuesta.status === 409) {
            // Ya existe: ofrecer cambiarle la contraseña (y reactivarlo si estaba dado de baja)
            const confirmado = await abrirModal({
                titulo: "El usuario ya existe",
                texto: `"${username}" ya está creado. ¿Querés cambiarle la contraseña? Si estaba dado de baja, vuelve a quedar activo.`,
                textoAceptar: "Sí, modificar",
            });
            if (confirmado === null) return;
            respuesta = await pedido("PUT");
            modificado = true;
        }
        // El error se muestra dentro del modal para no perder lo que se escribió
        if (!respuesta.ok) return mostrarErrorEmpleado(await errorDeRespuesta(respuesta));
        cerrarModalEmpleado();
        mostrarMensaje(`Empleado "${username}" ${modificado ? "modificado" : "creado"}`, "ok");
    } catch (error) {
        console.error("Error al guardar el empleado:", error);
        mostrarErrorEmpleado("No se pudo conectar con el servidor.");
    } finally {
        empleadoGuardar.disabled = false;
    }
});

document.getElementById("empleado-cancelar").addEventListener("click", cerrarModalEmpleado);
modalEmpleado.addEventListener("click", (event) => {
    if (event.target === modalEmpleado) cerrarModalEmpleado(); // clic en el fondo oscuro
});
