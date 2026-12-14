from flask import (
    Blueprint,
    render_template,
    request,
    jsonify,
    session,
    redirect,
    url_for,
    abort
)

from models.conexion import obtener_conexion
from functools import wraps
from decimal import Decimal
from datetime import datetime
import uuid


# ==========================================================
# BLUEPRINT DEL MESERO
# ==========================================================

mesero_bp = Blueprint(
    "mesero",
    __name__,
    url_prefix="/mesero"
)


# ==========================================================
# VALIDAR ACCESO
# ==========================================================

def requiere_mesero(funcion):

    @wraps(funcion)
    def decorada(*args, **kwargs):

        if "id_usuario" not in session:
            return redirect(url_for("login.login"))

        rol = str(session.get("rol", "")).strip().lower()

        if rol != "mesero":
            abort(403)

        return funcion(*args, **kwargs)

    return decorada


def obtener_conexion_segura():

    conexion = obtener_conexion()

    if conexion is None:
        raise Exception("No fue posible conectar con MySQL.")

    return conexion


def respuesta_error(mensaje, codigo=400):

    return jsonify({
        "ok": False,
        "mensaje": mensaje
    }), codigo


# ==========================================================
# PÁGINA PRINCIPAL DEL MESERO
# ==========================================================

@mesero_bp.route("/")
@requiere_mesero
def inicio():

    from routes.administrativo import MENUS_ROLES

    menu = MENUS_ROLES.get("Mesero", [])

    return render_template(
        "mesero/tomar_pedido.html",
        nombre=session.get("nombre", "Mesero"),
        rol=session.get("rol", "Mesero"),
        menu=menu
    )


# ==========================================================
# CONSULTAR MESAS
# ==========================================================

@mesero_bp.route("/api/mesas")
@requiere_mesero
def api_mesas():

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        cursor.execute("""
            SELECT
                m.id_mesa,
                m.nombre_mesa,
                m.capacidad,
                m.tipo,
                m.estado,

                v.id_venta,
                v.folio,
                v.nombre_cliente,

                CASE
                    WHEN v.id_venta IS NOT NULL THEN 'Ocupada'
                    ELSE 'Disponible'
                END AS disponibilidad

            FROM mesas m

            LEFT JOIN ventas v
                ON v.id_mesa = m.id_mesa
                AND v.estado = 'Abierta'

            WHERE m.estado = 'Activa'

            ORDER BY
                CASE
                    WHEN m.tipo = 'Barra' THEN 2
                    ELSE 1
                END,
                m.id_mesa
        """)

        mesas = cursor.fetchall()
        cursor.close()

        return jsonify({
            "ok": True,
            "mesas": mesas
        })

    except Exception as error:

        print("ERROR CONSULTAR MESAS:", repr(error))

        return respuesta_error(
            "No fue posible cargar las mesas.",
            500
        )

    finally:

        if conexion:
            conexion.close()


# ==========================================================
# CONSULTAR PRODUCTOS Y CATEGORÍAS
# ==========================================================

@mesero_bp.route("/api/productos")
@requiere_mesero
def api_productos():

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        cursor.execute("""
            SELECT
                p.id_producto,
                p.codigo,
                p.nombre,
                p.descripcion,
                p.imagen,
                p.precio_venta,
                p.id_categoria,
                c.nombre AS categoria

            FROM productos p

            INNER JOIN categorias_productos c
                ON c.id_categoria = p.id_categoria

            WHERE p.estado = 'Activo'

            ORDER BY c.nombre, p.nombre
        """)

        productos = cursor.fetchall()

        for producto in productos:
            producto["precio_venta"] = float(
                producto["precio_venta"]
            )

        cursor.execute("""
            SELECT DISTINCT
                c.id_categoria,
                c.nombre

            FROM categorias_productos c

            INNER JOIN productos p
                ON p.id_categoria = c.id_categoria

            WHERE p.estado = 'Activo'

            ORDER BY c.nombre
        """)

        categorias = cursor.fetchall()

        cursor.close()

        return jsonify({
            "ok": True,
            "productos": productos,
            "categorias": categorias
        })

    except Exception as error:

        print("ERROR CONSULTAR PRODUCTOS:", repr(error))

        return respuesta_error(
            "No fue posible cargar los productos.",
            500
        )

    finally:

        if conexion:
            conexion.close()


# ==========================================================
# ABRIR O RECUPERAR PEDIDO
# ==========================================================

