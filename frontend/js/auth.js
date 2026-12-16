// auth.js: manejo de sesión compartido por todas las pantallas.
// En login.html además maneja el envío del formulario.

// El backend de cada báscula (Railway o uvicorn local) sirve las pantallas y la API en el mismo origen:
// la cookie de sesión solo viaja ahí (SameSite=Strict)
const API_BASE = location.origin;
const SESION_KEY = "sesion";
const PAGINAS_POR_ROL = {
    admin: "admin.html",
    empleado: "admin.html", // misma pantalla; el servidor le deja solo crear y cerrar tickets
    cliente: "cliente.html"
}

// El token vive en una cookie HttpOnly que JS no puede leer (un XSS no lo roba).
// Acá solo se guardan los datos del payload (usuario, rol, vencimiento) para elegir la pantalla.
localStorage.removeItem("access_token"); // token de versiones anteriores

function guardarSesion(payload) {
    localStorage.setItem(SESION_KEY, JSON.stringify(payload));
}

function borrarToken(){
    localStorage.removeItem(SESION_KEY);
}

function cerrarSesion(){
    borrarToken();
    // El servidor borra la cookie; se vuelve al login aunque falle
    fetch(`${API_BASE}/auth/logout`, { method: "POST", keepalive: true })
        .catch(() => {})
        .finally(() => { window.location.href = "login.html"; });
}

// Lectura del payload del JWT

function decodificarPayLoad(token) {
    try{
        const base64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
        const relleno = "=".repeat((4 - (base64.length % 4)) % 4);
        const binario = atob(base64 + relleno);
        const bytes = Uint8Array.from(binario, (c) => c.charCodeAt(0));

        return JSON.parse(new TextDecoder().decode(bytes));
    } catch(_){
        return null;
    }
}

function paginaSegunRol(rol){
    return PAGINAS_POR_ROL[rol] ?? null;
}

// Devuelve el payload del token si existe y no venció; si no, null
function obtenerSesion() {
    let payload = null;
    try { payload = JSON.parse(localStorage.getItem(SESION_KEY)); } catch (_) { /* dato roto: sin sesión */ }
    if (!payload || payload.exp * 1000 < Date.now()) return null;
    return payload;
}

// --- Helper de peticiones autenticadas ---
// La cookie de sesión la manda el navegador solo. Si no hay sesión o la API responde 401
// (token inválido o vencido), borra la sesión y vuelve al login.

async function fetchConToken(url, opciones = {}) {
    if (!obtenerSesion()) {
        cerrarSesion();
        throw new Error("No hay sesion iniciada");
    }

    const respuesta = await fetch(url, opciones);

    if (respuesta.status === 401){
        cerrarSesion();
        throw new Error("Sesion vencida o invalida");
    }

    return respuesta;
}

// --- Pantalla de login (solo si existe el formulario) ---


const formLogin = document.getElementById("form-login");

if (formLogin) {
    const mensaje = document.getElementById("mensaje");
    const boton = formLogin.querySelector("button[type='submit']");

    function mostrarError(text){
        mensaje.textContent = text;
        mensaje.style.display = "block";
    }

    const destinoExistente = paginaSegunRol(obtenerSesion()?.rol);
    if (destinoExistente){
        window.location.href = destinoExistente;
    } else {
        borrarToken();
    }
    
    formLogin.addEventListener("submit", async (event) => {
        event.preventDefault();
        mensaje.style.display = "none";
        boton.disabled = true;

        // OAuth2PasswordRequestForm espera un formulario, no JSON
        const cuerpo = new URLSearchParams({
            username: formLogin.username.value.trim(),
            password: formLogin.password.value,
        });

        try {
            const respuesta = await fetch(`${API_BASE}/auth/login`, {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: cuerpo,
            });

            if (respuesta.status === 401) {
                mostrarError("Usuario o contraseña incorrectos");
                return;
            }
            if (!respuesta.ok) {
                mostrarError(`Error ${respuesta.status}: no se pudo iniciar sesión`);
                return;
            }

            const datos = await respuesta.json();
            const payload = decodificarPayLoad(datos.access_token);
            const destino = paginaSegunRol(payload?.rol);

            if (!destino) {
                mostrarError("El usuario tiene un rol desconocido");
                return;
            }

            guardarSesion(payload);
            window.location.href = destino;
        } catch (error) {
            console.error("Error al iniciar sesión:", error);
            mostrarError("No se pudo conectar con el servidor. ¿Está encendida la API?");
        } finally {
            boton.disabled = false;
        }
    });
}
// ---------- Personalización por báscula ----------

