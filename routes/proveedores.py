from flask import (
    Blueprint, render_template, request, session,
    redirect, url_for, flash, jsonify
)

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from datetime import date

from models.conexion import obtener_conexion
from routes.administrativo import MENUS_ROLES


proveedores_bp = Blueprint("proveedores", __name__)


# =====================================================
# UTILIDADES
# =====================================================

def es_administrador():
    return (
        "id_usuario" in session
        and str(session.get("rol", "")).strip().lower() == "administrador"
    )


def error_json(mensaje, codigo=400):
    return jsonify({"ok": False, "mensaje": mensaje}), codigo


def obtener_datos_proveedor(datos):
    nombre = str(datos.get("nombre", "")).strip()
    telefono = str(datos.get("telefono", "")).strip()
    correo = str(datos.get("correo", "")).strip()
    direccion = str(datos.get("direccion", "")).strip()
    estado = str(datos.get("estado", "Activo")).strip()

    if not nombre:
        raise ValueError("El nombre del proveedor es obligatorio.")

    if len(nombre) > 120:
        raise ValueError("El nombre no puede superar 120 caracteres.")

    if len(telefono) > 20:
        raise ValueError("El teléfono no puede superar 20 caracteres.")

    if len(correo) > 120:
        raise ValueError("El correo no puede superar 120 caracteres.")

    if len(direccion) > 200:
        raise ValueError("La dirección no puede superar 200 caracteres.")

    if estado not in ("Activo", "Inactivo"):
        raise ValueError("Selecciona un estado válido.")

    insumos = datos.get("insumos", [])

    if not isinstance(insumos, list):
        raise ValueError("La selección de insumos no es válida.")

    try:
        insumos = list(dict.fromkeys(int(x) for x in insumos))
    except (TypeError, ValueError):
        raise ValueError("Hay identificadores de insumos no válidos.")

    if any(x <= 0 for x in insumos):
        raise ValueError("Hay identificadores de insumos no válidos.")

    return nombre, telefono, correo, direccion, estado, insumos


def guardar_relaciones_insumos(cursor, id_proveedor, insumos):
    # Comprobar que todos los insumos existen.
    if insumos:
        marcadores = ",".join(["%s"] * len(insumos))

        cursor.execute(
            f"""
            SELECT id_insumo
            FROM insumos
            WHERE id_insumo IN ({marcadores})
            """,
            tuple(insumos)
        )

        encontrados = {int(fila[0]) for fila in cursor.fetchall()}

        if encontrados != set(insumos):
            raise ValueError(
                "Uno o más insumos seleccionados ya no existen."
            )

    # Sustituir la selección anterior por la nueva.
    cursor.execute(
        "DELETE FROM proveedores_insumos WHERE id_proveedor = %s",
        (id_proveedor,)
    )

    if insumos:
        cursor.executemany(
            """
            INSERT INTO proveedores_insumos
                (id_proveedor, id_insumo)
            VALUES (%s, %s)
            """,
            [(id_proveedor, id_insumo) for id_insumo in insumos]
        )


# =====================================================
# PANTALLA PRINCIPAL
# =====================================================

@proveedores_bp.route("/admin/proveedores")
def administrar_proveedores():

    if "id_usuario" not in session:
        return redirect(url_for("login.login"))

    if not es_administrador():
        flash("No tienes permiso para acceder.", "error")
        return redirect(url_for("login.login"))

    rol = session.get("rol", "")

    return render_template(
        "admin/proveedores.html",
        nombre=session.get("nombre", session.get("username", "Usuario")),
        rol=rol,
        menu=MENUS_ROLES.get(rol, [])
    )


# =====================================================
# API: CATÁLOGO DE INSUMOS
# =====================================================