@mesero_bp.route("/api/abrir-pedido", methods=["POST"])
@requiere_mesero
def abrir_pedido():

    datos = request.get_json(silent=True) or {}

    try:
        id_mesa = int(datos.get("id_mesa"))
    except (TypeError, ValueError):
        return respuesta_error("Selecciona una mesa válida.")

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        cursor.execute("""
            SELECT id_mesa, nombre_mesa, tipo
            FROM mesas
            WHERE id_mesa = %s
              AND estado = 'Activa'
            FOR UPDATE
        """, (id_mesa,))

        mesa = cursor.fetchone()

        if not mesa:
            conexion.rollback()
            return respuesta_error(
                "La mesa no existe o está inactiva.",
                404
            )

        tipo_cuenta = (
            "Barra" if mesa["tipo"] == "Barra" else "Mesa"
        )

        # Recuperar una cuenta abierta si ya existe.
        cursor.execute("""
            SELECT
                id_venta,
                folio,
                nombre_cliente,
                tipo_cuenta
            FROM ventas
            WHERE id_mesa = %s
              AND estado = 'Abierta'
            ORDER BY id_venta DESC
            LIMIT 1
            FOR UPDATE
        """, (id_mesa,))

        cuenta = cursor.fetchone()

        if cuenta:

            conexion.commit()

            return jsonify({
                "ok": True,
                "mensaje": "Se recuperó la cuenta abierta.",
                "id_venta": cuenta["id_venta"],
                "folio": cuenta["folio"],
                "nombre_mesa": mesa["nombre_mesa"],
                "nombre_cliente": cuenta["nombre_cliente"],
                "tipo_cuenta": cuenta["tipo_cuenta"],
                "cuenta_existente": True
            })

        folio = (
            "LC-"
            + datetime.now().strftime("%y%m%d")
            + "-"
            + uuid.uuid4().hex[:6].upper()
        )

        cursor.execute("""
            INSERT INTO ventas (
                id_usuario,
                tipo_cuenta,
                id_mesa,
                nombre_cliente,
                folio,
                subtotal,
                total,
                metodo_pago,
                estado
            )
            VALUES (
                %s, %s, %s, NULL, %s,
                0.00, 0.00, NULL, 'Abierta'
            )
        """, (
            session["id_usuario"],
            tipo_cuenta,
            id_mesa,
            folio
        ))

        id_venta = cursor.lastrowid

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": "Pedido abierto correctamente.",
            "id_venta": id_venta,
            "folio": folio,
            "nombre_mesa": mesa["nombre_mesa"],
            "tipo_cuenta": tipo_cuenta,
            "cuenta_existente": False
        })

    except Exception as error:

        if conexion:
            conexion.rollback()

        print("ERROR ABRIR PEDIDO:", repr(error))

        return respuesta_error(
            "No fue posible abrir el pedido.",
            500
        )

    finally:

        if conexion:
            conexion.close()


# ==========================================================
# AGREGAR PRODUCTO AL PEDIDO
# ==========================================================

