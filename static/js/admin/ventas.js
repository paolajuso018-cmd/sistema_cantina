
document.addEventListener("DOMContentLoaded", () => {

    // ==========================================
    // FUNCIONES GENERALES
    // ==========================================

    const elemento = id => document.getElementById(id);

    const dinero = cantidad =>
        Number(cantidad || 0).toLocaleString("es-MX", {
            style: "currency",
            currency: "MXN"
        });

    const escapar = texto =>
        String(texto ?? "").replace(/[&<>"']/g, caracter => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[caracter]);

    const toast = mensaje => {
        const caja = elemento("ventasToast");

        if (!caja) {
            console.warn(mensaje);
            return;
        }

        caja.textContent = mensaje;
        caja.classList.add("visible");

        setTimeout(() => {
            caja.classList.remove("visible");
        }, 3500);
    };


    // ==========================================
    // VERIFICAR URL DE LA API
    // ==========================================

    if (typeof URL_API_VENTAS === "undefined") {
        console.error("No se encontró URL_API_VENTAS.");
        toast("No se configuró la dirección de ventas.");
        return;
    }


    // ==========================================
    // CONSULTAR INFORMACIÓN DE MYSQL
    // ==========================================

    async function obtenerVentas() {

        const periodo =
            elemento("periodoVentas")?.value || "hoy";

        const separador = URL_API_VENTAS.includes("?")
            ? "&"
            : "?";

        const url = `${URL_API_VENTAS}${separador}periodo=${encodeURIComponent(periodo)}`;

        const respuesta = await fetch(url, {
            method: "GET",
            headers: {
                "Accept": "application/json"
            },
            credentials: "same-origin",
            cache: "no-store"
        });

        const contenido = await respuesta.text();

        // Comprobar que Flask devuelva JSON
        const tipo = respuesta.headers.get("content-type") || "";

        if (!tipo.toLowerCase().includes("application/json")) {

            console.error("RESPUESTA INCORRECTA DE FLASK:", {
                url: url,
                urlFinal: respuesta.url,
                estado: respuesta.status,
                tipo: tipo,
                contenido: contenido.substring(0, 2000)
            });

            if (respuesta.redirected) {
                throw new Error(
                    "Tu sesión expiró o Flask te redirigió a otra página. Inicia sesión nuevamente."
                );
            }

            throw new Error(
                `La API devolvió HTML en lugar de JSON. Código HTTP: ${respuesta.status}. Revisa la consola F12.`
            );
        }

        let datos;

        try {
            datos = JSON.parse(contenido);
        } catch (error) {

            console.error("JSON INVÁLIDO:", contenido);

            throw new Error(
                "La respuesta del servidor contiene JSON inválido."
            );
        }

        if (!respuesta.ok || !datos.ok) {
            throw new Error(
                datos.mensaje || "No se pudieron consultar las ventas."
            );
        }

        return datos;
    }


    // ==========================================
    // CARGAR INFORMACIÓN
    // ==========================================

    async function cargarVentas() {

        try {

            const datos = await obtenerVentas();

            dibujarIndicadores(datos.indicadores || {});

            dibujarGrafica(datos.ventas_hora || {});

            dibujarPagos(
                datos.pagos || [],
                datos.indicadores?.ventas_dia || 0
            );

            dibujarProductos(datos.top_productos || []);

            dibujarCuentas(datos.cuentas || []);

            dibujarUltimasVentas(datos.ultimas_ventas || []);

        } catch (error) {

            console.error("ERROR VENTAS ADMIN:", error);

            toast(error.message);

        }
    }


    // ==========================================
    // INDICADORES
    // ==========================================

    function dibujarIndicadores(datos) {

        if (elemento("ventasDia")) {
            elemento("ventasDia").textContent =
                dinero(datos.ventas_dia);
        }

        if (elemento("numeroVentas")) {
            elemento("numeroVentas").textContent =
                Number(datos.numero_ventas || 0);
        }

        if (elemento("productosVendidos")) {
            elemento("productosVendidos").textContent =
                Number(datos.productos_vendidos || 0);
        }

        if (elemento("cuentasAbiertas")) {
            elemento("cuentasAbiertas").textContent =
                Number(datos.cuentas_abiertas || 0);
        }

    }


    // ==========================================
    // GRÁFICA DE VENTAS POR HORA
    // ==========================================

    function dibujarGrafica(datos) {

        const horas = [10, 12, 14, 16, 18, 20, 22];

        const valores = horas.map(hora =>
            Number(datos[hora] || 0)
        );

        const maximo = Math.max(...valores, 100);

        const puntos = valores.map((valor, indice) => {

            const x = 8 + indice * 80;

            const y = 175 - (valor / maximo) * 145;

            return { x, y, valor, hora: horas[indice] };

        });

        const linea = puntos
            .map(p => `${p.x},${p.y}`)
            .join(" ");

        const area =
            `M${puntos.map(p => `${p.x},${p.y}`).join(" L")} L488,180 L8,180 Z`;

        elemento("lineaVentas")?.setAttribute("points", linea);

        elemento("areaVentasGrafica")?.setAttribute("d", area);

        const grupo = document.querySelector(
            ".grafica-linea .puntos"
        );

        if (grupo) {

            grupo.innerHTML = puntos.map(p => `
                <circle cx="${p.x}" cy="${p.y}" r="5">
                    <title>${p.hora}:00 - ${dinero(p.valor)}</title>
                </circle>
            `).join("");

        }

    }


    // ==========================================
    // MÉTODOS DE PAGO
    // ==========================================

    function dibujarPagos(pagos, totalVentas) {

        const colores = {
            efectivo: "#8f1024",
            tarjeta: "#e5a300",
            transferencia: "#26983b"
        };

        const orden = [
            "Efectivo",
            "Tarjeta",
            "Transferencia"
        ];

        const normalizar = metodo =>
            String(metodo || "").trim().toLowerCase();

        const lista = orden.map(metodo => {

            const encontrado = pagos.find(pago =>
                normalizar(pago.metodo) === normalizar(metodo)
            );

            return {
                metodo,
                total: Number(encontrado?.total || 0)
            };

        });

        const totalPagado = lista.reduce(
            (suma, pago) => suma + pago.total,
            0
        );

        let acumulado = 0;

        const segmentos = lista.map(pago => {

            const porcentaje = totalPagado > 0
                ? pago.total / totalPagado * 100
                : 0;

            const inicio = acumulado;

            acumulado += porcentaje;

            return `${colores[normalizar(pago.metodo)]} ${inicio}% ${acumulado}%`;

        });

        const dona = elemento("graficaDona");

        if (dona) {

            dona.style.background = totalPagado > 0
                ? `conic-gradient(${segmentos.join(", ")})`
                : "#e8dfd2";

            const centro = dona.querySelector("b");

            if (centro) {
                centro.textContent = dinero(totalVentas);
            }

        }

        const leyenda = elemento("leyendaPagos");

        if (leyenda) {

            leyenda.innerHTML = lista.map(pago => {

                const porcentaje = totalPagado > 0
                    ? pago.total / totalPagado * 100
                    : 0;

                return `
                    <li>
                        <i class="${normalizar(pago.metodo)}"></i>
                        ${escapar(pago.metodo)}
                        <b>${porcentaje.toFixed(1)}%</b>
                    </li>
                `;

            }).join("");

        }

    }


    // ==========================================
    // TOP 5 PRODUCTOS MÁS VENDIDOS
    // ==========================================

    function dibujarProductos(productos) {

        const lista = elemento("listaTopProductos");

        if (!lista) return;

        if (!productos.length) {

            lista.innerHTML = `
                <li>No hay productos vendidos en este periodo.</li>
            `;

            return;
        }

        const clases = ["p1", "p2", "p3", "p4", "p5"];

        lista.innerHTML = productos.map((producto, indice) => {

            return `
                <li>

                    <span class="producto ${clases[indice] || "p5"}">
                        <i class="bi bi-cup-straw"></i>
                    </span>

                    <b>${escapar(producto.nombre)}</b>

                    <strong>
                        ${Number(producto.cantidad || 0)} unidades
                    </strong>

                </li>
            `;

        }).join("");

    }


    // ==========================================
    // CALCULAR TIEMPO DE CUENTAS
    // ==========================================

    function calcularTiempo(fecha) {

        if (!fecha) return "-";

        const inicio = new Date(
            String(fecha).replace(" ", "T")
        );

        if (Number.isNaN(inicio.getTime())) return "-";

        const minutos = Math.max(
            0,
            Math.floor((Date.now() - inicio.getTime()) / 60000)
        );

        const horas = Math.floor(minutos / 60);

        const restantes = minutos % 60;

        return horas > 0
            ? `${horas} h ${restantes} min`
            : `${restantes} min`;

    }


    // ==========================================
    // CUENTAS ABIERTAS
    // ==========================================

    function dibujarCuentas(cuentas) {

        const tabla = elemento("tablaCuentasAbiertas");

        if (!tabla) return;

        // Actualizar contador
        const contador = elemento("contadorCuentas");

        if (contador) {
            contador.textContent = cuentas.length;
        }

        if (!cuentas.length) {

            tabla.innerHTML = `
                <tr>
                    <td colspan="6">
                        No hay cuentas abiertas.
                    </td>
                </tr>
            `;

            return;
        }

        tabla.innerHTML = cuentas.map(cuenta => {

            const nombre = cuenta.tipo_cuenta === "Mesa"
                ? cuenta.nombre_mesa || "Mesa"
                : "Barra";

            const fecha = cuenta.fecha_venta
                ? new Date(
                    String(cuenta.fecha_venta).replace(" ", "T")
                )
                : null;

            const apertura = fecha && !Number.isNaN(fecha.getTime())
                ? fecha.toLocaleTimeString("es-MX", {
                    hour: "2-digit",
                    minute: "2-digit"
                }) + " h"
                : "-";

            return `
                <tr>

                    <td>
                        ${escapar(cuenta.tipo_cuenta || "Barra")}
                    </td>

                    <td>
                        ${escapar(nombre)}
                        /
                        ${escapar(cuenta.folio || "Sin folio")}
                    </td>

                    <td>
                        ${dinero(cuenta.total)}
                    </td>

                    <td>
                        ${apertura}
                    </td>

                    <td>
                        ${calcularTiempo(cuenta.fecha_venta)}
                    </td>

                    <td>
                        <button
                            class="btn-ver"
                            type="button"
                            data-id="${Number(cuenta.id_venta)}">

                            <i class="bi bi-eye"></i>
                            Ver

                        </button>
                    </td>

                </tr>
            `;

        }).join("");

    }


    // ==========================================
    // ÚLTIMAS VENTAS REALIZADAS
    // ==========================================

    function dibujarUltimasVentas(ventas) {

        const tabla = elemento("tablaUltimasVentas");

        if (!tabla) return;

        if (!ventas.length) {

            tabla.innerHTML = `
                <tr>
                    <td colspan="6">
                        No hay ventas registradas en este periodo.
                    </td>
                </tr>
            `;

            return;
        }

        tabla.innerHTML = ventas.map(venta => {

            const lugar = venta.tipo_cuenta === "Mesa"
                ? venta.nombre_mesa || "Mesa"
                : "Barra";

            return `
                <tr>

                    <td>
                        ${escapar(venta.folio || venta.id_venta)}
                    </td>

                    <td>
                        ${escapar(lugar)}
                    </td>

                    <td>
                        ${dinero(venta.total)}
                    </td>

                    <td>
                        ${escapar(venta.metodo_pago || "No registrado")}
                    </td>

                    <td>
                        ${escapar(venta.empleado || "No disponible")}
                    </td>

                    <td>
                        ${escapar(venta.hora || "-")} h
                    </td>

                </tr>
            `;

        }).join("");

    }


    // ==========================================
    // FILTRO DE PERIODO
    // ==========================================

    elemento("periodoVentas")?.addEventListener(
        "change",
        cargarVentas
    );


    // ==========================================
    // EXPORTAR REPORTE CSV
    // ==========================================

    elemento("exportarVentas")?.addEventListener(
        "click",
        async () => {

            try {

                const datos = await obtenerVentas();

                const filas = [

                    ["Indicador", "Valor"],

                    [
                        "Ventas del periodo",
                        datos.indicadores.ventas_dia
                    ],

                    [
                        "Número de ventas",
                        datos.indicadores.numero_ventas
                    ],

                    [
                        "Productos vendidos",
                        datos.indicadores.productos_vendidos
                    ],

                    [
                        "Cuentas abiertas",
                        datos.indicadores.cuentas_abiertas
                    ],

                    [],

                    ["Últimas ventas"],

                    [
                        "Folio",
                        "Lugar",
                        "Total",
                        "Método",
                        "Empleado",
                        "Hora"
                    ]

                ];

                datos.ultimas_ventas.forEach(venta => {

                    const lugar = venta.tipo_cuenta === "Mesa"
                        ? venta.nombre_mesa || "Mesa"
                        : "Barra";

                    filas.push([

                        venta.folio || venta.id_venta,
                        lugar,
                        venta.total,
                        venta.metodo_pago,
                        venta.empleado,
                        venta.hora

                    ]);

                });

                const csv = filas.map(fila =>

                    fila.map(valor =>
                        `"${String(valor ?? "").replaceAll('"', '""')}"`
                    ).join(",")

                ).join("\r\n");

                const archivo = new Blob(
                    ["\uFEFF" + csv],
                    {
                        type: "text/csv;charset=utf-8"
                    }
                );

                const url = URL.createObjectURL(archivo);

                const enlace = document.createElement("a");

                enlace.href = url;
                enlace.download = "reporte_ventas_cantina.csv";

                document.body.appendChild(enlace);

                enlace.click();

                enlace.remove();

                URL.revokeObjectURL(url);

                toast("Reporte exportado correctamente.");

            } catch (error) {

                console.error("ERROR EXPORTANDO:", error);

                toast(error.message);

            }

        }
    );


    // ==========================================
    // NAVEGACIÓN DE PESTAÑAS
    // ==========================================

    const botones = document.querySelectorAll(".tab-venta");

    const indicadores = elemento("indicadoresVentas");

    const graficas = elemento("graficasVentas");

    const tablas = elemento("tablasVentas");

    function mostrarPestana(pestana) {

        botones.forEach(boton => {

            boton.classList.toggle(
                "activo",
                boton.dataset.tab === pestana
            );

        });

        if (!indicadores || !graficas || !tablas) return;

        indicadores.style.display = "none";

        graficas.style.display = "none";

        tablas.style.display = "none";

        const panelesGraficas =
            graficas.querySelectorAll(".panel-ventas");

        const panelesTablas =
            tablas.querySelectorAll(".panel-ventas");


        // RESUMEN

        if (pestana === "resumen") {

            indicadores.style.display = "";

            graficas.style.display = "";

            tablas.style.display = "";

            panelesGraficas.forEach(panel => {
                panel.style.display = "";
            });

            panelesTablas.forEach(panel => {
                panel.style.display = "";
            });

        }


        // CUENTAS ABIERTAS

        else if (pestana === "cuentas") {

            tablas.style.display = "block";

            panelesTablas.forEach((panel, indice) => {

                panel.style.display =
                    indice === 0 ? "" : "none";

            });

        }


        // HISTORIAL DE VENTAS

        else if (pestana === "historial") {

            tablas.style.display = "block";

            panelesTablas.forEach((panel, indice) => {

                panel.style.display =
                    indice === 1 ? "" : "none";

            });

        }


        // PRODUCTOS MÁS VENDIDOS

        else if (pestana === "productos") {

            graficas.style.display = "grid";

            panelesGraficas.forEach((panel, indice) => {

                panel.style.display =
                    indice === 2 ? "" : "none";

            });

        }

    }


    botones.forEach(boton => {

        boton.addEventListener("click", () => {

            mostrarPestana(boton.dataset.tab);

        });

    });


    // ==========================================
    // INICIAR PANEL
    // ==========================================

    mostrarPestana("resumen");

    cargarVentas();

});
