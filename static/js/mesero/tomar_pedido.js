
/* =====================================================
   LA CANTINA - MODULO MESERO
   Pedidos compartidos con el modulo Cajero
===================================================== */

document.addEventListener("DOMContentLoaded", () => {
    const API = "/mesero/api";

    const elementos = {
        fecha: document.getElementById("fechaActual"),
        mesas: document.getElementById("contenedorMesas"),
        productos: document.getElementById("contenedorProductos"),
        categorias: document.getElementById("contenedorCategorias"),
        buscar: document.getElementById("buscarProducto"),
        pedido: document.getElementById("contenedorPedido"),
        ubicacion: document.getElementById("ubicacionPedido"),
        cliente: document.getElementById("nombreCliente"),
        total: document.getElementById("totalPedido"),
        disponibles: document.getElementById("totalDisponibles"),
        ocupadas: document.getElementById("totalOcupadas"),
        barras: document.getElementById("totalBarra"),
        enviar: document.getElementById("btnEnviarPedido"),
        notificacion: document.getElementById("notificacionMesero")
    };

    let mesas = [];
    let productos = [];
    let categorias = [];

    let ubicacionSeleccionada = null;
    let ventaActual = null;
    let detallePedido = [];

    let categoriaActiva = "todas";
    let textoBusqueda = "";
    let procesando = false;

    /* ==========================================
       FUNCIONES GENERALES
    ========================================== */

    function escaparHTML(valor) {
        return String(valor ?? "").replace(/[&<>"']/g, caracter => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[caracter]);
    }

    function dinero(valor) {
        return new Intl.NumberFormat("es-MX", {
            style: "currency",
            currency: "MXN"
        }).format(Number(valor) || 0);
    }

    function notificar(mensaje, tipo = "normal") {
        const caja = elementos.notificacion;

        if (!caja) {
            alert(mensaje);
            return;
        }

        caja.textContent = mensaje;
        caja.className = "notificacion-mesero mostrar";

        if (tipo === "error") {
            caja.style.borderLeftColor = "#d94c55";
        } else if (tipo === "exito") {
            caja.style.borderLeftColor = "#269b70";
        } else {
            caja.style.borderLeftColor = "#d4af37";
        }

        clearTimeout(notificar.temporizador);

        notificar.temporizador = setTimeout(() => {
            caja.classList.remove("mostrar");
        }, 3500);
    }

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
            throw new Error("El servidor devolvió una respuesta no válida.");
        }

        if (!respuesta.ok || datos.ok === false) {
            throw new Error(
                datos.mensaje || "No fue posible completar la operación."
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

    function fechaActual() {
        if (!elementos.fecha) return;

        elementos.fecha.textContent =
            new Intl.DateTimeFormat("es-MX", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric"
            }).format(new Date());
    }

    /* ==========================================
       RUTAS DE IMAGENES
    ========================================== */

    function obtenerRutaImagen(imagen) {
        if (!imagen) return "";

        let ruta = String(imagen).trim();

        if (!ruta) return "";

        // Imagen alojada en otro servidor.
        if (/^https?:\/\//i.test(ruta)) {
            return ruta;
        }

        // Ruta absoluta ya guardada.
        if (ruta.startsWith("/")) {
            return ruta;
        }

        ruta = ruta.replaceAll("\\", "/");

        // Si la base guarda static/img/...
        if (ruta.startsWith("static/")) {
            return "/" + ruta;
        }

        // Si guarda img/...
        if (ruta.startsWith("img/")) {
            return "/static/" + ruta;
        }

        // Si guarda solamente el nombre del archivo.
        return "/static/img/" + ruta;
    }

    function imagenProducto(producto) {
        const ruta = obtenerRutaImagen(producto.imagen);

        if (!ruta) {
            return `
                <div class="producto-imagen">
                    <i class="bi bi-cup-straw"></i>
                </div>
            `;
        }

        return `
            <div class="producto-imagen">
                <img
                    src="${escaparHTML(ruta)}"
                    alt="${escaparHTML(producto.nombre)}"
                    loading="lazy"
                    onerror="
                        this.style.display='none';
                        this.parentElement.innerHTML=
                        '<i class=&quot;bi bi-cup-straw&quot;></i>';
                    "
                >
            </div>
        `;
    }

    /* ==========================================
       CARGAR MESAS Y LUGARES DE BARRA
    ========================================== */

    async function cargarMesas() {
        elementos.mesas.innerHTML = `
            <div class="mensaje-cargando">
                <i class="bi bi-arrow-repeat"></i>
                Cargando ubicaciones...
            </div>
        `;

        try {
            const datos = await consultar(`${API}/mesas`);

            mesas = datos.mesas || [];

            renderizarMesas();
            actualizarResumenMesas();

        } catch (error) {
            elementos.mesas.innerHTML = `
                <div class="mensaje-sin-resultados">
                    ${escaparHTML(error.message)}
                </div>
            `;

            notificar(error.message, "error");
        }
    }

    function actualizarResumenMesas() {
        const disponibles = mesas.filter(
            mesa => mesa.disponibilidad === "Disponible"
        ).length;

        const ocupadas = mesas.filter(
            mesa => mesa.disponibilidad === "Ocupada"
        ).length;

        const barras = mesas.filter(
            mesa => mesa.tipo === "Barra"
        ).length;

        elementos.disponibles.textContent = disponibles;
        elementos.ocupadas.textContent = ocupadas;
        elementos.barras.textContent = barras;
    }

        function renderizarMesas() {
        if (!mesas.length) {
            elementos.mesas.innerHTML = `
                <div class="mensaje-sin-resultados">
                    No hay ubicaciones activas.
                </div>
            `;
            return;
        }

        elementos.mesas.innerHTML = mesas.map(mesa => {
            const ocupada = mesa.disponibilidad === "Ocupada";

            const seleccionada =
                ubicacionSeleccionada &&
                Number(ubicacionSeleccionada.id_mesa) ===
                Number(mesa.id_mesa);

            const esBarra = mesa.tipo === "Barra";

            return `
                <button
                    type="button"
                    class="mesa-card
                        ${ocupada ? "ocupada" : ""}
                        ${seleccionada ? "seleccionada" : ""}"
                    data-id-mesa="${Number(mesa.id_mesa)}"
                    title="${ocupada
                        ? "Seleccionar para agregar productos a la cuenta abierta"
                        : "Abrir una cuenta nueva"}"
                >
                    <i class="bi ${
                        esBarra ? "bi-cup-straw" : "bi-grid-3x3-gap"
                    }"></i>

                    <strong>${escaparHTML(mesa.nombre_mesa)}</strong>

                    <small>
                        ${Number(mesa.capacidad) || 1}
                        ${Number(mesa.capacidad) === 1
                            ? "persona"
                            : "personas"}
                    </small>

                    <small>
                        ${ocupada ? "Ocupada · Agregar pedido" : "Disponible"}
                    </small>
                </button>
            `;
        }).join("");
    }

    /* ==========================================
       SELECCIONAR UBICACION
    ========================================== */

        async function seleccionarMesa(idMesa) {
        const mesa = mesas.find(
            elemento => Number(elemento.id_mesa) === Number(idMesa)
        );

        if (!mesa) return;

        if (
            ventaActual &&
            detallePedido.length > 0 &&
            Number(ventaActual.id_mesa) !== Number(idMesa)
        ) {
            const confirmar = confirm(
                "Tienes otro pedido abierto en esta pantalla. " +
                "¿Deseas cambiar de ubicación? Los productos ya guardados " +
                "permanecerán en su cuenta."
            );

            if (!confirmar) return;
        }

        ubicacionSeleccionada = mesa;

        elementos.ubicacion.textContent = mesa.nombre_mesa;

        if (mesa.id_venta) {
            // Recuperar la cuenta existente.
            ventaActual = {
                id_venta: Number(mesa.id_venta),
                id_mesa: Number(mesa.id_mesa),
                folio: mesa.folio,
                nombre_mesa: mesa.nombre_mesa,
                tipo_cuenta: mesa.tipo,
                cuenta_existente: true
            };

            elementos.cliente.value = mesa.nombre_cliente || "";

            try {
                await cargarDetallePedido();

                notificar(
                    `Cuenta ${mesa.folio} recuperada. Puedes agregar más productos.`,
                    "exito"
                );

            } catch (error) {
                ventaActual = null;
                detallePedido = [];
                renderizarPedido();
                notificar(error.message, "error");
                return;
            }

        } else {
            ventaActual = null;
            detallePedido = [];
            elementos.cliente.value = "";
            renderizarPedido();

            notificar(
                `${mesa.nombre_mesa} seleccionada. Puedes iniciar un pedido.`,
                "exito"
            );
        }

        renderizarMesas();
    }

    /* ==========================================
       ABRIR CUENTA CUANDO SE AGREGA EL PRIMER
       PRODUCTO
    ========================================== */

    async function asegurarVentaAbierta() {
        if (ventaActual) return ventaActual;

        if (!ubicacionSeleccionada) {
            throw new Error("Primero selecciona una mesa o lugar de barra.");
        }

        const datos = await enviarJSON(`${API}/abrir-pedido`, {
            id_mesa: ubicacionSeleccionada.id_mesa
        });

        ventaActual = {
            id_venta: datos.id_venta,
            id_mesa: ubicacionSeleccionada.id_mesa,
            folio: datos.folio,
            nombre_mesa: datos.nombre_mesa,
            tipo_cuenta: datos.tipo_cuenta
        };

        return ventaActual;
    }

    /* ==========================================
       CARGAR PRODUCTOS
    ========================================== */

    async function cargarProductos() {
        elementos.productos.innerHTML = `
            <div class="mensaje-cargando">
                Cargando productos...
            </div>
        `;

        try {
            const datos = await consultar(`${API}/productos`);

            productos = datos.productos || [];
            categorias = datos.categorias || [];

            renderizarCategorias();
            renderizarProductos();

        } catch (error) {
            elementos.productos.innerHTML = `
                <div class="mensaje-sin-resultados">
                    ${escaparHTML(error.message)}
                </div>
            `;

            notificar(error.message, "error");
        }
    }

    /* ==========================================
       CATEGORIAS
    ========================================== */

    function renderizarCategorias() {
        const botones = [{
            id_categoria: "todas",
            nombre: "Todos"
        }, ...categorias];

        elementos.categorias.innerHTML = botones.map(categoria => {
            const activa =
                String(categoriaActiva) === String(categoria.id_categoria);

            return `
                <button
                    type="button"
                    class="categoria-btn ${activa ? "activa" : ""}"
                    data-categoria="${escaparHTML(categoria.id_categoria)}"
                >
                    ${escaparHTML(categoria.nombre)}
                </button>
            `;
        }).join("");
    }

    /* ==========================================
       PRODUCTOS
    ========================================== */

    function renderizarProductos() {
        const filtrados = productos.filter(producto => {
            const coincideCategoria =
                categoriaActiva === "todas" ||
                String(producto.id_categoria) === String(categoriaActiva);

            const busqueda = textoBusqueda.toLowerCase();

            const coincideBusqueda =
                String(producto.nombre || "").toLowerCase().includes(busqueda) ||
                String(producto.codigo || "").toLowerCase().includes(busqueda) ||
                String(producto.categoria || "").toLowerCase().includes(busqueda);

            return coincideCategoria && coincideBusqueda;
        });

        if (!filtrados.length) {
            elementos.productos.innerHTML = `
                <div class="mensaje-sin-resultados">
                    No se encontraron productos.
                </div>
            `;
            return;
        }

        elementos.productos.innerHTML = filtrados.map(producto => `
            <article class="producto-card">

                ${imagenProducto(producto)}

                <h3>${escaparHTML(producto.nombre)}</h3>

                <p class="producto-categoria">
                    ${escaparHTML(producto.categoria || "Sin categoría")}
                </p>

                <p class="producto-precio">
                    ${dinero(producto.precio_venta)}
                </p>

                <button
                    type="button"
                    class="btn-agregar-producto"
                    data-id-producto="${Number(producto.id_producto)}"
                    ${procesando ? "disabled" : ""}
                >
                    <i class="bi bi-plus-lg"></i>
                    Agregar
                </button>

            </article>
        `).join("");
    }

    /* ==========================================
       AGREGAR PRODUCTO A MYSQL
    ========================================== */

    async function agregarProducto(idProducto) {
        if (procesando) return;

        const producto = productos.find(
            p => Number(p.id_producto) === Number(idProducto)
        );

        if (!producto) {
            notificar("No se encontró el producto.", "error");
            return;
        }

        if (!ubicacionSeleccionada) {
            notificar("Selecciona una mesa o lugar de barra.", "error");
            return;
        }

        procesando = true;
        renderizarProductos();

        try {
            const venta = await asegurarVentaAbierta();

            await enviarJSON(`${API}/agregar-producto`, {
                id_venta: venta.id_venta,
                id_producto: producto.id_producto,
                cantidad: 1
            });

            await cargarDetallePedido();

            notificar(
                `${producto.nombre} agregado al pedido.`,
                "exito"
            );

        } catch (error) {
            notificar(error.message, "error");
        } finally {
            procesando = false;
            renderizarProductos();
        }
    }

    /* ==========================================
       CONSULTAR PEDIDO GUARDADO
    ========================================== */

    async function cargarDetallePedido() {
        if (!ventaActual) {
            detallePedido = [];
            renderizarPedido();
            return;
        }

        const datos = await consultar(
            `${API}/pedido/${ventaActual.id_venta}`
        );

        ventaActual = {
            ...ventaActual,
            ...datos.venta
        };

        detallePedido = datos.productos || [];

        renderizarPedido();
    }

    /* ==========================================
       MOSTRAR CARRITO
    ========================================== */

    function renderizarPedido() {
        if (!detallePedido.length) {
            elementos.pedido.innerHTML = `
                <div class="pedido-vacio">
                    <i class="bi bi-basket3"></i>
                    <h3>Sin productos</h3>
                    <p>Agrega productos para comenzar el pedido.</p>
                </div>
            `;

            elementos.total.textContent = dinero(0);
            elementos.enviar.disabled = true;
            return;
        }

        elementos.pedido.innerHTML = detallePedido.map(detalle => `
            <div class="pedido-item">

                <div class="pedido-item-info">
                    <strong>${escaparHTML(detalle.nombre)}</strong>

                    <small>
                        ${dinero(detalle.precio_unitario)} c/u
                    </small>

                    <small>
                        Subtotal:
                        ${dinero(detalle.subtotal)}
                    </small>
                </div>

                <div class="pedido-item-controles">

                    <button
                        type="button"
                        data-accion="menos"
                        data-id-producto="${Number(detalle.id_producto)}"
                        aria-label="Disminuir cantidad"
                    >−</button>

                    <span>${Number(detalle.cantidad)}</span>

                    <button
                        type="button"
                        data-accion="mas"
                        data-id-producto="${Number(detalle.id_producto)}"
                        aria-label="Aumentar cantidad"
                    >+</button>

                    <button
                        type="button"
                        class="btn-eliminar-producto"
                        data-accion="eliminar"
                        data-id-producto="${Number(detalle.id_producto)}"
                        aria-label="Eliminar producto"
                    >
                        <i class="bi bi-trash"></i>
                    </button>

                </div>
            </div>
        `).join("");

        const total = detallePedido.reduce(
            (suma, detalle) => suma + Number(detalle.subtotal || 0),
            0
        );

        elementos.total.textContent = dinero(total);
        elementos.enviar.disabled = false;
    }

    /* ==========================================
       CAMBIAR CANTIDADES O ELIMINAR
    ========================================== */

    async function actualizarCantidad(idProducto, cantidad) {
        if (!ventaActual || procesando) return;

        procesando = true;

        try {
            await enviarJSON(`${API}/actualizar-producto`, {
                id_venta: ventaActual.id_venta,
                id_producto: idProducto,
                cantidad: cantidad
            });

            await cargarDetallePedido();

        } catch (error) {
            notificar(error.message, "error");
        } finally {
            procesando = false;
        }
    }

    /* ==========================================
       GUARDAR NOMBRE DEL CLIENTE
    ========================================== */

    async function guardarCliente() {
        if (!ventaActual) {
            throw new Error("Agrega al menos un producto al pedido.");
        }

        const nombre = elementos.cliente.value.trim();

        await enviarJSON(`${API}/cliente`, {
            id_venta: ventaActual.id_venta,
            nombre_cliente: nombre
        });
    }

    /* ==========================================
       ENVIAR PEDIDO AL CAJERO
    ========================================== */

    async function enviarPedido() {
        if (procesando) return;

        if (!ubicacionSeleccionada || !ventaActual) {
            notificar("Primero selecciona una ubicación y agrega productos.", "error");
            return;
        }

        if (!detallePedido.length) {
            notificar("No puedes enviar un pedido vacío.", "error");
            return;
        }

        const confirmar = confirm(
            "¿Deseas enviar este pedido? " +
            "La cuenta quedará abierta para que el Cajero pueda cobrarla."
        );

        if (!confirmar) return;

        procesando = true;
        elementos.enviar.disabled = true;

        try {
            await guardarCliente();

            // Confirmar que el pedido sigue guardado en MySQL.
            await cargarDetallePedido();

            notificar(
                `Pedido ${ventaActual.folio} registrado. ` +
                "Ya está disponible en las cuentas abiertas del Cajero.",
                "exito"
            );

            // La cuenta sigue abierta. No se crea otra venta.
            // El Cajero la verá al actualizar sus cuentas.
            await cargarMesas();

        } catch (error) {
            notificar(error.message, "error");
        } finally {
            procesando = false;
            elementos.enviar.disabled = detallePedido.length === 0;
        }
    }

    /* ==========================================
       EVENTOS
    ========================================== */

    elementos.mesas.addEventListener("click", evento => {
        const boton = evento.target.closest("[data-id-mesa]");

        if (!boton || boton.disabled) return;

        seleccionarMesa(Number(boton.dataset.idMesa));
    });

    elementos.productos.addEventListener("click", evento => {
        const boton = evento.target.closest("[data-id-producto]");

        if (!boton) return;

        agregarProducto(Number(boton.dataset.idProducto));
    });

    elementos.categorias.addEventListener("click", evento => {
        const boton = evento.target.closest("[data-categoria]");

        if (!boton) return;

        categoriaActiva = boton.dataset.categoria;

        renderizarCategorias();
        renderizarProductos();
    });

    elementos.buscar.addEventListener("input", evento => {
        textoBusqueda = evento.target.value.trim();
        renderizarProductos();
    });

    elementos.pedido.addEventListener("click", evento => {
        const boton = evento.target.closest("[data-accion]");

        if (!boton) return;

        const idProducto = Number(boton.dataset.idProducto);
        const detalle = detallePedido.find(
            item => Number(item.id_producto) === idProducto
        );

        if (!detalle) return;

        let cantidad = Number(detalle.cantidad);

        if (boton.dataset.accion === "mas") {
            cantidad++;
        } else if (boton.dataset.accion === "menos") {
            cantidad--;
        } else if (boton.dataset.accion === "eliminar") {
            cantidad = 0;
        }

        actualizarCantidad(idProducto, cantidad);
    });

    elementos.enviar.addEventListener("click", enviarPedido);

    /* ==========================================
       INICIAR MODULO
    ========================================== */

    async function iniciar() {
        fechaActual();
        renderizarPedido();

        await Promise.all([
            cargarMesas(),
            cargarProductos()
        ]);
    }

    iniciar();
});
