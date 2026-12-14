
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
# ABRIR PEDIDO PARA UNA MESA O LUGAR DE BARRA
# ==========================================================

@mesero_bp.route("/api/abrir-pedido", methods=["POST"])
@requiere_mesero
def abrir_pedido():

    datos = request.get_json(silent=True) or {}

    try:

        id_mesa = int(datos.get("id_mesa"))

    except (TypeError, ValueError):

        return respuesta_error(
            "Selecciona una mesa válida."
        )

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        # Verificar que la mesa exista y esté activa.

        cursor.execute("""
            SELECT
                id_mesa,
                nombre_mesa,
                tipo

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
            "Barra"
            if mesa["tipo"] == "Barra"
            else "Mesa"
        )

        # Comprobar que no exista otra cuenta abierta.

        cursor.execute("""
            SELECT 
                id_venta,
                folio,
                nombre_cliente,
                tipo_cuenta

            FROM ventas

            WHERE id_mesa = %s
              AND estado = 'Abierta'

            LIMIT 1

            FOR UPDATE
        """, (id_mesa,))

        cuenta = cursor.fetchone()

        # si ya existe, reutilizala

        if cuenta:
            conexion.commit()
            cursor.close()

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
        cursor.close()

        return jsonify({
            "ok": True,
            "mensaje": "Pedido abierto correctamente.",
            "id_venta": id_venta,
            "folio": folio,
            "nombre_mesa": mesa["nombre_mesa"],
            "tipo_cuenta": tipo_cuenta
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

        # Verificar que el pedido esté abierto.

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

        # Consultar precio y costo directamente de MySQL.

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

        # Revisar si el producto ya está en el pedido.

        cursor.execute("""
            SELECT
                id_detalle_venta,
                cantidad

            FROM detalle_ventas

            WHERE id_venta = %s
              AND id_producto = %s

            LIMIT 1

            FOR UPDATE
        """, (
            id_venta,
            id_producto
        ))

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

        # Recalcular el total de la venta.

        cursor.execute("""
            SELECT COALESCE(SUM(subtotal), 0) AS total

            FROM detalle_ventas

            WHERE id_venta = %s
        """, (id_venta,))

        resultado = cursor.fetchone()

        total = Decimal(str(resultado["total"]))

        cursor.execute("""
            UPDATE ventas

            SET subtotal = %s,
                total = %s

            WHERE id_venta = %s
              AND estado = 'Abierta'
        """, (
            total,
            total,
            id_venta
        ))

        conexion.commit()
        cursor.close()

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
# CONSULTAR DETALLE DE UN PEDIDO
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
            LEFT JOIN mesas m ON m.id_mesa = v.id_mesa
            WHERE v.id_venta = %s
              AND v.estado = 'Abierta'
        """, (id_venta,))

        venta = cursor.fetchone()

        if not venta:
            return respuesta_error(
                "El pedido no existe o ya fue cerrado.",
                404
            )

        cursor.execute("""
            SELECT
                dv.id_detalle_venta,
                dv.id_producto,
                p.nombre,
                dv.cantidad,
                dv.precio_unitario,
                dv.subtotal
            FROM detalle_ventas dv
            INNER JOIN productos p
                ON p.id_producto = dv.id_producto
            WHERE dv.id_venta = %s
            ORDER BY p.nombre
        """, (id_venta,))

        detalles = cursor.fetchall()

        for detalle in detalles:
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
# ACTUALIZAR CANTIDAD O ELIMINAR PRODUCTO
# ==========================================================

@mesero_bp.route("/api/actualizar-producto", methods=["POST"])
@requiere_mesero
def actualizar_producto():

    datos = request.get_json(silent=True) or {}

    try:
        id_venta = int(datos.get("id_venta"))
        id_producto = int(datos.get("id_producto"))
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
            return respuesta_error(
                "El pedido no existe o ya fue cerrado.",
                404
            )

        cursor.execute("""
            SELECT id_detalle_venta, precio_unitario,
                   costo_unitario
            FROM detalle_ventas
            WHERE id_venta = %s
              AND id_producto = %s
            FOR UPDATE
        """, (id_venta, id_producto))

        detalle = cursor.fetchone()

        if not detalle:
            return respuesta_error(
                "El producto no pertenece a este pedido.",
                404
            )

        if cantidad == 0:
            cursor.execute("""
                DELETE FROM detalle_ventas
                WHERE id_detalle_venta = %s
            """, (detalle["id_detalle_venta"],))

        else:
            subtotal = (
                Decimal(str(detalle["precio_unitario"])) * cantidad
            )

            cursor.execute("""
                UPDATE detalle_ventas
                SET cantidad = %s,
                    subtotal = %s
                WHERE id_detalle_venta = %s
            """, (
                cantidad,
                subtotal,
                detalle["id_detalle_venta"]
            ))

        cursor.execute("""
            SELECT COALESCE(SUM(subtotal), 0) AS total
            FROM detalle_ventas
            WHERE id_venta = %s
        """, (id_venta,))

        resultado = cursor.fetchone()
        total = Decimal(str(resultado["total"]))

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
            "mensaje": "Pedido actualizado correctamente.",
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

@mesero_bp.route("/api/cliente", methods=["POST"])
@requiere_mesero
def actualizar_cliente():

    datos = request.get_json(silent=True) or {}

    try:
        id_venta = int(datos.get("id_venta"))
        nombre_cliente = str(
            datos.get("nombre_cliente") or ""
        ).strip()

        if len(nombre_cliente) > 100:
            return respuesta_error(
                "El nombre no puede superar los 100 caracteres."
            )

    except (TypeError, ValueError):
        return respuesta_error(
            "Los datos enviados no son válidos."
        )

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
            nombre_cliente or None,
            id_venta
        ))

        if cursor.rowcount == 0:
            conexion.rollback()
            return respuesta_error(
                "No se encontró una cuenta abierta para actualizar.",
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
            "No fue posible guardar el nombre del cliente.",
            500
        )

    finally:
        if conexion:
            conexion.close()