@proveedores_bp.route("/admin/api/proveedores/insumos", methods=["GET"])
def listar_insumos_proveedores():

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            SELECT id_insumo, nombre
            FROM insumos
            ORDER BY nombre ASC
        """)

        insumos = [
            {"id": int(fila[0]), "nombre": fila[1]}
            for fila in cursor.fetchall()
        ]

        return jsonify({"ok": True, "insumos": insumos})

    except Exception as error:
        print("ERROR CATÁLOGO INSUMOS:", repr(error))
        return error_json("No fue posible cargar los insumos.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()


# =====================================================
# API: LISTAR PROVEEDORES E INDICADORES
# =====================================================

@proveedores_bp.route("/admin/api/proveedores", methods=["GET"])
def listar_proveedores():

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        estado = request.args.get("estado", "").strip()
        buscar = request.args.get("buscar", "").strip()

        if estado and estado not in ("Activo", "Inactivo"):
            return error_json("El estado seleccionado no es válido.")

        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            SELECT
                COUNT(*),
                COALESCE(SUM(estado = 'Activo'), 0),
                COALESCE(SUM(estado = 'Inactivo'), 0)
            FROM proveedores
        """)

        fila = cursor.fetchone()

        indicadores = {
            "total_proveedores": int(fila[0] or 0),
            "proveedores_activos": int(fila[1] or 0),
            "proveedores_inactivos": int(fila[2] or 0)
        }

        cursor.execute("""
            SELECT
                COUNT(DISTINCT id_compra),
                COALESCE(SUM(
                    CASE WHEN estado = 'Registrada'
                    THEN total ELSE 0 END
                ), 0)
            FROM compras
        """)

        fila = cursor.fetchone()

        indicadores["total_compras"] = int(fila[0] or 0)
        indicadores["gasto_total"] = float(fila[1] or 0)

        condiciones = []
        parametros = []

        if estado:
            condiciones.append("p.estado = %s")
            parametros.append(estado)

        if buscar:
            condiciones.append("""
                (
                    p.nombre LIKE %s
                    OR p.telefono LIKE %s
                    OR p.correo LIKE %s
                    OR p.direccion LIKE %s
                )
            """)

            patron = f"%{buscar}%"
            parametros.extend([patron] * 4)

        where_sql = (
            "WHERE " + " AND ".join(condiciones)
            if condiciones else ""
        )

        cursor.execute(f"""
            SELECT
                p.id_proveedor,
                p.nombre,
                p.telefono,
                p.correo,
                p.direccion,
                p.estado,
                COUNT(DISTINCT c.id_compra),
                COALESCE(SUM(
                    CASE WHEN c.estado = 'Registrada'
                    THEN c.total ELSE 0 END
                ), 0),
                COUNT(DISTINCT pi.id_insumo)

            FROM proveedores p

            LEFT JOIN compras c
                ON c.id_proveedor = p.id_proveedor

            LEFT JOIN proveedores_insumos pi
                ON pi.id_proveedor = p.id_proveedor

            {where_sql}

            GROUP BY
                p.id_proveedor, p.nombre, p.telefono,
                p.correo, p.direccion, p.estado

            ORDER BY p.nombre ASC
        """, tuple(parametros))

        proveedores = []

        for fila in cursor.fetchall():
            proveedores.append({
                "id": int(fila[0]),
                "nombre": fila[1],
                "telefono": fila[2] or "",
                "correo": fila[3] or "",
                "direccion": fila[4] or "",
                "estado": fila[5],
                "compras": int(fila[6] or 0),
                "gasto": float(fila[7] or 0),
                "total_insumos": int(fila[8] or 0)
            })

        return jsonify({
            "ok": True,
            "indicadores": indicadores,
            "proveedores": proveedores
        })

    except Exception as error:
        print("ERROR LISTAR PROVEEDORES:", repr(error))
        return error_json("No fue posible consultar los proveedores.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()


# =====================================================
# API: DETALLE DE UN PROVEEDOR
# =====================================================

@proveedores_bp.route(
    "/admin/api/proveedores/<int:id_proveedor>",
    methods=["GET"]
)
def detalle_proveedor(id_proveedor):

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            SELECT
                id_proveedor, nombre, telefono,
                correo, direccion, estado
            FROM proveedores
            WHERE id_proveedor = %s
        """, (id_proveedor,))

        fila = cursor.fetchone()

        if not fila:
            return error_json("Proveedor no encontrado.", 404)

        proveedor = {
            "id": int(fila[0]),
            "nombre": fila[1],
            "telefono": fila[2] or "",
            "correo": fila[3] or "",
            "direccion": fila[4] or "",
            "estado": fila[5]
        }

        cursor.execute("""
            SELECT
                i.id_insumo,
                i.nombre
            FROM proveedores_insumos pi
            INNER JOIN insumos i
                ON i.id_insumo = pi.id_insumo
            WHERE pi.id_proveedor = %s
            ORDER BY i.nombre
        """, (id_proveedor,))

        insumos = [
            {"id": int(r[0]), "nombre": r[1]}
            for r in cursor.fetchall()
        ]

        cursor.execute("""
            SELECT
                COUNT(*),
                COALESCE(SUM(
                    CASE WHEN estado = 'Registrada'
                    THEN total ELSE 0 END
                ), 0)
            FROM compras
            WHERE id_proveedor = %s
        """, (id_proveedor,))

        fila = cursor.fetchone()

        proveedor["total_compras"] = int(fila[0] or 0)
        proveedor["gasto_total"] = float(fila[1] or 0)

        cursor.execute("""
            SELECT
                c.id_compra,
                c.fecha_compra,
                c.total,
                c.estado
            FROM compras c
            WHERE c.id_proveedor = %s
            ORDER BY c.fecha_compra DESC, c.id_compra DESC
            LIMIT 20
        """, (id_proveedor,))

        historial = []

        for r in cursor.fetchall():
            historial.append({
                "id": int(r[0]),
                "folio": f"C-{int(r[0]):05d}",
                "fecha": r[1].strftime("%d/%m/%Y") if r[1] else "",
                "total": float(r[2] or 0),
                "estado": r[3]
            })

        return jsonify({
            "ok": True,
            "proveedor": proveedor,
            "insumos": insumos,
            "historial": historial
        })

    except Exception as error:
        print("ERROR DETALLE PROVEEDOR:", repr(error))
        return error_json("No fue posible consultar el proveedor.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()

# =====================================================
# API: CREAR PROVEEDOR
# =====================================================

@proveedores_bp.route("/admin/api/proveedores", methods=["POST"])
def crear_proveedor():

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        datos = request.get_json(silent=True) or {}

        nombre, telefono, correo, direccion, estado, insumos = (
            obtener_datos_proveedor(datos)
        )

        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            INSERT INTO proveedores
                (nombre, telefono, correo, direccion, estado)
            VALUES (%s, %s, %s, %s, %s)
        """, (
            nombre,
            telefono or None,
            correo or None,
            direccion or None,
            estado
        ))

        id_proveedor = cursor.lastrowid

        guardar_relaciones_insumos(cursor, id_proveedor, insumos)

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": "Proveedor registrado correctamente.",
            "id_proveedor": id_proveedor
        })

    except ValueError as error:
        if conexion:
            conexion.rollback()
        return error_json(str(error))

    except Exception as error:
        if conexion:
            conexion.rollback()
        print("ERROR CREAR PROVEEDOR:", repr(error))
        return error_json("No fue posible registrar el proveedor.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()


# =====================================================
# API: EDITAR PROVEEDOR Y SUS INSUMOS
# =====================================================

@proveedores_bp.route(
    "/admin/api/proveedores/<int:id_proveedor>",
    methods=["PUT"]
)
def actualizar_proveedor(id_proveedor):

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        datos = request.get_json(silent=True) or {}

        nombre, telefono, correo, direccion, estado, insumos = (
            obtener_datos_proveedor(datos)
        )

        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            UPDATE proveedores
            SET
                nombre = %s,
                telefono = %s,
                correo = %s,
                direccion = %s,
                estado = %s
            WHERE id_proveedor = %s
        """, (
            nombre,
            telefono or None,
            correo or None,
            direccion or None,
            estado,
            id_proveedor
        ))

        if cursor.rowcount == 0:
            cursor.execute("""
                SELECT id_proveedor
                FROM proveedores
                WHERE id_proveedor = %s
            """, (id_proveedor,))

            if not cursor.fetchone():
                return error_json("Proveedor no encontrado.", 404)

        guardar_relaciones_insumos(cursor, id_proveedor, insumos)

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": "Proveedor actualizado correctamente."
        })

    except ValueError as error:
        if conexion:
            conexion.rollback()
        return error_json(str(error))

    except Exception as error:
        if conexion:
            conexion.rollback()
        print("ERROR ACTUALIZAR PROVEEDOR:", repr(error))
        return error_json("No fue posible actualizar el proveedor.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()


# =====================================================
# API: CAMBIAR ESTADO
# =====================================================

@proveedores_bp.route(
    "/admin/api/proveedores/<int:id_proveedor>/estado",
    methods=["PATCH"]
)
def cambiar_estado_proveedor(id_proveedor):

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        datos = request.get_json(silent=True) or {}
        estado = str(datos.get("estado", "")).strip()

        if estado not in ("Activo", "Inactivo"):
            return error_json("Estado no válido.")

        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            UPDATE proveedores
            SET estado = %s
            WHERE id_proveedor = %s
        """, (estado, id_proveedor))

        if cursor.rowcount == 0:
            cursor.execute("""
                SELECT id_proveedor
                FROM proveedores
                WHERE id_proveedor = %s
            """, (id_proveedor,))

            if not cursor.fetchone():
                return error_json("Proveedor no encontrado.", 404)

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": f"Proveedor actualizado a {estado}."
        })

    except Exception as error:
        if conexion:
            conexion.rollback()
        print("ERROR CAMBIAR ESTADO:", repr(error))
        return error_json("No fue posible cambiar el estado.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()
# =====================================================
# COMPRAS DESDE PROVEEDORES
# PEDIDO PENDIENTE Y RECEPCIÓN DE MERCANCÍA
# =====================================================


def validar_fecha_compra(valor, nombre):
    if not valor:
        raise ValueError(f"La {nombre} es obligatoria.")

    try:
        return date.fromisoformat(str(valor))
    except ValueError:
        raise ValueError(f"La {nombre} no tiene un formato válido.")


# =====================================================
# API: INSUMOS DISPONIBLES DE UN PROVEEDOR
# =====================================================

@proveedores_bp.route(
    "/admin/api/proveedores/<int:id_proveedor>/insumos-compra",
    methods=["GET"]
)
def insumos_compra_proveedor(id_proveedor):

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            SELECT
                i.id_insumo,
                i.nombre,
                i.costo_unitario,
                i.id_unidad,
                u.nombre,
                u.abreviatura
            FROM proveedores_insumos pi
            INNER JOIN insumos i
                ON i.id_insumo = pi.id_insumo
            INNER JOIN unidades_medida u
                ON u.id_unidad = i.id_unidad
            WHERE pi.id_proveedor = %s
              AND i.estado = 'Activo'
            ORDER BY i.nombre
        """, (id_proveedor,))

        insumos = []

        for fila in cursor.fetchall():
            insumos.append({
                "id_insumo": int(fila[0]),
                "nombre": fila[1],
                "costo_unitario": float(fila[2] or 0),
                "id_unidad": int(fila[3]),
                "unidad": fila[4],
                "abreviatura": fila[5]
            })

        return jsonify({
            "ok": True,
            "insumos": insumos
        })

    except Exception as error:
        print("ERROR INSUMOS COMPRA:", repr(error))
        return error_json("No fue posible cargar los insumos.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()


# =====================================================
# API: REGISTRAR PEDIDO PENDIENTE
# =====================================================

@proveedores_bp.route(
    "/admin/api/proveedores/compras",
    methods=["POST"]
)
def crear_compra_proveedor():

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        datos = request.get_json(silent=True) or {}

        id_proveedor = int(datos.get("id_proveedor", 0))

        fecha_compra = validar_fecha_compra(
            datos.get("fecha_compra"), "fecha de compra"
        )

        fecha_entrega = validar_fecha_compra(
            datos.get("fecha_entrega"), "fecha de entrega"
        )

        observaciones = str(datos.get("observaciones", "")).strip()
        detalles_recibidos = datos.get("detalles", [])

        if id_proveedor <= 0:
            raise ValueError("Selecciona un proveedor.")

        if fecha_entrega < fecha_compra:
            raise ValueError(
                "La fecha de entrega no puede ser anterior a la compra."
            )

        if not isinstance(detalles_recibidos, list) or not detalles_recibidos:
            raise ValueError("Agrega al menos un insumo.")

        conexion = obtener_conexion()
        cursor = conexion.cursor()

        # Verificar proveedor activo.
        cursor.execute("""
            SELECT id_proveedor
            FROM proveedores
            WHERE id_proveedor = %s
              AND estado = 'Activo'
        """, (id_proveedor,))

        if not cursor.fetchone():
            raise ValueError("El proveedor no existe o está inactivo.")

        detalles = []
        ids_agregados = set()
        subtotal = Decimal("0.00")

        for elemento in detalles_recibidos:

            try:
                id_insumo = int(elemento.get("id_insumo", 0))
                cantidad = Decimal(str(elemento.get("cantidad", "0")))
                costo = Decimal(str(elemento.get("costo_unitario", "0")))

            except (ValueError, TypeError, InvalidOperation):
                raise ValueError("Hay cantidades o costos no válidos.")

            if id_insumo <= 0:
                raise ValueError("Selecciona un insumo válido.")

            if id_insumo in ids_agregados:
                raise ValueError(
                    "No agregues dos veces el mismo insumo. "
                    "Modifica su cantidad en la tabla."
                )

            if not cantidad.is_finite() or cantidad <= 0:
                raise ValueError("Las cantidades deben ser mayores a cero.")

            if not costo.is_finite() or costo < 0:
                raise ValueError("Los costos no pueden ser negativos.")

            ids_agregados.add(id_insumo)

            cursor.execute("""
                SELECT i.id_insumo, i.nombre
                FROM proveedores_insumos pi
                INNER JOIN insumos i
                    ON i.id_insumo = pi.id_insumo
                WHERE pi.id_proveedor = %s
                  AND pi.id_insumo = %s
                  AND i.estado = 'Activo'
            """, (id_proveedor, id_insumo))

            insumo = cursor.fetchone()

            if not insumo:
                raise ValueError(
                    "Uno de los insumos no pertenece al proveedor "
                    "o está inactivo."
                )

            importe = (cantidad * costo).quantize(
                Decimal("0.01"),
                rounding=ROUND_HALF_UP
            )

            subtotal += importe

            detalles.append({
                "id_insumo": id_insumo,
                "cantidad": cantidad,
                "costo_unitario": costo
            })

        subtotal = subtotal.quantize(Decimal("0.01"))

        iva = (subtotal * Decimal("0.16")).quantize(
            Decimal("0.01"),
            rounding=ROUND_HALF_UP
        )

        total = subtotal + iva

        # Crear pedido pendiente. No se modifica el inventario.
        cursor.execute("""
            INSERT INTO compras (
                id_proveedor,
                id_usuario,
                fecha_compra,
                fecha_entrega,
                total,
                observaciones,
                estado
            )
            VALUES (%s, %s, %s, %s, %s, %s, 'Pendiente')
        """, (
            id_proveedor,
            session["id_usuario"],
            fecha_compra,
            fecha_entrega,
            total,
            observaciones or None
        ))

        id_compra = cursor.lastrowid
        folio = f"C-{int(id_compra):05d}"

        observaciones_finales = (
            f"Folio: {folio}\n"
            f"Subtotal: ${subtotal}\n"
            f"IVA (16%): ${iva}\n"
            f"{observaciones}"
        ).strip()

        cursor.execute("""
            UPDATE compras
            SET observaciones = %s
            WHERE id_compra = %s
        """, (observaciones_finales, id_compra))

        # Guardar todos los insumos del pedido.
        cursor.executemany("""
            INSERT INTO detalle_compras (
                id_compra,
                id_insumo,
                cantidad,
                costo_unitario
            )
            VALUES (%s, %s, %s, %s)
        """, [
            (
                id_compra,
                detalle["id_insumo"],
                detalle["cantidad"],
                detalle["costo_unitario"]
            )
            for detalle in detalles
        ])

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": "Pedido registrado correctamente. Está pendiente de recepción.",
            "id_compra": id_compra,
            "folio": folio,
            "subtotal": float(subtotal),
            "iva": float(iva),
            "total": float(total),
            "estado": "Pendiente"
        })

    except ValueError as error:
        if conexion:
            conexion.rollback()
        return error_json(str(error))

    except Exception as error:
        if conexion:
            conexion.rollback()
        print("ERROR CREAR COMPRA PROVEEDOR:", repr(error))
        return error_json("No fue posible registrar el pedido.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()
# =====================================================
# API: HISTORIAL GENERAL DE COMPRAS
# Muestra compras pendientes, registradas y canceladas
# =====================================================

@proveedores_bp.route(
    "/admin/api/proveedores/compras/historial",
    methods=["GET"]
)
def historial_general_compras():

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            SELECT
                c.id_compra,
                c.id_proveedor,
                p.nombre,
                c.fecha_compra,
                c.fecha_entrega,
                c.total,
                c.estado,
                COUNT(DISTINCT dc.id_detalle_compra)
            FROM compras c
            INNER JOIN proveedores p
                ON p.id_proveedor = c.id_proveedor
            LEFT JOIN detalle_compras dc
                ON dc.id_compra = c.id_compra
            GROUP BY
                c.id_compra,
                c.id_proveedor,
                p.nombre,
                c.fecha_compra,
                c.fecha_entrega,
                c.total,
                c.estado
            ORDER BY
                c.fecha_compra DESC,
                c.id_compra DESC
        """)

        compras = []

        for fila in cursor.fetchall():
            compras.append({
                "id_compra": int(fila[0]),
                "folio": f"C-{int(fila[0]):05d}",
                "id_proveedor": int(fila[1]),
                "proveedor": fila[2],
                "fecha_compra": (
                    fila[3].strftime("%Y-%m-%d") if fila[3] else ""
                ),
                "fecha_entrega": (
                    fila[4].strftime("%Y-%m-%d") if fila[4] else ""
                ),
                "total": float(fila[5] or 0),
                "estado": fila[6],
                "cantidad_insumos": int(fila[7] or 0)
            })

        return jsonify({
            "ok": True,
            "compras": compras
        })

    except Exception as error:
        print("ERROR HISTORIAL GENERAL COMPRAS:", repr(error))
        return error_json(
            "No fue posible consultar el historial de compras.",
            500
        )

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()