// NOMBRE_EMPRESA del servidor: reemplaza "AgroPeso" en el título y en los .marca-nombre
let NOMBRE_EMPRESA = "AgroPeso";
fetch(`${API_BASE}/config`)
    .then((r) => (r.ok ? r.json() : {}))
    .then(({ nombre_empresa }) => {
        if (!nombre_empresa) return;
        NOMBRE_EMPRESA = nombre_empresa;
        document.title = document.title.replace("AgroPeso", nombre_empresa);
        document.querySelectorAll(".marca-nombre").forEach((el) => { el.textContent = nombre_empresa; });
    })
    .catch(() => { /* sin config se queda "AgroPeso" */ });

// El número propio de la báscula (talonario) si se cargó; si no, el interno
function numeroDeTicket(t) {
    return t.numero_ticket ?? t.id;
}

// ---------- Cambiar mi contraseña (admin y cliente) ----------
// Cualquier pantalla con un botón #btn-clave abre este formulario; el modal se arma acá una sola vez.

const btnClave = document.getElementById("btn-clave");
if (btnClave) {
    const modal = document.createElement("div");
    modal.className = "w3-modal";
    modal.style.zIndex = 5;
    modal.innerHTML = `
      <div class="w3-modal-content w3-card-4 w3-animate-top" style="max-width: 420px;">
        <header class="w3-container w3-green"><h3>Cambiar contraseña</h3></header>
        <form class="w3-container w3-padding-16">
          <p><label>Contraseña actual
            <input name="actual" type="password" class="w3-input w3-border w3-round" autocomplete="current-password" required></label></p>
          <p><label>Contraseña nueva (mínimo 8 caracteres)
            <input name="nueva" type="password" class="w3-input w3-border w3-round" autocomplete="new-password" minlength="8" required></label></p>
          <p><label>Repetir contraseña nueva
            <input name="repetida" type="password" class="w3-input w3-border w3-round" autocomplete="new-password" required></label></p>
          <p class="clave-mensaje w3-small" style="display: none;"></p>
          <p class="w3-right-align">
            <button type="button" class="clave-cancelar w3-button w3-round w3-light-grey">Cancelar</button>
            <button type="submit" class="w3-button w3-round w3-green">Guardar</button>
          </p>
        </form>
      </div>`;
    document.body.appendChild(modal);

    const form = modal.querySelector("form");
    const mensaje = modal.querySelector(".clave-mensaje");
    const guardar = form.querySelector("button[type='submit']");
    const avisar = (texto, ok = false) => {
        mensaje.textContent = texto;
        mensaje.className = `clave-mensaje w3-small ${ok ? "w3-text-green" : "w3-text-red"}`;
        mensaje.style.display = "block";
    };
    const cerrar = () => { modal.style.display = "none"; };

    btnClave.addEventListener("click", () => {
        form.reset();
        mensaje.style.display = "none";
        modal.style.display = "block";
        form.actual.focus();
    });
    modal.querySelector(".clave-cancelar").addEventListener("click", cerrar);

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (form.nueva.value !== form.repetida.value) {
            avisar("Las contraseñas nuevas no coinciden");
            return;
        }
        guardar.disabled = true;
        try {
            const r = await fetchConToken(`${API_BASE}/auth/password`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ actual: form.actual.value, nueva: form.nueva.value }),
            });
            if (r.ok) {
                avisar("Contraseña cambiada", true);
                setTimeout(cerrar, 1200);
                return;
            }
            const { detail } = await r.json().catch(() => ({}));
            // 422: detail es la lista de errores de validación de FastAPI
            avisar(Array.isArray(detail) ? detail[0].msg.replace("Value error, ", "") : detail || `Error ${r.status}`);
        } catch (error) {
            console.error("Error al cambiar la contraseña:", error);
            avisar("No se pudo conectar con el servidor");
        } finally {
            guardar.disabled = false;
        }
    });
}
