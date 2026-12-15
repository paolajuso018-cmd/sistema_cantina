/* =====================================================
   PROVEEDORES Y COMPRAS - LA CANTINA
   Compatible con proveedores.html actualizado
===================================================== */

document.addEventListener("DOMContentLoaded", () => {
    const $ = id => document.getElementById(id);

    const API = {
        proveedores: "/admin/api/proveedores",
        insumos: "/admin/api/proveedores/insumos",
        historial: "/admin/api/proveedores/compras/historial",
        pendientes: "/admin/api/proveedores/compras/pendientes",
        detalleProveedor: id => `/admin/api/proveedores/${id}`,
        estadoProveedor: id => `/admin/api/proveedores/${id}/estado`,
        insumosCompra: id => `/admin/api/proveedores/${id}/insumos-compra`,
        compras: "/admin/api/proveedores/compras",
        detalleCompra: id => `/admin/api/proveedores/compras/${id}`,
        recibirCompra: id => `/admin/api/proveedores/compras/${id}/recibir`,
        cancelarCompra: id => `/admin/api/proveedores/compras/${id}/cancelar`
    };

    let proveedores = [];
    let catalogoInsumos = [];
    let insumosSeleccionados = new Set();
    let insumosCompra = [];
    let detallesCompra = [];
    let compraActualId = null;
    let proveedorSeleccionado = null;
    let toastTimer = null;

    const moneda = valor => Number(valor || 0).toLocaleString("es-MX", {
        style: "currency",
        currency: "MXN"
    });

    const escapar = valor => String(valor ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[c]);

    function toast(mensaje) {
        const elemento = $("toastProveedores");

        if (!elemento) {
            alert(mensaje);
            return;
        }

        elemento.textContent = mensaje;
        elemento.classList.add("visible");

        clearTimeout(toastTimer);

        toastTimer = setTimeout(() => {
            elemento.classList.remove("visible");
        }, 3500);
    }

    async function peticion(url, opciones = {}) {
        const respuesta = await fetch(url, {
            credentials: "same-origin",
            ...opciones,
            headers: {
                "Accept": "application/json",
                ...(opciones.body ? {"Content-Type": "application/json"} : {}),
                ...(opciones.headers || {})
            }
        });

        let resultado;

        try {
            resultado = await respuesta.json();
        } catch {
            throw new Error("El servidor devolvió una respuesta no válida.");
        }

        if (!respuesta.ok || !resultado.ok) {
            throw new Error(
                resultado.mensaje || "No fue posible completar la operación."
            );
        }

        return resultado;
    }

    function abrirModal(id) {
        $(id).classList.add("visible");
    }

    function cerrarModal(id) {
        $(id).classList.remove("visible");
    }

    function fechaHoy() {
        const ahora = new Date();
        const local = new Date(
            ahora.getTime() - ahora.getTimezoneOffset() * 60000
        );

        return local.toISOString().slice(0, 10);
    }

    // =====================================
    // CARGAR CATÁLOGO DE INSUMOS
    // =====================================

    async function cargarCatalogoInsumos() {
        const r = await peticion(API.insumos);

        catalogoInsumos = r.insumos || [];

        renderizarSelectorInsumos();
    }

    // =====================================
    // CARGAR PROVEEDORES
    // =====================================

    async function cargarProveedores() {
        const buscar = $("buscarProveedor").value.trim();

        const r = await peticion(
            `${API.proveedores}?buscar=${encodeURIComponent(buscar)}`
        );

        proveedores = r.proveedores || [];

        $("totalProveedores").textContent =
            Number(r.indicadores.total_proveedores || 0);

        $("totalCompras").textContent =
            Number(r.indicadores.total_compras || 0);

        $("gastoProveedores").textContent =
            moneda(r.indicadores.gasto_total);

        $("proveedoresInactivos").textContent =
            Number(r.indicadores.proveedores_inactivos || 0);

        renderizarProveedores();
        renderizarDesempeno();

        if (proveedorSeleccionado) {
            const existe = proveedores.find(
                p => Number(p.id) === Number(proveedorSeleccionado.id)
            );

            if (existe) {
                await seleccionarProveedor(existe.id);
            } else {
                proveedorSeleccionado = null;
                mostrarDetalleVacio();
            }

        } else if (proveedores.length) {
            await seleccionarProveedor(proveedores[0].id);

        } else {
            mostrarDetalleVacio();
        }

        actualizarSelectProveedoresCompra();
    }

    // =====================================
    // TABLA DE PROVEEDORES
    // =====================================

    function renderizarProveedores() {
        const tbody = $("tablaProveedores");

        if (!proveedores.length) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="5" class="tabla-vacia">
                        No hay proveedores registrados.
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = proveedores.map(p => `
            <tr
                data-id="${Number(p.id)}"
                class="${
                    proveedorSeleccionado &&
                    Number(proveedorSeleccionado.id) === Number(p.id)
                    ? "seleccionado"
                    : ""
                }"
            >
                <td>
                    <div class="proveedor-nombre">
                        <div class="proveedor-avatar">
                            <i class="fas fa-building"></i>
                        </div>
                        <strong>${escapar(p.nombre)}</strong>
                    </div>
                </td>

                <td>${escapar(p.telefono || "Sin teléfono")}</td>

                <td>${escapar(p.correo || "Sin correo")}</td>

                <td>
                    <span class="estado-badge ${
                        p.estado === "Activo" ? "activo" : "inactivo"
                    }">
                        ${escapar(p.estado)}
                    </span>
                </td>

                <td>
                    <button type="button"
                            data-accion="ver"
                            data-id="${p.id}"
                            title="Ver">
                        <i class="fas fa-eye"></i>
                    </button>

                    <button type="button"
                            data-accion="editar"
                            data-id="${p.id}"
                            title="Editar">
                        <i class="fas fa-edit"></i>
                    </button>

                    <button type="button"
                            data-accion="estado"
                            data-id="${p.id}"
                            title="Cambiar estado">
                        <i class="fas fa-toggle-${
                            p.estado === "Activo" ? "on" : "off"
                        }"></i>
                    </button>
                </td>
            </tr>
        `).join("");
    }

    // =====================================
    // DETALLE DEL PROVEEDOR
    // =====================================

    async function seleccionarProveedor(id) {
        const r = await peticion(API.detalleProveedor(id));

        proveedorSeleccionado = r.proveedor;

        $("detalleVacio").style.display = "none";
        $("detalleProveedor").style.display = "block";

        $("detalleNombre").textContent = r.proveedor.nombre;

        $("detalleTelefono").textContent =
            r.proveedor.telefono || "No registrado";

        $("detalleCorreo").textContent =
            r.proveedor.correo || "No registrado";

        $("detalleDireccion").textContent =
            r.proveedor.direccion || "No registrada";

        $("detalleEstado").textContent = r.proveedor.estado;

        $("detalleEstado").className =
            `estado-badge ${
                r.proveedor.estado === "Activo" ? "activo" : "inactivo"
            }`;

        $("detalleInsumos").innerHTML = (r.insumos || []).length
            ? r.insumos.map(i => `
                <span class="insumo-chip">${escapar(i.nombre)}</span>
            `).join("")
            : "<p>Este proveedor no tiene insumos asignados.</p>";

        renderizarProveedores();
    }

    function mostrarDetalleVacio() {
        $("detalleVacio").style.display = "block";
        $("detalleProveedor").style.display = "none";
    }

    // =====================================
    // DESEMPEÑO DE PROVEEDORES
    // =====================================

    function renderizarDesempeno() {
        if (!proveedores.length) {
            $("tablaDesempeno").innerHTML = `
                <tr>
                    <td colspan="4" class="tabla-vacia">
                        No hay información disponible.
                    </td>
                </tr>
            `;
            return;
        }

        $("tablaDesempeno").innerHTML = [...proveedores]
            .sort((a, b) => Number(b.gasto) - Number(a.gasto))
            .map(p => `
                <tr>
                    <td>${escapar(p.nombre)}</td>
                    <td>${Number(p.compras || 0)}</td>
                    <td>${moneda(p.gasto)}</td>
                    <td>${Number(p.total_insumos || 0)}</td>
                </tr>
            `).join("");
    }

    // =====================================
    // SELECTOR DE INSUMOS DEL PROVEEDOR
    // =====================================

    function renderizarSelectorInsumos(seleccionados = null) {
        if (seleccionados !== null) {
            insumosSeleccionados = new Set(
                seleccionados.map(Number)
            );
        }

        const contenedor = $("listaInsumos");

        if (!catalogoInsumos.length) {
            contenedor.innerHTML =
                "<p>No hay insumos registrados en el almacén.</p>";
            return;
        }

        contenedor.innerHTML = catalogoInsumos.map(i => `
            <label class="prov-insumo-opcion">
                <input
                    type="checkbox"
                    name="insumosProveedor"
                    value="${Number(i.id)}"
                    ${
                        insumosSeleccionados.has(Number(i.id))
                        ? "checked"
                        : ""
                    }
                >
                <span>${escapar(i.nombre)}</span>
            </label>
        `).join("");
    }

    function actualizarSeleccionInsumos(evento) {
        const cb = evento.target.closest(
            'input[name="insumosProveedor"]'
        );

        if (!cb) return;

        const id = Number(cb.value);

        if (cb.checked) {
            if (insumosSeleccionados.size >= 2) {
                cb.checked = false;

                toast(
                    "Cada proveedor puede tener como máximo dos insumos asignados."
                );

                return;
            }

            insumosSeleccionados.add(id);

        } else {
            insumosSeleccionados.delete(id);
        }
    }

    // =====================================
    // NUEVO PROVEEDOR
    // =====================================

    function nuevoProveedor() {
        $("formProveedor").reset();
        $("idProveedor").value = "";
        $("tituloModal").textContent = "Registrar proveedor";

        renderizarSelectorInsumos([]);

        abrirModal("modalProveedor");
    }

    // =====================================
    // EDITAR PROVEEDOR
    // =====================================

    async function editarProveedor(id) {
        try {
            const r = await peticion(API.detalleProveedor(id));
            const p = r.proveedor;

            $("idProveedor").value = p.id;
            $("nombre").value = p.nombre || "";
            $("telefono").value = p.telefono || "";
            $("correo").value = p.correo || "";
            $("direccion").value = p.direccion || "";
            $("estado").value = p.estado || "Activo";

            $("tituloModal").textContent = "Editar proveedor";

            renderizarSelectorInsumos(
                (r.insumos || []).map(i => i.id)
            );

            abrirModal("modalProveedor");

        } catch (e) {
            toast(e.message);
        }
    }

    // =====================================
    // GUARDAR PROVEEDOR
    // =====================================

    async function guardarProveedor(evento) {
        evento.preventDefault();

        const ids = [...insumosSeleccionados];

        if (ids.length !== 2) {
            toast("Selecciona exactamente dos insumos para el proveedor.");
            return;
        }

        const id = $("idProveedor").value;

        const datos = {
            nombre: $("nombre").value.trim(),
            telefono: $("telefono").value.trim(),
            correo: $("correo").value.trim(),
            direccion: $("direccion").value.trim(),
            estado: $("estado").value,
            insumos: ids
        };

        try {
            $("btnGuardarProveedor").disabled = true;

            if (id) {
                await peticion(API.detalleProveedor(id), {
                    method: "PUT",
                    body: JSON.stringify(datos)
                });

                toast("Proveedor actualizado correctamente.");

            } else {
                await peticion(API.proveedores, {
                    method: "POST",
                    body: JSON.stringify(datos)
                });

                toast("Proveedor registrado correctamente.");
            }

            cerrarModal("modalProveedor");

            proveedorSeleccionado = null;

            await cargarProveedores();

        } catch (e) {
            toast(e.message);

        } finally {
            $("btnGuardarProveedor").disabled = false;
        }
    }

    // =====================================
    // CAMBIAR ESTADO DEL PROVEEDOR
    // =====================================

    async function cambiarEstadoProveedor(id) {
        const p = proveedores.find(
            x => Number(x.id) === Number(id)
        );

        if (!p) return;

        const nuevoEstado =
            p.estado === "Activo" ? "Inactivo" : "Activo";

        if (!confirm(
            `¿Deseas cambiar el estado de ${p.nombre} a ${nuevoEstado}?`
        )) return;

        try {
            await peticion(API.estadoProveedor(id), {
                method: "PATCH",
                body: JSON.stringify({estado: nuevoEstado})
            });

            toast("Estado actualizado correctamente.");

            await cargarProveedores();

        } catch (e) {
            toast(e.message);
        }
    }
    // =====================================
    // REGISTRO DE COMPRAS
    // =====================================

    function actualizarSelectProveedoresCompra() {
        const select = $("compraProveedor");
        const anterior = select.value;

        select.innerHTML = `
            <option value="">Selecciona un proveedor</option>
        `;

        proveedores
            .filter(p => p.estado === "Activo")
            .forEach(p => {
                const op = document.createElement("option");
                op.value = p.id;
                op.textContent = p.nombre;
                select.appendChild(op);
            });

        if ([...select.options].some(o => o.value === anterior)) {
            select.value = anterior;
        }
    }

    async function abrirNuevaCompra() {
        $("formCompra").reset();

        detallesCompra = [];
        insumosCompra = [];

        $("fechaCompra").value = fechaHoy();
        $("fechaEntrega").value = fechaHoy();

        $("compraInsumo").innerHTML = `
            <option value="">Primero selecciona un proveedor</option>
        `;

        renderizarDetallesCompra();
        calcularTotalesCompra();
        actualizarSelectProveedoresCompra();

        abrirModal("modalCompra");
    }

    async function cargarInsumosCompraProveedor(idProveedor) {
        const select = $("compraInsumo");

        select.innerHTML = `
            <option value="">Cargando insumos...</option>
        `;

        detallesCompra = [];

        renderizarDetallesCompra();
        calcularTotalesCompra();

        if (!idProveedor) {
            insumosCompra = [];

            select.innerHTML = `
                <option value="">Primero selecciona un proveedor</option>
            `;

            return;
        }

        try {
            const r = await peticion(API.insumosCompra(idProveedor));

            insumosCompra = r.insumos || [];

            if (!insumosCompra.length) {
                select.innerHTML = `
                    <option value="">
                        Este proveedor no tiene insumos activos asignados
                    </option>
                `;
                return;
            }

            select.innerHTML = `
                <option value="">Selecciona un insumo</option>
            ` + insumosCompra.map(i => `
                <option value="${i.id_insumo}">
                    ${escapar(i.nombre)}
                    (${escapar(i.abreviatura || i.unidad || "")})
                </option>
            `).join("");

        } catch (e) {
            select.innerHTML = `
                <option value="">No fue posible cargar los insumos</option>
            `;

            toast(e.message);
        }
    }

    function agregarInsumoCompra() {
        const id = Number($("compraInsumo").value);

        if (!id) return;

        if (detallesCompra.some(d => d.id_insumo === id)) {
            toast("Ese insumo ya está agregado. Modifica su cantidad.");
            return;
        }

        const insumo = insumosCompra.find(
            i => Number(i.id_insumo) === id
        );

        if (!insumo) return;

        detallesCompra.push({
            id_insumo: id,
            nombre: insumo.nombre,
            unidad: insumo.abreviatura || insumo.unidad || "",
            cantidad: 1,
            costo_unitario: Number(insumo.costo_unitario || 0)
        });

        renderizarDetallesCompra();
        calcularTotalesCompra();

        $("compraInsumo").value = "";
    }

    function renderizarDetallesCompra() {
        const tbody = $("tablaDetallesCompra");

        if (!detallesCompra.length) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="6" class="tabla-vacia">
                        Agrega los insumos que deseas comprar.
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = detallesCompra.map((d, index) => `
            <tr>
                <td>${escapar(d.nombre)}</td>
                <td>${escapar(d.unidad)}</td>

                <td>
                    <input
                        type="number"
                        min="0.001"
                        step="0.001"
                        value="${d.cantidad}"
                        data-index="${index}"
                        data-campo="cantidad"
                    >
                </td>

                <td>
                    <input
                        type="number"
                        min="0"
                        step="0.01"
                        value="${d.costo_unitario}"
                        data-index="${index}"
                        data-campo="costo_unitario"
                    >
                </td>

                <td>
                    ${moneda(
                        Number(d.cantidad) * Number(d.costo_unitario)
                    )}
                </td>

                <td>
                    <button
                        type="button"
                        data-quitar="${index}"
                        title="Eliminar"
                    >
                        <i class="fas fa-trash"></i>
                    </button>
                </td>
            </tr>
        `).join("");
    }

    // =====================================
    // CALCULAR SUBTOTAL, IVA Y TOTAL
    // =====================================

    function calcularTotalesCompra() {
        const subtotal = detallesCompra.reduce((s, d) => {
            return s +
                Number(d.cantidad || 0) *
                Number(d.costo_unitario || 0);
        }, 0);

        const iva = subtotal * 0.16;
        const total = subtotal + iva;

        $("subtotalCompra").textContent = moneda(subtotal);
        $("ivaCompra").textContent = moneda(iva);
        $("totalCompra").textContent = moneda(total);
    }

    // =====================================
    // MODIFICAR O ELIMINAR INSUMOS
    // =====================================

    function modificarDetalleCompra(evento) {
        const quitar = evento.target.closest("[data-quitar]");

        if (quitar) {
            detallesCompra.splice(
                Number(quitar.dataset.quitar),
                1
            );

            renderizarDetallesCompra();
            calcularTotalesCompra();

            return;
        }

        const input = evento.target.closest("input[data-index]");

        if (!input) return;

        const index = Number(input.dataset.index);
        const campo = input.dataset.campo;
        const valor = Number(input.value);

        if (
            !Number.isFinite(valor) ||
            (campo === "cantidad" && valor <= 0) ||
            (campo === "costo_unitario" && valor < 0)
        ) {
            toast("Captura una cantidad y un costo válidos.");
            return;
        }

        detallesCompra[index][campo] = valor;

        calcularTotalesCompra();
    }

    // =====================================
    // GUARDAR COMPRA
    // =====================================

    async function guardarCompra(evento) {
        evento.preventDefault();

        const detalles = detallesCompra.map(d => ({
            id_insumo: d.id_insumo,
            cantidad: Number(d.cantidad),
            costo_unitario: Number(d.costo_unitario)
        }));

        if (!$("compraProveedor").value) {
            toast("Selecciona un proveedor.");
            return;
        }

        if (!detalles.length) {
            toast("Agrega al menos un insumo.");
            return;
        }

        if ($("fechaEntrega").value < $("fechaCompra").value) {
            toast("La fecha de entrega no puede ser anterior a la compra.");
            return;
        }

        const datos = {
            id_proveedor: Number($("compraProveedor").value),
            fecha_compra: $("fechaCompra").value,
            fecha_entrega: $("fechaEntrega").value,
            observaciones: $("observacionesCompra").value.trim(),
            detalles
        };

        try {
            $("btnGuardarCompra").disabled = true;

            const r = await peticion(API.compras, {
                method: "POST",
                body: JSON.stringify(datos)
            });

            cerrarModal("modalCompra");

            toast(`Pedido ${r.folio} registrado correctamente.`);

            await cargarHistorial();
            await cargarProveedores();

        } catch (e) {
            toast(e.message);

        } finally {
            $("btnGuardarCompra").disabled = false;
        }
    }
    // =====================================
    // HISTORIAL GENERAL DE COMPRAS
    // =====================================

    async function cargarHistorial() {
        try {
            const r = await peticion(API.historial);
            const compras = r.compras || [];
            const tbody = $("tablaHistorial");

            if (!compras.length) {
                tbody.innerHTML = `
                    <tr>
                        <td colspan="7" class="tabla-vacia">
                            No hay compras registradas.
                        </td>
                    </tr>
                `;
                return;
            }

            tbody.innerHTML = compras.map(c => `
                <tr>
                    <td>${escapar(c.folio)}</td>
                    <td>${escapar(c.proveedor)}</td>
                    <td>${escapar(c.fecha_compra)}</td>
                    <td>${escapar(c.fecha_entrega || "Pendiente")}</td>
                    <td>${moneda(c.total)}</td>
                    <td>
                        <span class="estado-badge">
                            ${escapar(c.estado)}
                        </span>
                    </td>
                    <td>
                        <button
                            type="button"
                            data-ver-compra="${c.id_compra}"
                            title="Ver detalle"
                        >
                            <i class="fas fa-eye"></i>
                        </button>
                    </td>
                </tr>
            `).join("");

        } catch (e) {
            $("tablaHistorial").innerHTML = `
                <tr>
                    <td colspan="7">
                        No fue posible cargar el historial.
                    </td>
                </tr>
            `;

            toast(e.message);
        }
    }

    // =====================================
    // DETALLE DE COMPRA
    // =====================================

    async function abrirDetalleCompra(id) {
        try {
            const r = await peticion(API.detalleCompra(id));
            const c = r.compra;

            compraActualId = Number(c.id_compra);

            $("detalleCompraFolio").textContent = c.folio;
            $("detalleCompraProveedor").textContent = c.proveedor;
            $("detalleCompraEstado").textContent = c.estado;
            $("detalleCompraTotal").textContent = moneda(c.total);

            $("detalleCompraObservaciones").textContent =
                c.observaciones || "Sin observaciones.";

            $("tablaDetalleCompra").innerHTML =
                (r.detalles || []).map(d => `
                    <tr>
                        <td>${escapar(d.nombre)}</td>
                        <td>${Number(d.cantidad)}</td>
                        <td>${escapar(d.unidad)}</td>
                        <td>${moneda(d.costo_unitario)}</td>
                    </tr>
                `).join("") || `
                    <tr>
                        <td colspan="4">Sin detalles.</td>
                    </tr>
                `;

            const pendiente = c.estado === "Pendiente";

            $("btnRecibirCompra").style.display =
                pendiente ? "inline-flex" : "none";

            $("btnCancelarCompra").style.display =
                pendiente ? "inline-flex" : "none";

            abrirModal("modalDetalleCompra");

        } catch (e) {
            toast(e.message);
        }
    }

    // =====================================
    // CONFIRMAR RECEPCIÓN DE COMPRA
    // =====================================

    async function recibirCompra() {
        if (!compraActualId) return;

        const confirmar = confirm(
            "¿Confirmas que recibiste todos los insumos de este pedido? " +
            "El inventario será actualizado."
        );

        if (!confirmar) return;

        try {
            const r = await peticion(
                API.recibirCompra(compraActualId),
                {method: "POST"}
            );

            toast(r.mensaje);

            cerrarModal("modalDetalleCompra");

            await cargarHistorial();
            await cargarProveedores();

        } catch (e) {
            toast(e.message);
        }
    }

    // =====================================
    // CANCELAR PEDIDO
    // =====================================

    async function cancelarCompra() {
        if (!compraActualId) return;

        const confirmar = confirm(
            "¿Deseas cancelar este pedido?"
        );

        if (!confirmar) return;

        try {
            const r = await peticion(
                API.cancelarCompra(compraActualId),
                {method: "POST"}
            );

            toast(r.mensaje);

            cerrarModal("modalDetalleCompra");

            await cargarHistorial();
            await cargarProveedores();

        } catch (e) {
            toast(e.message);
        }
    }

    // =====================================
    // CAMBIAR PESTAÑAS
    // =====================================

    function cambiarTab(nombre) {
        document.querySelectorAll(".tab-btn").forEach(b => {
            b.classList.toggle(
                "active",
                b.dataset.tab === nombre
            );
        });

        document.querySelectorAll(".tab-content").forEach(v => {
            v.classList.toggle(
                "active",
                v.id === `tab-${nombre}`
            );
        });

        if (nombre === "historial") {
            cargarHistorial();
        }

        if (nombre === "desempeno") {
            cargarProveedores();
        }
    }

    // =====================================
    // EVENTOS DE PROVEEDORES
    // =====================================

    $("btnNuevoProveedor").addEventListener(
        "click",
        nuevoProveedor
    );

    $("cerrarModal").addEventListener("click", () => {
        cerrarModal("modalProveedor");
    });

    $("cancelarModal").addEventListener("click", () => {
        cerrarModal("modalProveedor");
    });

    $("formProveedor").addEventListener(
        "submit",
        guardarProveedor
    );

    $("listaInsumos").addEventListener(
        "change",
        actualizarSeleccionInsumos
    );

    $("tablaProveedores").addEventListener("click", evento => {
        const boton = evento.target.closest(
            "button[data-accion]"
        );

        if (boton) {
            const id = boton.dataset.id;

            if (boton.dataset.accion === "ver") {
                seleccionarProveedor(id);
            }

            if (boton.dataset.accion === "editar") {
                editarProveedor(id);
            }

            if (boton.dataset.accion === "estado") {
                cambiarEstadoProveedor(id);
            }

            return;
        }

        const fila = evento.target.closest("tr[data-id]");

        if (fila) {
            seleccionarProveedor(fila.dataset.id);
        }
    });

    // =====================================
    // BUSCADOR DE PROVEEDORES
    // =====================================

    let timerBusqueda;

    $("buscarProveedor").addEventListener("input", () => {
        clearTimeout(timerBusqueda);

        timerBusqueda = setTimeout(() => {
            cargarProveedores().catch(e => toast(e.message));
        }, 300);
    });

    // =====================================
    // EVENTOS DE PESTAÑAS
    // =====================================

    document.querySelectorAll(".tab-btn").forEach(b => {
        b.addEventListener("click", () => {
            cambiarTab(b.dataset.tab);
        });
    });

    // =====================================
    // EVENTOS DE REGISTRO DE COMPRAS
    // =====================================

    $("btnNuevaCompra").addEventListener(
        "click",
        abrirNuevaCompra
    );

    $("cerrarModalCompra").addEventListener("click", () => {
        cerrarModal("modalCompra");
    });

    $("cancelarCompra").addEventListener("click", () => {
        cerrarModal("modalCompra");
    });

    $("formCompra").addEventListener(
        "submit",
        guardarCompra
    );

    $("compraProveedor").addEventListener("change", evento => {
        cargarInsumosCompraProveedor(evento.target.value);
    });

    $("compraInsumo").addEventListener(
        "change",
        agregarInsumoCompra
    );

    $("tablaDetallesCompra").addEventListener(
        "change",
        modificarDetalleCompra
    );

    $("tablaDetallesCompra").addEventListener(
        "click",
        modificarDetalleCompra
    );

    // =====================================
    // EVENTOS DEL HISTORIAL
    // =====================================

    $("btnActualizarHistorial").addEventListener(
        "click",
        cargarHistorial
    );

    $("tablaHistorial").addEventListener("click", evento => {
        const boton = evento.target.closest(
            "[data-ver-compra]"
        );

        if (boton) {
            abrirDetalleCompra(boton.dataset.verCompra);
        }
    });

    // =====================================
    // EVENTOS DEL DETALLE DE COMPRA
    // =====================================

    $("cerrarDetalleCompra").addEventListener("click", () => {
        cerrarModal("modalDetalleCompra");
    });

    $("cerrarDetalleCompraBtn").addEventListener("click", () => {
        cerrarModal("modalDetalleCompra");
    });

    $("btnRecibirCompra").addEventListener(
        "click",
        recibirCompra
    );

    $("btnCancelarCompra").addEventListener(
        "click",
        cancelarCompra
    );

    // =====================================
    // CERRAR MODALES AL HACER CLIC AFUERA
    // =====================================

    [
        "modalProveedor",
        "modalCompra",
        "modalDetalleCompra"
    ].forEach(id => {
        $(id).addEventListener("click", evento => {
            if (evento.target === $(id)) {
                cerrarModal(id);
            }
        });
    });

    // =====================================
    // INICIALIZAR SISTEMA
    // =====================================

    async function iniciar() {
        try {
            await cargarCatalogoInsumos();
            await cargarProveedores();

        } catch (e) {
            console.error(
                "ERROR INICIALIZANDO PROVEEDORES:",
                e
            );

            toast(e.message);
        }
    }

    iniciar();

});