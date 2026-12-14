
/* =========================================
   LA CANTINA - MODULO MESERO
   Archivo: tomar_pedido.js
========================================= */

document.addEventListener("DOMContentLoaded", () => {

    // =====================================
    // ELEMENTOS DEL HTML
    // =====================================

    const contenedorMesas = document.getElementById("contenedorMesas");
    const contenedorProductos = document.getElementById("contenedorProductos");
    const contenedorCategorias = document.getElementById("contenedorCategorias");
    const contenedorPedido = document.getElementById("contenedorPedido");

    const buscarProducto = document.getElementById("buscarProducto");
    const ubicacionPedido = document.getElementById("ubicacionPedido");
    const totalPedido = document.getElementById("totalPedido");
    const btnEnviarPedido = document.getElementById("btnEnviarPedido");
    const notificacion = document.getElementById("notificacionMesero");

    const totalDisponibles = document.getElementById("totalDisponibles");
    const totalOcupadas = document.getElementById("totalOcupadas");
    const totalBarra = document.getElementById("totalBarra");

    const nombreCliente = document.getElementById("nombreCliente");

    // =====================================
    // VARIABLES
    // =====================================

    let mesas = [];
    let productos = [];
    let categorias = [];

    let mesaSeleccionada = null;
    let idVentaActual = null;

    let categoriaSeleccionada = "todas";
    let textoBusqueda = "";

    let pedidoEnviado = false;
    let guardandoCambios = false;

    const pedido = new Map();

    // =====================================
    // UTILIDADES
    // =====================================

    const formatoMoneda = valor => {
        return new Intl.NumberFormat("es-MX", {
            style: "currency",
            currency: "MXN"
        }).format(Number(valor) || 0);
    };

    const escaparHTML = texto => {
        return String(texto ?? "").replace(/[&<>"']/g, caracter => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[caracter]);
    };

    function mostrarNotificacion(mensaje, error = false) {

        if (!notificacion) return;

        notificacion.textContent = mensaje;

        notificacion.style.borderLeftColor =
            error ? "#e85d5d" : "#D4AF37";

        notificacion.classList.add("mostrar");

        setTimeout(() => {
            notificacion.classList.remove("mostrar");
        }, 3000);
    }

    async function solicitar(url, opciones = {}) {

        const respuesta = await fetch(url, {
            ...opciones,
            credentials: "same-origin",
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
            datos.ok === false ||
            datos.success === false
        ) {
            throw new Error(
                datos.mensaje ||
                datos.message ||
                "Ocurrió un error."
            );
        }

        return datos;
    }

    function obtenerLista(datos, posiblesNombres) {

        if (Array.isArray(datos)) {
            return datos;
        }

        for (const nombre of posiblesNombres) {
            if (Array.isArray(datos[nombre])) {
                return datos[nombre];
            }
        }

        return [];
    }

    function obtenerCategoria(producto) {
        return String(
            producto.categoria ||
            producto.nombre_categoria ||
            ""
        );
    }

    function estaOcupada(mesa) {
        return mesa.disponibilidad === "Ocupada" ||
            mesa.estado_disponibilidad === "Ocupada";
    }

    // =====================================
    // FECHA ACTUAL
    // =====================================

    function cargarFecha() {

        const elemento = document.getElementById("fechaActual");

        if (!elemento) return;

        elemento.textContent = new Date().toLocaleDateString("es-MX", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric"
        });
    }

    // =====================================
    // CARGAR MESAS Y BARRA
    // =====================================

    async function cargarMesas() {

        try {

            contenedorMesas.innerHTML = `
                <div class="mensaje-cargando">
                    Cargando ubicaciones...
                </div>
            `;

            const datos = await solicitar("/mesero/api/mesas");

            mesas = obtenerLista(datos, [
                "mesas",
                "ubicaciones"
            ]);

            renderizarMesas();
            actualizarResumenMesas();

        } catch (error) {

            contenedorMesas.innerHTML = `
                <div class="mensaje-sin-resultados">
                    No fue posible cargar las ubicaciones.
                </div>
            `;

            mostrarNotificacion(error.message, true);
        }
    }

    function renderizarMesas() {

        if (!mesas.length) {

            contenedorMesas.innerHTML = `
                <div class="mensaje-sin-resultados">
                    No hay ubicaciones activas registradas.
                </div>
            `;

            return;
        }

        contenedorMesas.innerHTML = mesas.map(mesa => {

            const ocupada = estaOcupada(mesa);

            const seleccionada = mesaSeleccionada &&
                Number(mesaSeleccionada.id_mesa) ===
                Number(mesa.id_mesa);

            const tipoBarra =
                String(mesa.tipo || "").toLowerCase() === "barra";

            const clase = ocupada
                ? "ocupada"
                : seleccionada
                    ? "seleccionada"
                    : "";

            const icono = tipoBarra
                ? "bi-cup-straw"
                : "bi-grid-3x3-gap";

            const capacidad = mesa.capacidad
                ? `${mesa.capacidad} personas`
                : tipoBarra
                    ? "Lugar de barra"
                    : "Mesa";

            return `
                <button
                    type="button"
                    class="mesa-card ${clase}"
                    data-id="${Number(mesa.id_mesa)}"
                    ${ocupada ? "disabled" : ""}
                >
                    <i class="bi ${icono}"></i>

                    <strong>
                        ${escaparHTML(mesa.nombre_mesa)}
                    </strong>

                    <small>
                        ${escaparHTML(capacidad)}
                    </small>

                    <small>
                        ${ocupada ? "Ocupada" : "Disponible"}
                    </small>
                </button>
            `;

        }).join("");
    }

    function actualizarResumenMesas() {

        const ocupadas = mesas.filter(estaOcupada);

        const disponibles = mesas.filter(mesa =>
            !estaOcupada(mesa)
        );

        const barra = mesas.filter(mesa =>
            String(mesa.tipo || "").toLowerCase() === "barra"
        );

        totalDisponibles.textContent = disponibles.length;
        totalOcupadas.textContent = ocupadas.length;
        totalBarra.textContent = barra.length;
    }

    // =====================================
    // SELECCIONAR MESA Y ABRIR CUENTA
    // =====================================

    contenedorMesas.addEventListener("click", async evento => {

        const tarjeta = evento.target.closest(".mesa-card");

        if (!tarjeta || tarjeta.disabled) return;

        if (idVentaActual) {

            mostrarNotificacion(
                "Ya tienes un pedido abierto. No puedes cambiar de ubicación.",
                true
            );

            return;
        }

        const idMesa = Number(tarjeta.dataset.id);

        const mesa = mesas.find(item =>
            Number(item.id_mesa) === idMesa
        );

        if (!mesa) return;

        tarjeta.disabled = true;

        try {

            const datos = await solicitar(
                "/mesero/api/abrir-pedido",
                {
                    method: "POST",
                    body: JSON.stringify({
                        id_mesa: idMesa
                    })
                }
            );

            const venta = datos.id_venta ??
                datos.venta?.id_venta ??
                datos.idVenta;

            if (!venta) {
                throw new Error(
                    "No se recibió el identificador de la cuenta."
                );
            }

            idVentaActual = Number(venta);
            mesaSeleccionada = mesa;

            ubicacionPedido.textContent = mesa.nombre_mesa;

            pedido.clear();
            pedidoEnviado = false;

            actualizarResumenPedido();
            renderizarMesas();

            mostrarNotificacion(
                `Cuenta abierta en ${mesa.nombre_mesa}.`
            );

            await cargarMesas();

        } catch (error) {

            tarjeta.disabled = false;

            mostrarNotificacion(error.message, true);
        }
    });

    // =====================================
    // CARGAR PRODUCTOS
    // =====================================

    async function cargarProductos() {

        try {

            contenedorProductos.innerHTML = `
                <div class="mensaje-cargando">
                    Cargando productos...
                </div>
            `;

            const datos = await solicitar(
                "/mesero/api/productos"
            );

            productos = obtenerLista(datos, ["productos"]);
            categorias = obtenerLista(datos, ["categorias"]);

            renderizarCategorias();
            renderizarProductos();

        } catch (error) {

            contenedorProductos.innerHTML = `
                <div class="mensaje-sin-resultados">
                    No fue posible cargar los productos.
                </div>
            `;

            mostrarNotificacion(error.message, true);
        }
    }

    // =====================================
    // CATEGORIAS
    // =====================================

    function renderizarCategorias() {

        const nombres = categorias.map(categoria => {

            return typeof categoria === "string"
                ? categoria
                : categoria.nombre;

        }).filter(Boolean);

        const categoriasUnicas = [...new Set(nombres)];

        contenedorCategorias.innerHTML = `
            <button
                class="categoria-btn ${
                    categoriaSeleccionada === "todas"
                        ? "activa"
                        : ""
                }"
                data-categoria="todas"
                type="button"
            >
                Todos
            </button>

            ${categoriasUnicas.map(nombre => `
                <button
                    class="categoria-btn ${
                        categoriaSeleccionada === nombre
                            ? "activa"
                            : ""
                    }"
                    data-categoria="${escaparHTML(nombre)}"
                    type="button"
                >
                    ${escaparHTML(nombre)}
                </button>
            `).join("")}
        `;
    }

    contenedorCategorias.addEventListener("click", evento => {

        const boton = evento.target.closest(".categoria-btn");

        if (!boton) return;

        categoriaSeleccionada = boton.dataset.categoria;

        renderizarCategorias();
        renderizarProductos();
    });

    // =====================================
    // MOSTRAR PRODUCTOS
    // =====================================

    function renderizarProductos() {

        const filtrados = productos.filter(producto => {

            const nombre = String(
                producto.nombre || ""
            ).toLowerCase();

            const categoria = obtenerCategoria(producto);

            const coincideBusqueda = nombre.includes(
                textoBusqueda.toLowerCase()
            );

            const coincideCategoria =
                categoriaSeleccionada === "todas" ||
                categoria === categoriaSeleccionada;

            return coincideBusqueda && coincideCategoria;
        });

        if (!filtrados.length) {

            contenedorProductos.innerHTML = `
                <div class="mensaje-sin-resultados">
                    No se encontraron productos.
                </div>
            `;

            return;
        }

        contenedorProductos.innerHTML = filtrados.map(producto => {

            const imagen = producto.imagen
                ? `/static/img/${encodeURIComponent(producto.imagen)}`
                : "";

            return `
                <article class="producto-card">

                    <div class="producto-imagen">

                        ${imagen
                            ? `
                                <img
                                    src="${imagen}"
                                    alt="${escaparHTML(producto.nombre)}"
                                    onerror="this.style.display='none'"
                                >
                            `
                            : `
                                <i class="bi bi-cup-straw"></i>
                            `
                        }

                    </div>

                    <h3>
                        ${escaparHTML(producto.nombre)}
                    </h3>

                    <span class="producto-categoria">
                        ${escaparHTML(
                            obtenerCategoria(producto) || "Producto"
                        )}
                    </span>

                    <span class="producto-precio">
                        ${formatoMoneda(producto.precio_venta)}
                    </span>

                    <button
                        type="button"
                        class="btn-agregar-producto"
                        data-id="${Number(producto.id_producto)}"
                    >
                        <i class="bi bi-plus-lg"></i>
                        Agregar
                    </button>

                </article>
            `;

        }).join("");
    }

    buscarProducto.addEventListener("input", () => {

        textoBusqueda = buscarProducto.value.trim();

        renderizarProductos();
    });

    // =====================================
    // AGREGAR PRODUCTO AL PEDIDO
    // =====================================

    async function agregarProducto(idProducto, cantidad = 1) {

        if (!idVentaActual) {

            mostrarNotificacion(
                "Primero selecciona una mesa o lugar de barra.",
                true
            );

            return false;
        }

        if (pedidoEnviado || guardandoCambios) {
            return false;
        }

        const producto = pedido.get(idProducto) ||
            productos.find(item =>
                Number(item.id_producto) === Number(idProducto)
            );

        if (!producto) return false;

        guardandoCambios = true;

        try {

            await solicitar(
                "/mesero/api/agregar-producto",
                {
                    method: "POST",
                    body: JSON.stringify({
                        id_venta: idVentaActual,
                        id_producto: idProducto,
                        cantidad: cantidad
                    })
                }
            );

            const existente = pedido.get(idProducto);

            if (existente) {

                existente.cantidad += cantidad;

            } else {

                pedido.set(idProducto, {
                    id_producto: idProducto,
                    nombre: producto.nombre,
                    precio: Number(producto.precio_venta),
                    cantidad: cantidad
                });
            }

            actualizarResumenPedido();

            mostrarNotificacion(
                `${producto.nombre} agregado al pedido.`
            );

            return true;

        } catch (error) {

            mostrarNotificacion(error.message, true);

            return false;

        } finally {

            guardandoCambios = false;
        }
    }

    contenedorProductos.addEventListener("click", async evento => {

        const boton = evento.target.closest(".btn-agregar-producto");

        if (!boton) return;

        boton.disabled = true;

        await agregarProducto(
            Number(boton.dataset.id),
            1
        );

        boton.disabled = false;
    });

    // =====================================
    // ACTUALIZAR CARRITO VISUAL
    // =====================================

    function actualizarResumenPedido() {

        let total = 0;

        if (pedido.size === 0) {

            contenedorPedido.innerHTML = `
                <div class="pedido-vacio">
                    <i class="bi bi-basket3"></i>
                    <h3>Sin productos</h3>
                    <p>Agrega productos para comenzar el pedido.</p>
                </div>
            `;

        } else {

            contenedorPedido.innerHTML = [...pedido.values()]
                .map(producto => {

                    const subtotal =
                        producto.precio * producto.cantidad;

                    total += subtotal;

                    return `
                        <div class="pedido-item">

                            <div class="pedido-item-info">

                                <strong>
                                    ${escaparHTML(producto.nombre)}
                                </strong>

                                <small>
                                    ${formatoMoneda(producto.precio)} c/u
                                </small>

                                <small>
                                    Subtotal: ${formatoMoneda(subtotal)}
                                </small>

                            </div>

                            <div class="pedido-item-controles">

                                <button
                                    type="button"
                                    class="btn-restar-unidad"
                                    data-id="${producto.id_producto}"
                                    title="Restar unidad"
                                >
                                    -
                                </button>

                                <span>${producto.cantidad}</span>

                                <button
                                    type="button"
                                    class="btn-sumar-unidad"
                                    data-id="${producto.id_producto}"
                                    title="Agregar unidad"
                                >
                                    +
                                </button>

                                <button
                                    type="button"
                                    class="btn-eliminar-producto"
                                    data-id="${producto.id_producto}"
                                    title="Eliminar producto"
                                >
                                    <i class="bi bi-trash"></i>
                                </button>

                            </div>

                        </div>
                    `;
                }).join("");
        }

        totalPedido.textContent = formatoMoneda(total);

        btnEnviarPedido.disabled = !(
            idVentaActual &&
            pedido.size > 0 &&
            !pedidoEnviado &&
            !guardandoCambios
        );
    }

    // =====================================
    // MODIFICAR CANTIDAD Y ELIMINAR
    // =====================================

    async function actualizarCantidad(idProducto, nuevaCantidad) {

        const producto = pedido.get(idProducto);

        if (!producto || !idVentaActual) return;

        if (pedidoEnviado || guardandoCambios) return;

        if (nuevaCantidad < 0) return;

        guardandoCambios = true;
        actualizarResumenPedido();

        try {

            await solicitar(
                "/mesero/api/actualizar-producto",
                {
                    method: "POST",
                    body: JSON.stringify({
                        id_venta: idVentaActual,
                        id_producto: idProducto,
                        cantidad: nuevaCantidad
                    })
                }
            );

            if (nuevaCantidad === 0) {

                pedido.delete(idProducto);

                mostrarNotificacion(
                    "Producto eliminado del pedido."
                );

            } else {

                producto.cantidad = nuevaCantidad;

                mostrarNotificacion(
                    "Cantidad actualizada correctamente."
                );
            }

        } catch (error) {

            mostrarNotificacion(error.message, true);

        } finally {

            guardandoCambios = false;
            actualizarResumenPedido();
        }
    }

    contenedorPedido.addEventListener("click", async evento => {

        const boton = evento.target.closest("button");

        if (!boton) return;

        const idProducto = Number(boton.dataset.id);

        const producto = pedido.get(idProducto);

        if (!producto) return;

        if (boton.classList.contains("btn-sumar-unidad")) {

            await actualizarCantidad(
                idProducto,
                producto.cantidad + 1
            );

        } else if (
            boton.classList.contains("btn-restar-unidad")
        ) {

            await actualizarCantidad(
                idProducto,
                producto.cantidad - 1
            );

        } else if (
            boton.classList.contains("btn-eliminar-producto")
        ) {

            await actualizarCantidad(idProducto, 0);
        }
    });

    // =====================================
    // GUARDAR NOMBRE DEL CLIENTE
    // =====================================

    async function guardarNombreCliente() {

        if (!idVentaActual) return true;

        const nombre = nombreCliente.value.trim();

        try {

            await solicitar("/mesero/api/cliente", {
                method: "POST",
                body: JSON.stringify({
                    id_venta: idVentaActual,
                    nombre_cliente: nombre
                })
            });

            return true;

        } catch (error) {

            mostrarNotificacion(error.message, true);

            return false;
        }
    }

    // =====================================
    // ENVIAR PEDIDO
    // =====================================

    btnEnviarPedido.addEventListener("click", async () => {

        if (!idVentaActual || pedido.size === 0) {

            mostrarNotificacion(
                "Agrega al menos un producto antes de enviar.",
                true
            );

            return;
        }

        if (guardandoCambios || pedidoEnviado) return;

        btnEnviarPedido.disabled = true;

        btnEnviarPedido.innerHTML = `
            <i class="bi bi-arrow-repeat"></i>
            Guardando...
        `;

        const clienteGuardado = await guardarNombreCliente();

        if (!clienteGuardado) {

            btnEnviarPedido.innerHTML = `
                <i class="bi bi-send"></i>
                Enviar pedido
            `;

            actualizarResumenPedido();

            return;
        }

        pedidoEnviado = true;

        btnEnviarPedido.innerHTML = `
            <i class="bi bi-check-circle"></i>
            Pedido registrado
        `;

        mostrarNotificacion(
            "Pedido registrado. La cuenta permanece abierta para el Cajero."
        );

        actualizarResumenPedido();
    });

    // =====================================
    // INICIALIZAR
    // =====================================

    cargarFecha();
    cargarMesas();
    cargarProductos();

});
