
/* =========================================================
   LA CANTINA - MODULO BARTENDER
   Gestión de pedidos y preparación de bebidas
========================================================= */

document.addEventListener("DOMContentLoaded", () => {

    const API = "/bartender/api";

    // =====================================================
    // ELEMENTOS HTML
    // =====================================================

    const elementos = {

        pendientes: document.getElementById("listaPendientes"),
        preparacion: document.getElementById("listaPreparacion"),
        preparadas: document.getElementById("listaPreparadas"),
        entregadas: document.getElementById("listaEntregadas"),

        contadorPendientes:
            document.getElementById("contadorPendientes"),

        contadorPreparacion:
            document.getElementById("contadorPreparacion"),

        contadorPreparadas:
            document.getElementById("contadorPreparadas"),

        contadorEntregadas:
            document.getElementById("contadorEntregadas"),

        totalPendientes:
            document.getElementById("totalPendientes"),

        totalPreparacion:
            document.getElementById("totalPreparacion"),

        totalPreparadas:
            document.getElementById("totalPreparadas"),

        totalEntregadas:
            document.getElementById("totalEntregadas"),

        actualizar:
            document.getElementById("btnActualizarPedidos"),

        // Modal
        modal: document.getElementById("modalReceta"),

        cerrarModal:
            document.getElementById("btnCerrarReceta"),

        volverPedido:
            document.getElementById("btnVolverPedido"),

        accionReceta:
            document.getElementById("btnAccionReceta"),

        textoAccion:
            document.getElementById("textoAccionReceta"),

        recetaImagen:
            document.getElementById("recetaImagen"),

        imagenPlaceholder:
            document.getElementById("recetaImagenPlaceholder"),

        nombreProducto:
            document.getElementById("recetaNombreProducto"),

        mesa:
            document.getElementById("recetaMesa"),

        folio:
            document.getElementById("recetaFolio"),

        cantidad:
            document.getElementById("recetaCantidad"),

        hora:
            document.getElementById("recetaHora"),

        ingredientes:
            document.getElementById("listaIngredientes"),

        instrucciones:
            document.getElementById("recetaInstrucciones"),

        notificacion:
            document.getElementById("notificacionBartender")

    };


    // =====================================================
    // VARIABLES
    // =====================================================

    let pedidos = [];

    let pedidoSeleccionado = null;

    let procesando = false;

    let temporizadorActualizacion = null;

    let temporizadorNotificacion = null;


    // =====================================================
    // VALIDAR ELEMENTOS
    // =====================================================

    const obligatorios = [
        "pendientes",
        "preparacion",
        "preparadas",
        "entregadas",
        "contadorPendientes",
        "contadorPreparacion",
        "contadorPreparadas",
        "contadorEntregadas",
        "modal",
        "accionReceta",
        "ingredientes",
        "instrucciones"
    ];

    for (const nombre of obligatorios) {

        if (!elementos[nombre]) {

            console.error(
                `No se encontró el elemento HTML: ${nombre}`
            );

            return;
        }
    }


    // =====================================================
    // FUNCIONES GENERALES
    // =====================================================

    function escaparHTML(valor) {

        return String(valor ?? "").replace(
            /[&<>"']/g,
            caracter => ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#039;"
            })[caracter]
        );
    }


    function obtenerRutaImagen(imagen) {

        if (!imagen) return "";

        let ruta = String(imagen).trim();

        if (!ruta) return "";

        if (/^https?:\/\//i.test(ruta)) {
            return ruta;
        }

        if (ruta.startsWith("/")) {
            return ruta;
        }

        ruta = ruta.replace(/\\/g, "/");

        if (ruta.startsWith("static/")) {
            return "/" + ruta;
        }

        if (ruta.startsWith("img/")) {
            return "/static/" + ruta;
        }

        return "/static/img/" + ruta;
    }


    function obtenerHora(fecha) {

        if (!fecha) return "--:--";

        const valor = new Date(
            fecha.replace(" ", "T")
        );

        if (Number.isNaN(valor.getTime())) {
            return "--:--";
        }

        return new Intl.DateTimeFormat("es-MX", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false
        }).format(valor) + " h";
    }


    function obtenerIconoUbicacion(pedido) {

        return String(pedido.tipo_cuenta).toLowerCase() === "barra"
            ? "bi-cup-straw"
            : "bi-grid-3x3-gap";
    }


    // =====================================================
    // NOTIFICACIONES
    // =====================================================

    function notificar(mensaje, tipo = "normal") {

        const caja = elementos.notificacion;

        if (!caja) {
            alert(mensaje);
            return;
        }

        caja.textContent = mensaje;

        caja.className = "notificacion-bartender mostrar";

        if (tipo === "exito") {

            caja.classList.add("exito");

        } else if (tipo === "error") {

            caja.classList.add("error");
        }

        clearTimeout(temporizadorNotificacion);

        temporizadorNotificacion = setTimeout(() => {

            caja.classList.remove("mostrar");

        }, 3500);
    }


    // =====================================================
    // CONSULTAS AL SERVIDOR
    // =====================================================

    async function consultar(url, opciones = {}) {

        const respuesta = await fetch(url, {

            credentials: "same-origin",

            ...opciones,

            headers: {

                ...(opciones.body ? {
                    "Content-Type": "application/json"
                } : {}),

                ...(opciones.headers || {})
            }
        });

        let datos;

        try {

            datos = await respuesta.json();

        } catch {

            throw new Error(
                "El servidor devolvió una respuesta no válida."
            );
        }

        if (
            !respuesta.ok ||
            datos.ok === false
        ) {

            throw new Error(
                datos.mensaje ||
                "No fue posible completar la operación."
            );
        }

        return datos;
    }


    async function enviarJSON(url, datos) {

        return consultar(url, {

            method: "POST",

            body: JSON.stringify(datos)

        });
    }


    // =====================================================
    // CARGAR PEDIDOS
    // =====================================================

    async function cargarPedidos() {

        try {

            const datos = await consultar(
                `${API}/pedidos`
            );

            pedidos = datos.pedidos || [];

            renderizarPedidos();

        } catch (error) {

            console.error(
                "ERROR CARGAR PEDIDOS:",
                error
            );

            notificar(
                error.message,
                "error"
            );
        }
    }


    // =====================================================
    // ACTUALIZAR INDICADORES
    // =====================================================

    function actualizarContadores() {

        const pendientes = pedidos.filter(
            p => p.estado_producto === "Pendiente"
        );

        const preparacion = pedidos.filter(
            p => p.estado_producto === "En preparacion"
        );

        const preparadas = pedidos.filter(
            p => p.estado_producto === "Preparado"
        );

        const entregadas = pedidos.filter(
            p => p.estado_producto === "Entregado"
        );

        elementos.contadorPendientes.textContent =
            pendientes.length;

        elementos.contadorPreparacion.textContent =
            preparacion.length;

        elementos.contadorPreparadas.textContent =
            preparadas.length;

        elementos.contadorEntregadas.textContent =
            entregadas.length;

        elementos.totalPendientes.textContent =
            pendientes.length;

        elementos.totalPreparacion.textContent =
            preparacion.length;

        elementos.totalPreparadas.textContent =
            preparadas.length;

        elementos.totalEntregadas.textContent =
            entregadas.length;
    }


    // =====================================================
    // CREAR TARJETA DE PEDIDO
    // =====================================================

    function crearTarjeta(pedido) {

        const nombreMesa =
            pedido.nombre_mesa ||
            (pedido.tipo_cuenta === "Barra"
                ? "Barra"
                : "Sin ubicación");

        const folio =
            pedido.folio || `#${pedido.id_envio}`;

        const imagen = obtenerRutaImagen(
            pedido.imagen_producto
        );

        const icono = obtenerIconoUbicacion(pedido);

        const hora = obtenerHora(
            pedido.fecha_envio
        );

        const imagenHTML = imagen
            ? `
                <img
                    src="${escaparHTML(imagen)}"
                    alt="${escaparHTML(pedido.nombre_producto)}"
                    loading="lazy"
                    onerror="
                        this.style.display='none';
                        this.parentElement.innerHTML=
                        '<i class=&quot;bi bi-cup-straw&quot;></i>';
                    "
                >
            `
            : `
                <i class="bi bi-cup-straw"></i>
            `;

        const entregado =
            pedido.estado_producto === "Entregado";

        return `

            <button
                type="button"
                class="pedido-card"
                data-id-detalle="${Number(pedido.id_detalle_envio)}"
                aria-label="Consultar ${escaparHTML(pedido.nombre_producto)}"
            >

                <div class="pedido-card-header">

                    <div class="pedido-card-ubicacion">

                        <i class="bi ${icono}"></i>

                        <div>

                            <strong>
                                ${escaparHTML(nombreMesa)}
                            </strong>

                            <small>
                                Pedido: ${escaparHTML(folio)}
                            </small>

                        </div>

                    </div>

                    <span class="pedido-card-hora">

                        <i class="bi bi-clock"></i>

                        ${hora}

                    </span>

                    ${entregado ? `
                        <i class="bi bi-check-circle-fill pedido-entregado-icono"></i>
                    ` : ""}

                </div>


                <div class="pedido-card-producto">

                    <div class="pedido-card-imagen">

                        ${imagenHTML}

                    </div>

                    <div class="pedido-card-producto-info">

                        <strong>
                            ${escaparHTML(pedido.nombre_producto)}
                        </strong>

                        <small>
                            ${entregado
                                ? "Pedido entregado"
                                : "Consultar preparación"}
                        </small>

                    </div>

                    <span class="pedido-card-cantidad">

                        x${Number(pedido.cantidad)}

                    </span>

                </div>

            </button>

        `;
    }


    // =====================================================
    // RENDERIZAR CADA COLUMNA
    // =====================================================

    function renderizarColumna(contenedor, lista, mensaje) {

        if (!lista.length) {

            contenedor.innerHTML = `

                <div class="estado-vacio">

                    <i class="bi bi-inbox"></i>

                    <p>
                        ${mensaje}
                    </p>

                </div>

            `;

            return;
        }

        contenedor.innerHTML = lista.map(
            pedido => crearTarjeta(pedido)
        ).join("");
    }


    // =====================================================
    // RENDERIZAR PEDIDOS
    // =====================================================

    function renderizarPedidos() {

        const pendientes = pedidos.filter(
            p => p.estado_producto === "Pendiente"
        );

        const preparacion = pedidos.filter(
            p => p.estado_producto === "En preparacion"
        );

        const preparadas = pedidos.filter(
            p => p.estado_producto === "Preparado"
        );

        const entregadas = pedidos.filter(
            p => p.estado_producto === "Entregado"
        );

        actualizarContadores();

        renderizarColumna(
            elementos.pendientes,
            pendientes,
            "No hay pedidos pendientes."
        );

        renderizarColumna(
            elementos.preparacion,
            preparacion,
            "No hay bebidas en preparación."
        );

        renderizarColumna(
            elementos.preparadas,
            preparadas,
            "No hay bebidas preparadas."
        );

        renderizarColumna(
            elementos.entregadas,
            entregadas,
            "Todavía no hay bebidas entregadas."
        );
    }


    // =====================================================
    // ABRIR MODAL
    // =====================================================

    async function abrirDetallePedido(idDetalle) {

        if (procesando) return;

        pedidoSeleccionado = pedidos.find(
            p => Number(p.id_detalle_envio) === Number(idDetalle)
        );

        if (!pedidoSeleccionado) {

            notificar(
                "No se encontró el pedido seleccionado.",
                "error"
            );

            return;
        }

        elementos.modal.classList.add("activo");

        elementos.modal.setAttribute(
            "aria-hidden",
            "false"
        );

        document.body.style.overflow = "hidden";

        elementos.ingredientes.innerHTML = `

            <div class="receta-cargando">

                <i class="bi bi-arrow-repeat"></i>

                Cargando ingredientes...

            </div>

        `;

        elementos.instrucciones.innerHTML = `
            <p>Consultando instrucciones...</p>
        `;

        elementos.accionReceta.disabled = true;

        try {

            const datos = await consultar(
                `${API}/pedido/${idDetalle}`
            );

            mostrarDetalle(datos);

        } catch (error) {

            notificar(error.message, "error");

            cerrarModal();
        }
    }


    // =====================================================
    // MOSTRAR INFORMACIÓN DE LA RECETA
    // =====================================================

    function mostrarDetalle(datos) {

        const pedido = datos.pedido;

        const ingredientes = datos.ingredientes || [];

        pedidoSeleccionado = {

            ...pedidoSeleccionado,

            ...pedido
        };

        elementos.nombreProducto.textContent =
            pedido.nombre_producto || "Bebida";

        elementos.mesa.textContent =
            pedido.nombre_mesa ||
            (pedido.tipo_cuenta === "Barra" ? "Barra" : "Sin ubicación");

        elementos.folio.textContent =
            pedido.folio || `#${pedido.id_envio}`;

        elementos.cantidad.textContent =
            pedido.cantidad;

        elementos.hora.textContent =
            obtenerHora(pedido.fecha_envio);

        // Imagen

        const ruta = obtenerRutaImagen(
            pedido.imagen_producto
        );

        if (ruta) {

            elementos.recetaImagen.src = ruta;

            elementos.recetaImagen.alt =
                pedido.nombre_producto || "Bebida";

            elementos.recetaImagen.hidden = false;

            elementos.imagenPlaceholder.hidden = true;

            elementos.recetaImagen.onerror = () => {

                elementos.recetaImagen.hidden = true;

                elementos.imagenPlaceholder.hidden = false;
            };

        } else {

            elementos.recetaImagen.hidden = true;

            elementos.imagenPlaceholder.hidden = false;
        }

        // Ingredientes

        renderizarIngredientes(ingredientes);

        // Instrucciones

        renderizarInstrucciones(
            pedido.instrucciones
        );

        // Botón de acción

        configurarBotonAccion(
            pedido.estado_producto
        );

        elementos.accionReceta.disabled = false;
    }


    // =====================================================
    // MOSTRAR INGREDIENTES
    // =====================================================

    function renderizarIngredientes(ingredientes) {

        if (!ingredientes.length) {

            elementos.ingredientes.innerHTML = `

                <div class="receta-cargando">

                    <i class="bi bi-info-circle"></i>

                    Esta bebida no tiene ingredientes registrados.

                </div>

            `;

            return;
        }

        elementos.ingredientes.innerHTML =
            ingredientes.map(ingrediente => {

                const unidad =
                    ingrediente.abreviatura ||
                    ingrediente.unidad ||
                    "";

                return `

                    <div class="ingrediente-fila">

                        <div class="ingrediente-nombre">

                            <i class="bi bi-circle-fill"></i>

                            <span>
                                ${escaparHTML(ingrediente.ingrediente)}
                            </span>

                        </div>

                        <span class="ingrediente-cantidad">

                            ${escaparHTML(ingrediente.cantidad)}
                            ${escaparHTML(unidad)}

                        </span>

                    </div>

                `;

            }).join("");
    }


    // =====================================================
    // MOSTRAR INSTRUCCIONES
    // =====================================================

    function renderizarInstrucciones(texto) {

        if (!texto || !String(texto).trim()) {

            elementos.instrucciones.innerHTML = `

                <p>
                    No hay instrucciones registradas para esta receta.
                </p>

            `;

            return;
        }

        const pasos = String(texto)
            .split(/\r?\n/)
            .map(paso => paso.trim())
            .filter(Boolean);

        elementos.instrucciones.innerHTML =
            pasos.map((paso, indice) => `

                <div class="receta-paso">

                    <span class="receta-paso-numero">

                        ${indice + 1}

                    </span>

                    <span>
                        ${escaparHTML(paso)}
                    </span>

                </div>

            `).join("");
    }


    // =====================================================
    // CONFIGURAR BOTÓN SEGÚN ESTADO
    // =====================================================

    function configurarBotonAccion(estado) {

        const configuraciones = {

            "Pendiente": {

                texto: "Marcar como En Preparación",

                icono: "bi-cup-straw",

                siguiente: "En preparacion"

            },

            "En preparacion": {

                texto: "Marcar como Preparada",

                icono: "bi-check-circle",

                siguiente: "Preparado"

            },

            "Preparado": {

                texto: "Marcar como Entregada",

                icono: "bi-check2-all",

                siguiente: "Entregado"

            },

            "Entregado": {

                texto: "Pedido Entregado",

                icono: "bi-check-circle-fill",

                siguiente: null

            }

        };

        const config = configuraciones[estado];

        if (!config) return;

        elementos.textoAccion.textContent =
            config.texto;

        elementos.accionReceta.innerHTML = `

            <i class="bi ${config.icono}"></i>

            <span id="textoAccionReceta">
                ${config.texto}
            </span>

        `;

        elementos.accionReceta.disabled =
            config.siguiente === null;

    }


    // =====================================================
    // CAMBIAR ESTADO DEL PEDIDO
    // =====================================================

    async function cambiarEstado() {

        if (procesando || !pedidoSeleccionado) return;

        const estadoActual =
            pedidoSeleccionado.estado_producto;

        const siguientes = {

            "Pendiente": "En preparacion",

            "En preparacion": "Preparado",

            "Preparado": "Entregado"

        };

        const nuevoEstado = siguientes[estadoActual];

        if (!nuevoEstado) {

            notificar(
                "Este pedido ya fue entregado.",
                "normal"
            );

            return;
        }

        procesando = true;

        elementos.accionReceta.disabled = true;

        elementos.accionReceta.textContent =
            "Actualizando...";

        try {

            await enviarJSON(
                `${API}/estado`,
                {

                    id_detalle_envio:
                        pedidoSeleccionado.id_detalle_envio,

                    estado: nuevoEstado

                }
            );

            notificar(
                `Pedido actualizado: ${nuevoEstado}.`,
                "exito"
            );

            cerrarModalForzado();

            await cargarPedidos();

        } catch (error) {

            notificar(error.message, "error");

            if (pedidoSeleccionado) {

                configurarBotonAccion(
                    pedidoSeleccionado.estado_producto
                );
            }

        } finally {

            procesando = false;
        }
    }


    // =====================================================
    // CERRAR MODAL
    // =====================================================

    function cerrarModal() {

        if (procesando) return;

        elementos.modal.classList.remove("activo");

        elementos.modal.setAttribute(
            "aria-hidden",
            "true"
        );

        document.body.style.overflow = "";

        pedidoSeleccionado = null;
    }


    // Cierre forzado después de una operación.
    function cerrarModalForzado() {

        elementos.modal.classList.remove("activo");

        elementos.modal.setAttribute(
            "aria-hidden",
            "true"
        );

        document.body.style.overflow = "";

        pedidoSeleccionado = null;
    }


    // =====================================================
    // EVENTOS DE LAS TARJETAS
    // =====================================================

    document.addEventListener("click", evento => {

        const tarjeta = evento.target.closest(
            ".pedido-card[data-id-detalle]"
        );

        if (!tarjeta) return;

        const idDetalle = Number(
            tarjeta.dataset.idDetalle
        );

        abrirDetallePedido(idDetalle);
    });


    // =====================================================
    // EVENTO BOTÓN DE ACTUALIZAR
    // =====================================================

    if (elementos.actualizar) {

        elementos.actualizar.addEventListener(
            "click",
            cargarPedidos
        );
    }


    // =====================================================
    // EVENTO BOTÓN DE ACCIÓN
    // =====================================================

    elementos.accionReceta.addEventListener(
        "click",
        cambiarEstado
    );


    // =====================================================
    // CERRAR MODAL
    // =====================================================

    if (elementos.cerrarModal) {

        elementos.cerrarModal.addEventListener(
            "click",
            cerrarModal
        );
    }

    if (elementos.volverPedido) {

        elementos.volverPedido.addEventListener(
            "click",
            cerrarModal
        );
    }

    elementos.modal.addEventListener("click", evento => {

        if (evento.target === elementos.modal) {

            cerrarModal();
        }
    });

    document.addEventListener("keydown", evento => {

        if (
            evento.key === "Escape" &&
            elementos.modal.classList.contains("activo")
        ) {

            cerrarModal();
        }
    });


    // =====================================================
    // ACTUALIZACIÓN AUTOMÁTICA
    // =====================================================

    function iniciarActualizacionAutomatica() {

        clearInterval(temporizadorActualizacion);

        temporizadorActualizacion = setInterval(() => {

            // No actualizar mientras se está realizando una acción.
            if (procesando) return;

            cargarPedidos();

        }, 10000);
    }


    // =====================================================
    // INICIALIZAR
    // =====================================================

    async function iniciar() {

        await cargarPedidos();

        iniciarActualizacionAutomatica();

    }

    iniciar();


    // =====================================================
    // LIMPIAR TEMPORIZADORES AL SALIR
    // =====================================================

    window.addEventListener("pagehide", () => {

        clearInterval(temporizadorActualizacion);

        clearTimeout(temporizadorNotificacion);

    });

});