@mesero_bp.route("/api/agregar-producto", methods=["POST"])
@requiere_mesero
def agregar_producto():

    datos = request.get_json(silent=True) or {}

    try:
        id_venta = int(datos.get("id_venta"))
        id_producto = int(datos.get("id_producto"))
        cantidad = int(datos.get("cantidad", 1))

        if cantidad < 1:
            return respuesta_error(
                "La cantidad debe ser mayor que cero."
            )

    except (TypeError, ValueError):
        return respuesta_error(
            "Los datos del producto no son válidos."
        )

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        cursor.execute("""
            SELECT id_venta
            FROM ventas
            WHERE id_venta = %s
              AND estado = 'Abierta'
            FOR UPDATE
        """, (id_venta,))

        venta = cursor.fetchone()

        if not venta:
            conexion.rollback()
            return respuesta_error(
                "El pedido no existe o ya fue cerrado.",
                404
            )

        cursor.execute("""
            SELECT
                id_producto,
                precio_venta,
                costo_preparacion
            FROM productos
            WHERE id_producto = %s
              AND estado = 'Activo'
        """, (id_producto,))

        producto = cursor.fetchone()

        if not producto:
            conexion.rollback()
            return respuesta_error(
                "El producto no existe o está inactivo.",
                404
            )

        precio = Decimal(str(producto["precio_venta"]))
        costo = Decimal(str(producto["costo_preparacion"] or 0))

        cursor.execute("""
            SELECT id_detalle_venta, cantidad
            FROM detalle_ventas
            WHERE id_venta = %s
              AND id_producto = %s
            LIMIT 1
            FOR UPDATE
        """, (id_venta, id_producto))

        detalle = cursor.fetchone()

        if detalle:

            nueva_cantidad = detalle["cantidad"] + cantidad
            subtotal = precio * nueva_cantidad

            cursor.execute("""
                UPDATE detalle_ventas
                SET cantidad = %s,
                    precio_unitario = %s,
                    costo_unitario = %s,
                    subtotal = %s
                WHERE id_detalle_venta = %s
            """, (
                nueva_cantidad,
                precio,
                costo,
                subtotal,
                detalle["id_detalle_venta"]
            ))

        else:

            subtotal = precio * cantidad

            cursor.execute("""
                INSERT INTO detalle_ventas (
                    id_venta,
                    id_producto,
                    cantidad,
                    precio_unitario,
                    costo_unitario,
                    subtotal
                )
                VALUES (%s, %s, %s, %s, %s, %s)
            """, (
                id_venta,
                id_producto,
                cantidad,
                precio,
                costo,
                subtotal
            ))

        cursor.execute("""
            SELECT COALESCE(SUM(subtotal), 0) AS total
            FROM detalle_ventas
            WHERE id_venta = %s
        """, (id_venta,))

        total = Decimal(str(cursor.fetchone()["total"]))

        cursor.execute("""
            UPDATE ventas
            SET subtotal = %s,
                total = %s
            WHERE id_venta = %s
              AND estado = 'Abierta'
        """, (total, total, id_venta))

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": "Producto agregado correctamente.",
            "total": float(total)
        })

    except Exception as error:

        if conexion:
            conexion.rollback()

        print("ERROR AGREGAR PRODUCTO MESERO:", repr(error))

        return respuesta_error(
            "No fue posible agregar el producto.",
            500
        )

    finally:

        if conexion:
            conexion.close()


# ==========================================================
# CONSULTAR DETALLE DEL PEDIDO
# ==========================================================

@mesero_bp.route("/api/pedido/<int:id_venta>")
@requiere_mesero
def consultar_pedido(id_venta):

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        cursor.execute("""
            SELECT
                v.id_venta,
                v.folio,
                v.nombre_cliente,
                v.subtotal,
                v.total,
                v.estado,
                m.nombre_mesa
            FROM ventas v
            LEFT JOIN mesas m
                ON m.id_mesa = v.id_mesa
            WHERE v.id_venta = %s
              AND v.estado = 'Abierta'
        """, (id_venta,))

        venta = cursor.fetchone()

        if not venta:
            return respuesta_error(
                "El pedido no existe o ya fue cerrado.",
                404
            )

        # Consultar solamente las cantidades que aún no se envían.
        cursor.execute("""
            SELECT
                dv.id_detalle_venta,
                dv.id_producto,
                p.nombre,

                (
                    dv.cantidad - COALESCE((
                        SELECT SUM(dep.cantidad)
                        FROM detalle_envios_pedido dep
                        INNER JOIN envios_pedido ep
                            ON ep.id_envio = dep.id_envio
                        WHERE dep.id_detalle_venta =
                              dv.id_detalle_venta
                          AND ep.estado <> 'Cancelado'
                    ), 0)
                ) AS cantidad,

                dv.precio_unitario,

                (
                    dv.precio_unitario * (
                        dv.cantidad - COALESCE((
                            SELECT SUM(dep.cantidad)
                            FROM detalle_envios_pedido dep
                            INNER JOIN envios_pedido ep
                                ON ep.id_envio = dep.id_envio
                            WHERE dep.id_detalle_venta =
                                  dv.id_detalle_venta
                              AND ep.estado <> 'Cancelado'
                        ), 0)
                    )
                ) AS subtotal

            FROM detalle_ventas dv

            INNER JOIN productos p
                ON p.id_producto = dv.id_producto

            WHERE dv.id_venta = %s

            HAVING cantidad > 0

            ORDER BY p.nombre
        """, (id_venta,))

        detalles = cursor.fetchall()

        for detalle in detalles:
            detalle["cantidad"] = int(detalle["cantidad"])
            detalle["precio_unitario"] = float(
                detalle["precio_unitario"]
            )
            detalle["subtotal"] = float(detalle["subtotal"])

        venta["subtotal"] = float(venta["subtotal"])
        venta["total"] = float(venta["total"])

        return jsonify({
            "ok": True,
            "venta": venta,
            "productos": detalles
        })

    except Exception as error:

        print("ERROR CONSULTAR PEDIDO:", repr(error))

        return respuesta_error(
            "No fue posible consultar el pedido.",
            500
        )

    finally:

        if conexion:
            conexion.close()

