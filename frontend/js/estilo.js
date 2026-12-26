// estilo.js: estilo empresarial opcional en las pantallas del admin, recordado en este navegador.
// Se carga en el <head>, después de los demás estilos. Lo prende y apaga el maletín de admin.html;
// facturas, gastos y estadísticas solo lo aplican. Las pantallas del cliente no usan este archivo:
// enlazan empresarial.css directo, porque ahí es el estilo predeterminado.
const CLAVE_ESTILO = "agropeso_estilo";
const HOJAS_EMPRESARIAL = [
    "https://fonts.googleapis.com/css2?family=Archivo:wght@400..700&family=Archivo+Narrow:wght@400..700&family=Manuale:wght@500..700&display=swap",
    "../css/empresarial.css",
];

function esEmpresarial() {
    try { return localStorage.getItem(CLAVE_ESTILO) === "empresarial"; } catch (_) { return false; }
}

function aplicarEstilo(empresarial) {
    document.querySelectorAll("link[data-empresarial]").forEach((hoja) => hoja.remove());
    if (!empresarial) return;
    document.head.append(...HOJAS_EMPRESARIAL.map((href) => {
        const hoja = document.createElement("link");
        hoja.rel = "stylesheet";
        hoja.href = href;
        hoja.dataset.empresarial = "";
        hoja.setAttribute("blocking", "render"); // no dibujar antes con el otro estilo
        return hoja;
    }));
}

aplicarEstilo(esEmpresarial());

document.addEventListener("DOMContentLoaded", () => {
    const boton = document.getElementById("btn-estilo");
    if (boton === null) return; // solo admin.html tiene el maletín
    let empresarial = esEmpresarial();
    boton.setAttribute("aria-pressed", String(empresarial));
    boton.addEventListener("click", () => {
        empresarial = !empresarial;
        try { localStorage.setItem(CLAVE_ESTILO, empresarial ? "empresarial" : "clasico"); } catch (_) { /* sin recordar */ }
        aplicarEstilo(empresarial);
        boton.setAttribute("aria-pressed", String(empresarial));
    });
});
