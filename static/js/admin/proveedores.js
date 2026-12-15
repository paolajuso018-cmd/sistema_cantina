
/* ==========================================
   LA CANTINA - PROVEEDORES
   JavaScript conectado con Flask
========================================== */

document.addEventListener("DOMContentLoaded", () => {

    // ======================================
    // ELEMENTOS Y VARIABLES
    // ======================================

    const $ = id => document.getElementById(id);

    const API_PROVEEDORES = "/admin/api/proveedores";
    const API_INSUMOS = "/admin/api/proveedores/insumos";

    let proveedores = [];
    let catalogoInsumos = [];
    let proveedorSeleccionado = null;

    const modal = $("modalProveedor");
    const formulario = $("formProveedor");
    const tabla = $("tablaProveedores");

    let busquedaTimer = null;

    // ======================================
    // UTILIDADES
    // ======================================

    function escaparHTML(valor) {
        return String(valor ?? "").replace(/[&<>"']/g, c => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[c]);
    }

    function moneda(valor) {
        return Number(valor || 0).toLocaleString("es-MX", {
            style: "currency",
            currency: "MXN"
        });
    }

    function numero(valor) {
        return Number(valor || 0).toLocaleString("es-MX");
    }

    function mensaje(texto, tipo = "info") {

        if (typeof Swal !== "undefined") {
            return Swal.fire({
                title: tipo === "error" ? "Error" : "La Cantina",
                text: texto,
                icon: tipo,
                confirmButtonColor: "#790c1a",
                background: "#fffaf1",
                color: "#690d17"
            });
        }

        alert(texto);
    }

    async function confirmar(texto) {

        if (typeof Swal !== "undefined") {

            const resultado = await Swal.fire({
                title: "¿Estás seguro?",
                text: texto,
                icon: "warning",
                showCancelButton: true,
                confirmButtonText: "Sí, continuar",
                cancelButtonText: "Cancelar",
                confirmButtonColor: "#790c1a",
                cancelButtonColor: "#777",
                background: "#fffaf1",
                color: "#690d17"
            });

            return resultado.isConfirmed;
        }

        return window.confirm(texto);
    }

    function mostrarCarga(visible) {
        let carga = $("provCargando");

        if (carga) {
            carga.classList.toggle("visible", visible);
        }
    }

    function mostrarToast(texto) {

        let toast = $("provToast");

        if (!toast) {
            mensaje(texto);
            return;
        }

        toast.textContent = texto;
        toast.classList.add("visible");

        clearTimeout(mostrarToast.timer);

        mostrarToast.timer = setTimeout(() => {
            toast.classList.remove("visible");
        }, 3500);
    }

    async function peticion(url, opciones = {}) {

        const headers = {
            "Accept": "application/json",
            ...(opciones.body ? {
                "Content-Type": "application/json"
            } : {}),
            ...(opciones.headers || {})
        };

        const csrf = document.querySelector(
            'meta[name="csrf-token"]'
        )?.content;

        if (csrf) {
            headers["X-CSRFToken"] = csrf;
        }

        const respuesta = await fetch(url, {
            credentials: "same-origin",
            ...opciones,
            headers
        });

        const texto = await respuesta.text();

        let resultado;

        try {
            resultado = texto ? JSON.parse(texto) : {};
        } catch {
            throw new Error(
                "El servidor no devolvió una respuesta válida."
            );
        }

        if (!respuesta.ok || resultado.ok === false) {
            throw new Error(
                resultado.mensaje ||
                "No fue posible completar la operación."
            );
        }

        return resultado;
    }

    // ======================================
    // INDICADORES
    // ======================================

    function actualizarIndicadores(datos) {

        const tarjetas = document.querySelectorAll(
            ".indicador-card"
        );

        const valores = [
            numero(datos.total_proveedores),
            numero(datos.total_compras),
            moneda(datos.gasto_total),
            numero(datos.proveedores_inactivos)
        ];

        tarjetas.forEach((tarjeta, indice) => {

            const elemento = tarjeta.querySelector("h2");

            if (elemento && valores[indice] !== undefined) {
                elemento.textContent = valores[indice];
            }

        });
    }

    // ======================================
    // CATÁLOGO DE INSUMOS
    // ======================================

    async function cargarInsumos() {

        const resultado = await peticion(API_INSUMOS);

        catalogoInsumos = resultado.insumos || [];

        renderizarInsumos();
    }

    function renderizarInsumos(seleccionados = []) {

        const contenedor = $("listaInsumos");

        if (!contenedor) return;

        const seleccion = new Set(
            seleccionados.map(Number)
        );

        if (!catalogoInsumos.length) {

            contenedor.innerHTML = `
                <p class="tabla-vacia">
                    No hay insumos registrados en almacén.
                </p>
            `;

            return;
        }

        contenedor.innerHTML = catalogoInsumos.map(insumo => `
            <label class="insumo-opcion">

                <input
                    type="checkbox"
                    name="insumos"
                    value="${Number(insumo.id)}"
                    ${seleccion.has(Number(insumo.id)) ? "checked" : ""}
                >

                <span>${escaparHTML(insumo.nombre)}</span>

            </label>
        `).join("");

    }

    function obtenerInsumosSeleccionados() {

        return [
            ...formulario.querySelectorAll(
                'input[name="insumos"]:checked'
            )
        ].map(input => Number(input.value));

    }

    // Máximo dos insumos por proveedor.
    $("listaInsumos").addEventListener("change", evento => {

        if (!evento.target.matches('input[name="insumos"]')) {
            return;
        }

        const seleccionados = obtenerInsumosSeleccionados();

        if (seleccionados.length > 2) {

            evento.target.checked = false;

            mostrarToast(
                "Solo puedes asignar dos insumos por proveedor."
            );

        }

    });

    // ======================================
    // CARGAR PROVEEDORES
    // ======================================

    async function cargarProveedores() {

        mostrarCarga(true);

        try {

            const resultado = await peticion(
                API_PROVEEDORES
            );

            proveedores = resultado.proveedores || [];

            actualizarIndicadores(
                resultado.indicadores || {}
            );

            renderizarProveedores();
            renderizarDesempeno();

            if (proveedorSeleccionado) {

                const existe = proveedores.some(
                    p => Number(p.id) === Number(proveedorSeleccionado.id)
                );

                if (existe) {

                    await consultarProveedor(
                        proveedorSeleccionado.id
                    );

                } else {

                    proveedorSeleccionado = null;
                    mostrarDetalleVacio();

                }

            } else if (proveedores.length) {

                await consultarProveedor(proveedores[0].id);

            } else {

                mostrarDetalleVacio();

            }

        } catch (error) {

            console.error("Error al cargar proveedores:", error);

            tabla.innerHTML = `
                <tr>
                    <td colspan="5" class="tabla-vacia">
                        No fue posible cargar los proveedores.
                    </td>
                </tr>
            `;

            mostrarToast(error.message);

        } finally {

            mostrarCarga(false);

        }

    }

    // ======================================
    // TABLA DE PROVEEDORES
    // ======================================

    function renderizarProveedores() {

        if (!proveedores.length) {

            tabla.innerHTML = `
                <tr>
                    <td colspan="5" class="tabla-vacia">
                        <i class="fas fa-truck"></i>
                        <p>No hay proveedores registrados.</p>
                    </td>
                </tr>
            `;

            return;
        }

        tabla.innerHTML = proveedores.map(p => {

            const seleccionado =
                proveedorSeleccionado &&
                Number(proveedorSeleccionado.id) === Number(p.id);

            return `
                <tr
                    class="fila-proveedor ${seleccionado ? "seleccionado" : ""}"
                    data-id="${Number(p.id)}"
                >

                    <td>
                        <div class="proveedor-nombre">
                            <div class="proveedor-avatar">
                                <i class="fas fa-building"></i>
                            </div>

                            <strong>${escaparHTML(p.nombre)}</strong>
                        </div>
                    </td>

                    <td>
                        ${escaparHTML(p.telefono || "Sin teléfono")}
                    </td>

                    <td>
                        ${escaparHTML(p.correo || "Sin correo")}
                    </td>

                    <td>
                        <span class="estado-badge
                            ${p.estado === "Activo" ? "activo" : "inactivo"}">
                            ${escaparHTML(p.estado)}
                        </span>
                    </td>

                    <td>
                        <div class="acciones-tabla">

                            <button
                                type="button"
                                class="btn-icono btn-ver"
                                data-id="${Number(p.id)}"
                                title="Consultar"
                            >
                                <i class="fas fa-eye"></i>
                            </button>

                            <button
                                type="button"
                                class="btn-icono btn-editar"
                                data-id="${Number(p.id)}"
                                title="Editar"
                            >
                                <i class="fas fa-edit"></i>
                            </button>

                            <button
                                type="button"
                                class="btn-icono btn-estado"
                                data-id="${Number(p.id)}"
                                data-estado="${escaparHTML(p.estado)}"
                                title="Cambiar estado"
                            >
                                <i class="fas fa-power-off"></i>
                            </button>

                        </div>
                    </td>

                </tr>
            `;

        }).join("");

    }

    // ======================================
    // CONSULTAR DETALLE
    // ======================================

    async function consultarProveedor(id) {

        try {

            const resultado = await peticion(
                `${API_PROVEEDORES}/${id}`
            );

            proveedorSeleccionado = resultado.proveedor;

            mostrarDetalle(
                resultado.proveedor,
                resultado.insumos || []
            );

            renderizarHistorial(
                resultado.historial || [],
                resultado.proveedor.nombre
            );

            renderizarProveedores();

        } catch (error) {

            console.error(error);
            mostrarToast(error.message);

        }

    }

    // ======================================
    // MOSTRAR DETALLE
    // ======================================

    function mostrarDetalle(proveedor, insumos) {

        $("detalleVacio").style.display = "none";
        $("detalleProveedor").style.display = "block";

        $("detalleNombre").textContent =
            proveedor.nombre || "Sin nombre";

        $("detalleTelefono").textContent =
            proveedor.telefono || "Sin teléfono";

        $("detalleCorreo").textContent =
            proveedor.correo || "Sin correo";

        $("detalleDireccion").textContent =
            proveedor.direccion || "Sin dirección";

        const estado = $("detalleEstado");

        estado.textContent = proveedor.estado;

        estado.className =
            "estado-badge " +
            (proveedor.estado === "Activo" ? "activo" : "inactivo");

        const contenedor = $("detalleInsumos");

        if (insumos.length) {

            contenedor.innerHTML = insumos.map(insumo => `
                <div class="insumo-detalle">
                    <i class="fas fa-box"></i>
                    ${escaparHTML(insumo.nombre)}
                </div>
            `).join("");

        } else {

            contenedor.innerHTML = `
                <p>Este proveedor no tiene insumos asignados.</p>
            `;

        }

    }

    function mostrarDetalleVacio() {

        $("detalleVacio").style.display = "flex";
        $("detalleProveedor").style.display = "none";

        $("detalleInsumos").innerHTML = "";

    }

    // ======================================
    // HISTORIAL DE COMPRAS
    // ======================================

    function renderizarHistorial(compras, nombreProveedor) {

        const cuerpo = document.querySelector(
            "#tab-historial tbody"
        );

        if (!cuerpo) return;

        if (!compras.length) {

            cuerpo.innerHTML = `
                <tr>
                    <td colspan="5" class="tabla-vacia">
                        No hay compras registradas para este proveedor.
                    </td>
                </tr>
            `;

            return;
        }

        cuerpo.innerHTML = compras.map(compra => `
            <tr>
                <td>${escaparHTML(compra.folio)}</td>
                <td>${escaparHTML(nombreProveedor)}</td>
                <td>${escaparHTML(compra.fecha)}</td>
                <td>${moneda(compra.total)}</td>
                <td>${escaparHTML(compra.estado)}</td>
            </tr>
        `).join("");

    }

    // ======================================
    // DESEMPEÑO DE PROVEEDORES
    // ======================================

    function renderizarDesempeno() {

        const cuerpo = document.querySelector(
            "#tab-desempeno tbody"
        );

        if (!cuerpo) return;

        if (!proveedores.length) {

            cuerpo.innerHTML = `
                <tr>
                    <td colspan="4" class="tabla-vacia">
                        No hay información disponible.
                    </td>
                </tr>
            `;

            return;
        }

        cuerpo.innerHTML = proveedores.map(p => `
            <tr>
                <td>${escaparHTML(p.nombre)}</td>
                <td>${numero(p.compras)}</td>
                <td>${moneda(p.gasto)}</td>
                <td>Consulta historial</td>
            </tr>
        `).join("");

    }

    // ======================================
    // BUSCADOR
    // ======================================

    $("buscarProveedor").addEventListener("input", () => {

        clearTimeout(busquedaTimer);

        const busqueda = $("buscarProveedor")
            .value.trim().toLowerCase();

        busquedaTimer = setTimeout(() => {

            const filtrados = proveedores.filter(p => {

                const texto = [
                    p.nombre,
                    p.telefono,
                    p.correo,
                    p.direccion,
                    p.estado
                ].join(" ").toLowerCase();

                return texto.includes(busqueda);

            });

            renderizarTablaFiltrada(filtrados);

        }, 200);

    });

    function renderizarTablaFiltrada(lista) {

        const originales = proveedores;

        proveedores = lista;
        renderizarProveedores();
        proveedores = originales;

    }

    // ======================================
    // EVENTOS DE TABLA
    // ======================================

    tabla.addEventListener("click", evento => {

        const boton = evento.target.closest("button");

        if (boton) {

            const id = Number(boton.dataset.id);

            if (boton.classList.contains("btn-ver")) {
                consultarProveedor(id);
            }

            if (boton.classList.contains("btn-editar")) {
                editarProveedor(id);
            }

            if (boton.classList.contains("btn-estado")) {
                cambiarEstado(id, boton.dataset.estado);
            }

            return;
        }

        const fila = evento.target.closest(".fila-proveedor");

        if (fila) {
            consultarProveedor(Number(fila.dataset.id));
        }

    });

    // ======================================
    // MODAL
    // ======================================

    function abrirModal() {

        modal.classList.add("active");
        document.body.style.overflow = "hidden";

    }

    function cerrarModal() {

        modal.classList.remove("active");
        document.body.style.overflow = "";

        formulario.reset();

        $("idProveedor").value = "";

        $("tituloModal").textContent =
            "Registrar proveedor";

        renderizarInsumos([]);

    }

    $("btnNuevoProveedor").addEventListener("click", () => {

        formulario.reset();

        $("idProveedor").value = "";
        $("estado").value = "Activo";

        $("tituloModal").textContent =
            "Registrar proveedor";

        renderizarInsumos([]);

        abrirModal();

    });

    $("cerrarModal").addEventListener("click", cerrarModal);
    $("cancelarModal").addEventListener("click", cerrarModal);

    modal.addEventListener("click", evento => {

        if (evento.target === modal) {
            cerrarModal();
        }

    });

    document.addEventListener("keydown", evento => {

        if (
            evento.key === "Escape" &&
            modal.classList.contains("active")
        ) {
            cerrarModal();
        }

    });

    // ======================================
    // REGISTRAR PROVEEDOR
    // ======================================

    formulario.addEventListener("submit", async evento => {

        evento.preventDefault();

        const id = $("idProveedor").value;

        const insumos = obtenerInsumosSeleccionados();

        if (insumos.length !== 2) {

            mostrarToast(
                "Debes seleccionar exactamente dos insumos."
            );

            return;

        }

        const datos = {

            nombre: $("nombre").value.trim(),

            telefono: $("telefono").value.trim(),

            correo: $("correo").value.trim(),

            direccion: $("direccion").value.trim(),

            estado: $("estado").value,

            insumos: insumos

        };

        if (!datos.nombre) {
            mostrarToast("El nombre del proveedor es obligatorio.");
            return;
        }

        if (!datos.telefono) {
            mostrarToast("El teléfono es obligatorio.");
            return;
        }

        if (!datos.direccion) {
            mostrarToast("La dirección es obligatoria.");
            return;
        }

        const boton = $("btnGuardarProveedor");

        boton.disabled = true;
        boton.textContent = "Guardando...";

        try {

            const resultado = await peticion(
                id
                    ? `${API_PROVEEDORES}/${id}`
                    : API_PROVEEDORES,
                {
                    method: id ? "PUT" : "POST",
                    body: JSON.stringify(datos)
                }
            );

            cerrarModal();

            proveedorSeleccionado = null;

            await cargarProveedores();

            mostrarToast(
                resultado.mensaje ||
                (id
                    ? "Proveedor actualizado correctamente."
                    : "Proveedor registrado correctamente.")
            );

        } catch (error) {

            mostrarToast(error.message);

        } finally {

            boton.disabled = false;

            boton.innerHTML =
                '<i class="fas fa-save"></i> Guardar proveedor';

        }

    });

    // ======================================
    // EDITAR PROVEEDOR
    // ======================================

    async function editarProveedor(id) {

        try {

            mostrarCarga(true);

            const resultado = await peticion(
                `${API_PROVEEDORES}/${id}`
            );

            const p = resultado.proveedor;

            formulario.reset();

            $("idProveedor").value = p.id;

            $("nombre").value = p.nombre || "";

            $("telefono").value = p.telefono || "";

            $("correo").value = p.correo || "";

            $("direccion").value = p.direccion || "";

            $("estado").value = p.estado || "Activo";

            $("tituloModal").textContent =
                "Editar proveedor";

            const insumosSeleccionados =
                (resultado.insumos || []).map(i => i.id);

            renderizarInsumos(insumosSeleccionados);

            abrirModal();

        } catch (error) {

            mostrarToast(error.message);

        } finally {

            mostrarCarga(false);

        }

    }

    $("btnEditarDetalle").addEventListener("click", () => {

        if (proveedorSeleccionado) {
            editarProveedor(proveedorSeleccionado.id);
        }

    });

    // ======================================
    // CAMBIAR ESTADO
    // ======================================

    async function cambiarEstado(id, estadoActual) {

        const nuevoEstado = estadoActual === "Activo"
            ? "Inactivo"
            : "Activo";

        const aceptado = await confirmar(
            `¿Deseas cambiar el estado del proveedor a ${nuevoEstado}?`
        );

        if (!aceptado) return;

        try {

            mostrarCarga(true);

            const resultado = await peticion(
                `${API_PROVEEDORES}/${id}/estado`,
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        estado: nuevoEstado
                    })
                }
            );

            proveedorSeleccionado = null;

            await cargarProveedores();

            mostrarToast(
                resultado.mensaje ||
                "Estado actualizado correctamente."
            );

        } catch (error) {

            mostrarToast(error.message);

        } finally {

            mostrarCarga(false);

        }

    }

    // ======================================
    // PESTAÑAS
    // ======================================

    document.querySelectorAll(".tab-btn").forEach(boton => {

        boton.addEventListener("click", () => {

            document.querySelectorAll(".tab-btn")
                .forEach(btn => btn.classList.remove("active"));

            document.querySelectorAll(".tab-content")
                .forEach(tab => tab.classList.remove("active"));

            boton.classList.add("active");

            const nombre = boton.dataset.tab;

            $(`tab-${nombre}`).classList.add("active");

        });

    });

    // ======================================
    // INICIALIZACIÓN
    // ======================================

    async function iniciar() {

        try {

            mostrarCarga(true);

            await cargarInsumos();

            await cargarProveedores();

        } catch (error) {

            console.error("ERROR INICIAL PROVEEDORES:", error);

            mostrarToast(error.message);

        } finally {

            mostrarCarga(false);

        }

    }

    iniciar();

});