# ==========================================================
# ACTUALIZAR CANTIDAD DE PRODUCTO
# ==========================================================

@mesero_bp.route(
    "/api/actualizar-producto",
    methods=["POST"]
)
@requiere_mesero
def actualizar_producto():

    datos = request.get_json(silent=True) or {}

    try:
        id_venta = int(datos.get("id_venta"))
        id_detalle = int(datos.get("id_detalle_venta"))
        cantidad = int(datos.get("cantidad"))

        if cantidad < 0:
            return respuesta_error(
                "La cantidad no puede ser negativa."
            )

    except (TypeError, ValueError):
        return respuesta_error(
            "Los datos enviados no son válidos."
        )

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        cursor.execute("""
            SELECT id_venta
            FROM ventas
            WHERE id_venta = %s
              AND estado = 'Abierta'
            FOR UPDATE
        """, (id_venta,))

        venta = cursor.fetchone()

        if not venta:
            conexion.rollback()
            return respuesta_error(
                "La cuenta no existe o ya fue cerrada.",
                404
            )

        cursor.execute("""
            SELECT
                id_detalle_venta,
                cantidad
            FROM detalle_ventas
            WHERE id_detalle_venta = %s
              AND id_venta = %s
            FOR UPDATE
        """, (id_detalle, id_venta))

        detalle = cursor.fetchone()

        if not detalle:
            conexion.rollback()
            return respuesta_error(
                "El producto no pertenece a esta cuenta.",
                404
            )

        # Consultar cuántas unidades ya fueron enviadas.
        cursor.execute("""
            SELECT COALESCE(SUM(dep.cantidad), 0) AS enviadas

            FROM detalle_envios_pedido dep

            INNER JOIN envios_pedido ep
                ON ep.id_envio = dep.id_envio

            WHERE dep.id_detalle_venta = %s
              AND ep.estado <> 'Cancelado'
        """, (id_detalle,))

        enviadas = int(cursor.fetchone()["enviadas"])

        if cantidad < enviadas:
            conexion.rollback()

            return respuesta_error(
                "No puedes reducir la cantidad por debajo "
                "de las unidades que ya fueron enviadas."
            )

        if cantidad == 0:

            cursor.execute("""
                DELETE FROM detalle_ventas
                WHERE id_detalle_venta = %s
                  AND id_venta = %s
            """, (id_detalle, id_venta))

        else:

            cursor.execute("""
                SELECT
                    precio_unitario,
                    costo_unitario
                FROM detalle_ventas
                WHERE id_detalle_venta = %s
            """, (id_detalle,))

            precios = cursor.fetchone()

            subtotal = (
                Decimal(str(precios["precio_unitario"]))
                * cantidad
            )

            cursor.execute("""
                UPDATE detalle_ventas
                SET cantidad = %s,
                    subtotal = %s
                WHERE id_detalle_venta = %s
                  AND id_venta = %s
            """, (
                cantidad,
                subtotal,
                id_detalle,
                id_venta
            ))

        # Recalcular el total de la cuenta.
        cursor.execute("""
            SELECT COALESCE(SUM(subtotal), 0) AS total
            FROM detalle_ventas
            WHERE id_venta = %s
        """, (id_venta,))

        total = Decimal(str(cursor.fetchone()["total"]))

        cursor.execute("""
            UPDATE ventas
            SET subtotal = %s,
                total = %s
            WHERE id_venta = %s
        """, (total, total, id_venta))

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": "Producto actualizado correctamente.",
            "total": float(total)
        })

    except Exception as error:

        if conexion:
            conexion.rollback()

        print("ERROR ACTUALIZAR PRODUCTO:", repr(error))

        return respuesta_error(
            "No fue posible actualizar el producto.",
            500
        )

    finally:

        if conexion:
            conexion.close()


# ==========================================================
# ACTUALIZAR NOMBRE DEL CLIENTE
# ==========================================================