# =====================================================
# API: LISTAR PEDIDOS PENDIENTES
# =====================================================

@proveedores_bp.route(
    "/admin/api/proveedores/compras/pendientes",
    methods=["GET"]
)
def listar_compras_pendientes():

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            SELECT
                c.id_compra,
                c.id_proveedor,
                p.nombre,
                c.fecha_compra,
                c.fecha_entrega,
                c.total,
                c.observaciones,
                COUNT(dc.id_detalle_compra)
            FROM compras c
            INNER JOIN proveedores p
                ON p.id_proveedor = c.id_proveedor
            LEFT JOIN detalle_compras dc
                ON dc.id_compra = c.id_compra
            WHERE c.estado = 'Pendiente'
            GROUP BY
                c.id_compra, c.id_proveedor, p.nombre,
                c.fecha_compra, c.fecha_entrega,
                c.total, c.observaciones
            ORDER BY c.fecha_compra DESC, c.id_compra DESC
        """)

        compras = []

        for fila in cursor.fetchall():
            compras.append({
                "id_compra": int(fila[0]),
                "folio": f"C-{int(fila[0]):05d}",
                "id_proveedor": int(fila[1]),
                "proveedor": fila[2],
                "fecha_compra": (
                    fila[3].strftime("%Y-%m-%d") if fila[3] else ""
                ),
                "fecha_entrega": (
                    fila[4].strftime("%Y-%m-%d") if fila[4] else ""
                ),
                "total": float(fila[5] or 0),
                "observaciones": fila[6] or "",
                "cantidad_insumos": int(fila[7] or 0)
            })

        return jsonify({
            "ok": True,
            "compras": compras
        })

    except Exception as error:
        print("ERROR PEDIDOS PENDIENTES:", repr(error))
        return error_json("No fue posible consultar los pedidos.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()


# =====================================================
# API: DETALLE DE UN PEDIDO PENDIENTE
# =====================================================

@proveedores_bp.route(
    "/admin/api/proveedores/compras/<int:id_compra>",
    methods=["GET"]
)
def detalle_compra_proveedor(id_compra):

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            SELECT
                c.id_compra,
                c.id_proveedor,
                p.nombre,
                c.estado,
                c.total,
                c.observaciones
            FROM compras c
            INNER JOIN proveedores p
                ON p.id_proveedor = c.id_proveedor
            WHERE c.id_compra = %s
        """, (id_compra,))

        compra = cursor.fetchone()

        if not compra:
            return error_json("Compra no encontrada.", 404)

        cursor.execute("""
            SELECT
                dc.id_insumo,
                i.nombre,
                dc.cantidad,
                dc.costo_unitario,
                u.abreviatura
            FROM detalle_compras dc
            INNER JOIN insumos i
                ON i.id_insumo = dc.id_insumo
            INNER JOIN unidades_medida u
                ON u.id_unidad = i.id_unidad
            WHERE dc.id_compra = %s
            ORDER BY i.nombre
        """, (id_compra,))

        detalles = [{
            "id_insumo": int(f[0]),
            "nombre": f[1],
            "cantidad": float(f[2]),
            "costo_unitario": float(f[3]),
            "unidad": f[4]
        } for f in cursor.fetchall()]

        return jsonify({
            "ok": True,
            "compra": {
                "id_compra": int(compra[0]),
                "folio": f"C-{int(compra[0]):05d}",
                "id_proveedor": int(compra[1]),
                "proveedor": compra[2],
                "estado": compra[3],
                "total": float(compra[4] or 0),
                "observaciones": compra[5] or ""
            },
            "detalles": detalles
        })

    except Exception as error:
        print("ERROR DETALLE COMPRA:", repr(error))
        return error_json("No fue posible consultar el pedido.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()


# =====================================================
# API: CONFIRMAR RECEPCIÓN
# ACTUALIZA INVENTARIO UNA SOLA VEZ
# =====================================================

@proveedores_bp.route(
    "/admin/api/proveedores/compras/<int:id_compra>/recibir",
    methods=["POST"]
)
def recibir_compra_proveedor(id_compra):

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        conexion = obtener_conexion()
        cursor = conexion.cursor()

        # Bloquear el pedido para evitar recibirlo dos veces.
        cursor.execute("""
            SELECT id_compra, estado
            FROM compras
            WHERE id_compra = %s
            FOR UPDATE
        """, (id_compra,))

        compra = cursor.fetchone()

        if not compra:
            return error_json("El pedido no existe.", 404)

        if compra[1] != "Pendiente":
            return error_json(
                "Este pedido ya fue recibido o cancelado."
            )

        cursor.execute("""
            SELECT
                dc.id_insumo,
                dc.cantidad,
                dc.costo_unitario,
                i.nombre
            FROM detalle_compras dc
            INNER JOIN insumos i
                ON i.id_insumo = dc.id_insumo
            WHERE dc.id_compra = %s
            FOR UPDATE
        """, (id_compra,))

        detalles = cursor.fetchall()

        if not detalles:
            raise ValueError("El pedido no tiene insumos registrados.")

        for detalle in detalles:

            id_insumo = int(detalle[0])
            cantidad = Decimal(str(detalle[1]))
            costo = Decimal(str(detalle[2]))
            nombre_insumo = detalle[3]

            # Actualizar existencia y último costo de compra.
            cursor.execute("""
                UPDATE insumos
                SET
                    stock_actual = stock_actual + %s,
                    costo_unitario = %s
                WHERE id_insumo = %s
            """, (
                cantidad,
                costo,
                id_insumo
            ))

            if cursor.rowcount == 0:
                raise ValueError(
                    f"No se encontró el insumo {nombre_insumo}."
                )

            # Registrar movimiento de entrada.
            cursor.execute("""
                INSERT INTO movimientos_inventario (
                    id_insumo,
                    id_usuario,
                    tipo_movimiento,
                    cantidad,
                    motivo
                )
                VALUES (%s, %s, 'Entrada', %s, %s)
            """, (
                id_insumo,
                session["id_usuario"],
                cantidad,
                f"Recepción de compra C-{id_compra:05d}"
            ))

        # Actualizar estado y fecha real de recepción.
        cursor.execute("""
            UPDATE compras
            SET
                estado = 'Registrada',
                fecha_entrega = CURDATE()
            WHERE id_compra = %s
              AND estado = 'Pendiente'
        """, (id_compra,))

        if cursor.rowcount != 1:
            raise ValueError(
                "No se pudo confirmar la recepción del pedido."
            )

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": (
                f"Compra C-{id_compra:05d} recibida correctamente. "
                "El inventario fue actualizado."
            ),
            "estado": "Registrada"
        })

    except ValueError as error:
        if conexion:
            conexion.rollback()
        return error_json(str(error))

    except Exception as error:
        if conexion:
            conexion.rollback()
        print("ERROR RECIBIR COMPRA:", repr(error))
        return error_json("No fue posible recibir la compra.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()


# =====================================================
# API: CANCELAR PEDIDO PENDIENTE
# =====================================================

@proveedores_bp.route(
    "/admin/api/proveedores/compras/<int:id_compra>/cancelar",
    methods=["POST"]
)
def cancelar_compra_proveedor(id_compra):

    if not es_administrador():
        return error_json("No tienes autorización.", 403)

    conexion = cursor = None

    try:
        conexion = obtener_conexion()
        cursor = conexion.cursor()

        cursor.execute("""
            UPDATE compras
            SET estado = 'Cancelada'
            WHERE id_compra = %s
              AND estado = 'Pendiente'
        """, (id_compra,))

        if cursor.rowcount != 1:
            return error_json(
                "El pedido no existe o ya no está pendiente."
            )

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": "El pedido fue cancelado.",
            "estado": "Cancelada"
        })

    except Exception as error:
        if conexion:
            conexion.rollback()
        print("ERROR CANCELAR COMPRA:", repr(error))
        return error_json("No fue posible cancelar el pedido.", 500)

    finally:
        if cursor:
            cursor.close()
        if conexion:
            conexion.close()