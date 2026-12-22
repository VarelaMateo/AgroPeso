// Panel admin: copia de seguridad y arranque. Va último: usa funciones de todas las partes.

// ---------- Copia de seguridad de la base ----------

// Solo se descarga cuando el admin toca el botón (si se descargara solo, lo haría en cada PC
// donde se abra el panel). El respaldo automático diario lo hace el servidor.
const API_BACKUP = `${API}/backup/descargar`;
const botonBackup = document.getElementById("btn-backup");
let descargandoBackup = false;

// El nombre lo decide el servidor (con su fecha); si no llega el encabezado, se usa la fecha local
function nombreDelBackup(respuesta) {
    const encabezado = respuesta.headers.get("Content-Disposition") ?? "";
    const coincidencia = encabezado.match(/filename="([^"]+)"/);
    return coincidencia ? coincidencia[1] : `agropeso_backup_${fechaDeHoy()}.sql`;
}

// Devuelve el nombre del archivo descargado, o null si falló
async function descargarBackup() {
    if (descargandoBackup) return null;
    descargandoBackup = true;
    botonBackup.disabled = true;
    try {
        const respuesta = await fetchConToken(API_BACKUP);
        if (!respuesta.ok) {
            const cuerpo = await respuesta.json().catch(() => ({}));
            mostrarMensaje(`No se pudo generar el backup: ${cuerpo.detail ? textoDeError(cuerpo.detail) : respuesta.status}`, "error");
            return null;
        }
        const nombre = nombreDelBackup(respuesta);
        const url = URL.createObjectURL(await respuesta.blob());
        const enlace = document.createElement("a");
        enlace.href = url;
        enlace.download = nombre;
        document.body.appendChild(enlace);
        enlace.click();
        enlace.remove();
        URL.revokeObjectURL(url);
        return nombre;
    } catch (error) {
        console.error("Error al descargar el backup:", error);
        mostrarMensaje("No se pudo conectar con el servidor para descargar el backup.", "error");
        return null;
    } finally {
        descargandoBackup = false;
        botonBackup.disabled = false;
    }
}

async function descargarBackupManual() {
    const nombre = await descargarBackup();
    if (nombre) mostrarMensaje(`Copia de seguridad descargada: ${nombre}`, "ok");
}

// ---------- Botones y arranque ----------

document.getElementById("btn-logout").addEventListener("click", cerrarSesion);
document.getElementById("btn-cerrar").addEventListener("click", cerrarTicketPorId);
document.getElementById("btn-proveedor").addEventListener("click", () => abrirLista("proveedor"));
document.getElementById("btn-producto").addEventListener("click", () => abrirLista("producto"));
document.getElementById("btn-cliente").addEventListener("click", abrirModalCliente);
document.getElementById("btn-empleado").addEventListener("click", abrirModalEmpleado);
botonBackup.addEventListener("click", descargarBackupManual);

// El empleado maneja tickets y agrega proveedores y productos: se esconde lo que el servidor igual le rechazaría
const SOLO_ADMIN = ["btn-pendientes", "btn-estadisticas", "btn-facturas", "btn-gastos", "btn-clave", "btn-empleado", "btn-cliente", "btn-backup"];

async function iniciar() {
    if (esEmpleado) for (const id of SOLO_ADMIN) document.getElementById(id).style.display = "none";
    document.getElementById("nombre-usuario").textContent = sesion.username;
    prepararCampoFecha();
    await Promise.all([cargarProveedores(), cargarProductos()]);
    await cargarTickets();
}


if (accesoPermitido) iniciar();