@mesero_bp.route(
    "/api/cliente",
    methods=["POST"]
)
@requiere_mesero
def actualizar_cliente():

    datos = request.get_json(silent=True) or {}

    try:
        id_venta = int(datos.get("id_venta"))
    except (TypeError, ValueError):
        return respuesta_error(
            "La cuenta no es válida."
        )

    nombre_cliente = (
        datos.get("nombre_cliente") or ""
    ).strip()

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor()

        cursor.execute("""
            UPDATE ventas
            SET nombre_cliente = %s
            WHERE id_venta = %s
              AND estado = 'Abierta'
        """, (
            nombre_cliente if nombre_cliente else None,
            id_venta
        ))

        if cursor.rowcount == 0:

            cursor.execute("""
                SELECT id_venta
                FROM ventas
                WHERE id_venta = %s
                  AND estado = 'Abierta'
            """, (id_venta,))

            if not cursor.fetchone():
                conexion.rollback()

                return respuesta_error(
                    "La cuenta no existe o ya fue cerrada.",
                    404
                )

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": "Nombre del cliente actualizado."
        })

    except Exception as error:

        if conexion:
            conexion.rollback()

        print("ERROR ACTUALIZAR CLIENTE:", repr(error))

        return respuesta_error(
            "No fue posible actualizar el cliente.",
            500
        )

    finally:

        if conexion:
            conexion.close()


# ==========================================================
# ENVIAR PEDIDO AL BARTENDER
# ==========================================================

@mesero_bp.route(
    "/api/enviar-pedido",
    methods=["POST"]
)
@requiere_mesero
def enviar_pedido():

    datos = request.get_json(silent=True) or {}

    try:
        id_venta = int(datos.get("id_venta"))
    except (TypeError, ValueError):
        return respuesta_error(
            "La cuenta no es válida."
        )

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        # Verificar que la cuenta siga abierta.
        cursor.execute("""
            SELECT id_venta, folio
            FROM ventas
            WHERE id_venta = %s
              AND estado = 'Abierta'
            FOR UPDATE
        """, (id_venta,))

        venta = cursor.fetchone()

        if not venta:
            conexion.rollback()

            return respuesta_error(
                "La cuenta no existe o ya fue cerrada.",
                404
            )

        # Obtener productos que todavía tienen unidades
        # pendientes de enviar.
        cursor.execute("""
            SELECT
                dv.id_detalle_venta,
                dv.cantidad,

                COALESCE((
                    SELECT SUM(dep.cantidad)

                    FROM detalle_envios_pedido dep

                    INNER JOIN envios_pedido ep
                        ON ep.id_envio = dep.id_envio

                    WHERE dep.id_detalle_venta =
                          dv.id_detalle_venta

                      AND ep.estado <> 'Cancelado'

                ), 0) AS cantidad_enviada

            FROM detalle_ventas dv

            WHERE dv.id_venta = %s

            FOR UPDATE
        """, (id_venta,))

        detalles = cursor.fetchall()

        productos_pendientes = []

        for detalle in detalles:

            cantidad_actual = int(detalle["cantidad"])
            cantidad_enviada = int(
                detalle["cantidad_enviada"]
            )

            pendiente = (
                cantidad_actual - cantidad_enviada
            )

            if pendiente > 0:

                productos_pendientes.append({
                    "id_detalle_venta":
                        detalle["id_detalle_venta"],

                    "cantidad": pendiente
                })

        if not productos_pendientes:

            conexion.rollback()

            return respuesta_error(
                "No hay productos nuevos para enviar."
            )

        # Crear el registro del envío.
        cursor.execute("""
            INSERT INTO envios_pedido (
                id_venta,
                id_usuario,
                estado
            )
            VALUES (%s, %s, 'Pendiente')
        """, (
            id_venta,
            session["id_usuario"]
        ))

        id_envio = cursor.lastrowid

        # Registrar únicamente las cantidades nuevas.
        for producto in productos_pendientes:

            cursor.execute("""
                INSERT INTO detalle_envios_pedido (
                    id_envio,
                    id_detalle_venta,
                    cantidad,
                    estado
                )
                VALUES (%s, %s, %s, 'Pendiente')
            """, (
                id_envio,
                producto["id_detalle_venta"],
                producto["cantidad"]
            ))

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": "Pedido enviado correctamente al Bartender.",
            "id_envio": id_envio,
            "folio": venta["folio"],
            "productos_enviados": len(
                productos_pendientes
            )
        })

    except Exception as error:

        if conexion:
            conexion.rollback()

        print("ERROR ENVIAR PEDIDO:", repr(error))

        return respuesta_error(
            "No fue posible enviar el pedido.",
            500
        )

    finally:

        if conexion:
            conexion.close()
