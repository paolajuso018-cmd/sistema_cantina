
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


# ==========================================================
# BLUEPRINT BARTENDER
# ==========================================================

bartender_bp = Blueprint(
    "bartender",
    __name__,
    url_prefix="/bartender"
)


# ==========================================================
# VALIDAR ACCESO DEL BARTENDER
# ==========================================================

def requiere_bartender(funcion):

    from functools import wraps

    @wraps(funcion)
    def decorada(*args, **kwargs):

        if "id_usuario" not in session:
            return redirect(url_for("login.login"))

        rol = str(session.get("rol", "")).strip().lower()

        if rol != "bartender":
            abort(403)

        return funcion(*args, **kwargs)

    return decorada


# ==========================================================
# CONEXION A MYSQL
# ==========================================================

def obtener_conexion_segura():

    conexion = obtener_conexion()

    if conexion is None:
        raise Exception("No fue posible conectar con MySQL.")

    return conexion


# ==========================================================
# RESPUESTA DE ERROR
# ==========================================================

def respuesta_error(mensaje, codigo=400):

    return jsonify({
        "ok": False,
        "mensaje": mensaje
    }), codigo


# ==========================================================
# PANTALLA PRINCIPAL
# ==========================================================

@bartender_bp.route("/")
@requiere_bartender
def inicio():

    from routes.administrativo import MENUS_ROLES

    menu = MENUS_ROLES.get("Bartender", [])

    return render_template(
        "bartender/pedidos.html",
        nombre=session.get("nombre", "Bartender"),
        rol=session.get("rol", "Bartender"),
        menu=menu
    )


# ==========================================================
# CONSULTAR PEDIDOS
# ==========================================================

@bartender_bp.route("/api/pedidos")
@requiere_bartender
def api_pedidos():

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        cursor.execute("""
            SELECT

                dep.id_detalle_envio,
                dep.id_envio,
                dep.id_detalle_venta,
                dep.cantidad,
                dep.estado AS estado_producto,

                ep.fecha_envio,
                ep.estado AS estado_envio,
                ep.id_venta,

                v.folio,
                v.tipo_cuenta,
                v.id_mesa,
                v.nombre_cliente,

                m.nombre_mesa,

                dv.id_producto,

                p.nombre AS nombre_producto,
                p.imagen AS imagen_producto,

                r.id_receta

            FROM detalle_envios_pedido dep

            INNER JOIN envios_pedido ep
                ON ep.id_envio = dep.id_envio

            INNER JOIN detalle_ventas dv
                ON dv.id_detalle_venta =
                   dep.id_detalle_venta

            INNER JOIN ventas v
                ON v.id_venta = ep.id_venta

            LEFT JOIN mesas m
                ON m.id_mesa = v.id_mesa

            INNER JOIN productos p
                ON p.id_producto = dv.id_producto

            LEFT JOIN recetas r
                ON r.id_producto = p.id_producto

            WHERE dep.estado IN (
                'Pendiente',
                'En preparacion',
                'Preparado',
                'Entregado'
            )

            ORDER BY
                ep.fecha_envio DESC,
                dep.id_detalle_envio DESC
        """)

        pedidos = cursor.fetchall()

        for pedido in pedidos:

            if pedido["fecha_envio"]:
                pedido["fecha_envio"] = (
                    pedido["fecha_envio"].strftime(
                        "%Y-%m-%d %H:%M:%S"
                    )
                )

            pedido["cantidad"] = int(
                pedido["cantidad"]
            )

        cursor.close()

        return jsonify({
            "ok": True,
            "pedidos": pedidos
        })

    except Exception as error:

        print("ERROR CONSULTAR PEDIDOS BARTENDER:", repr(error))

        return respuesta_error(
            "No fue posible cargar los pedidos.",
            500
        )

    finally:

        if conexion:
            conexion.close()


# ==========================================================
# CONSULTAR DETALLE Y RECETA DE UNA BEBIDA
# ==========================================================

@bartender_bp.route(
    "/api/pedido/<int:id_detalle_envio>"
)
@requiere_bartender
def detalle_pedido(id_detalle_envio):

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        # ------------------------------------------
        # INFORMACION DEL PEDIDO
        # ------------------------------------------

        cursor.execute("""
            SELECT

                dep.id_detalle_envio,
                dep.id_envio,
                dep.cantidad,
                dep.estado AS estado_producto,

                ep.fecha_envio,
                ep.id_venta,

                v.folio,
                v.tipo_cuenta,
                v.nombre_cliente,

                m.nombre_mesa,

                p.id_producto,
                p.nombre AS nombre_producto,
                p.descripcion,
                p.imagen AS imagen_producto,

                r.id_receta,
                r.nombre AS nombre_receta,
                r.porciones,
                r.instrucciones

            FROM detalle_envios_pedido dep

            INNER JOIN envios_pedido ep
                ON ep.id_envio = dep.id_envio

            INNER JOIN detalle_ventas dv
                ON dv.id_detalle_venta =
                   dep.id_detalle_venta

            INNER JOIN ventas v
                ON v.id_venta = ep.id_venta

            LEFT JOIN mesas m
                ON m.id_mesa = v.id_mesa

            INNER JOIN productos p
                ON p.id_producto = dv.id_producto

            LEFT JOIN recetas r
                ON r.id_producto = p.id_producto

            WHERE dep.id_detalle_envio = %s

            LIMIT 1
        """, (id_detalle_envio,))

        pedido = cursor.fetchone()

        if not pedido:

            cursor.close()

            return respuesta_error(
                "No se encontró el pedido solicitado.",
                404
            )

        # ------------------------------------------
        # INGREDIENTES DE LA RECETA
        # ------------------------------------------

        ingredientes = []

        if pedido["id_receta"]:

            cursor.execute("""
                SELECT

                    i.id_insumo,
                    i.nombre AS ingrediente,

                    COALESCE(
                        dr.cantidad_receta,
                        dr.cantidad
                    ) AS cantidad,

                    um.nombre AS unidad,
                    um.abreviatura,
                    dr.id_unidad_receta

                FROM detalle_recetas dr

                INNER JOIN insumos i
                    ON i.id_insumo = dr.id_insumo

                LEFT JOIN unidades_medida um
                    ON um.id_unidad = dr.id_unidad_receta

                WHERE dr.id_receta = %s

                ORDER BY dr.id_detalle_receta
            """, (pedido["id_receta"],))

            ingredientes = cursor.fetchall()

            for ingrediente in ingredientes:

                ingrediente["cantidad"] = float(
                    ingrediente["cantidad"]
                )

        # ------------------------------------------
        # PREPARAR RESPUESTA
        # ------------------------------------------

        if pedido["fecha_envio"]:

            pedido["fecha_envio"] = (
                pedido["fecha_envio"].strftime(
                    "%Y-%m-%d %H:%M:%S"
                )
            )

        pedido["cantidad"] = int(pedido["cantidad"])

        pedido["porciones"] = float(
            pedido["porciones"] or 1
        )

        cursor.close()

        return jsonify({
            "ok": True,
            "pedido": pedido,
            "ingredientes": ingredientes
        })

    except Exception as error:

        print("ERROR DETALLE BARTENDER:", repr(error))

        return respuesta_error(
            "No fue posible consultar la receta.",
            500
        )

    finally:

        if conexion:
            conexion.close()


# ==========================================================
# ACTUALIZAR ESTADO INDIVIDUAL DE UNA BEBIDA
# ==========================================================

@bartender_bp.route(
    "/api/estado",
    methods=["POST"]
)
@requiere_bartender
def actualizar_estado():

    datos = request.get_json(silent=True) or {}

    try:

        id_detalle_envio = int(
            datos.get("id_detalle_envio")
        )

    except (TypeError, ValueError):

        return respuesta_error(
            "El pedido seleccionado no es válido."
        )

    nuevo_estado = str(
        datos.get("estado", "")
    ).strip()

    estados_permitidos = [
        "Pendiente",
        "En preparacion",
        "Preparado",
        "Entregado"
    ]

    if nuevo_estado not in estados_permitidos:

        return respuesta_error(
            "El estado solicitado no es válido."
        )

    conexion = None

    try:

        conexion = obtener_conexion_segura()
        cursor = conexion.cursor(dictionary=True)

        # ------------------------------------------
        # VERIFICAR QUE EXISTA EL DETALLE
        # ------------------------------------------

        cursor.execute("""
            SELECT
                dep.id_detalle_envio,
                dep.id_envio,
                dep.estado

            FROM detalle_envios_pedido dep

            INNER JOIN envios_pedido ep
                ON ep.id_envio = dep.id_envio

            WHERE dep.id_detalle_envio = %s

            FOR UPDATE
        """, (id_detalle_envio,))

        detalle = cursor.fetchone()

        if not detalle:

            conexion.rollback()

            return respuesta_error(
                "No se encontró el producto del pedido.",
                404
            )

        estado_actual = detalle["estado"]

        # ------------------------------------------
        # VALIDAR TRANSICION DE ESTADOS
        # ------------------------------------------

        transiciones = {
            "Pendiente": ["En preparacion"],
            "En preparacion": ["Preparado"],
            "Preparado": ["Entregado"],
            "Entregado": []
        }

        if nuevo_estado != estado_actual:

            if nuevo_estado not in transiciones.get(
                estado_actual, []
            ):

                conexion.rollback()

                return respuesta_error(
                    "No puedes realizar ese cambio de estado."
                )

        # ------------------------------------------
        # ACTUALIZAR PRODUCTO
        # ------------------------------------------

        cursor.execute("""
            UPDATE detalle_envios_pedido

            SET estado = %s

            WHERE id_detalle_envio = %s
        """, (
            nuevo_estado,
            id_detalle_envio
        ))

        id_envio = detalle["id_envio"]

        # ------------------------------------------
        # ACTUALIZAR ESTADO GENERAL DEL ENVIO
        # ------------------------------------------

        cursor.execute("""
            SELECT estado
            FROM detalle_envios_pedido
            WHERE id_envio = %s
        """, (id_envio,))

        estados = [
            fila["estado"]
            for fila in cursor.fetchall()
        ]

        if estados and all(
            estado == "Entregado"
            for estado in estados
        ):

            estado_envio = "Entregado"

        elif estados and all(
            estado in ["Preparado", "Entregado"]
            for estado in estados
        ):

            estado_envio = "Preparado"

        elif "En preparacion" in estados:

            estado_envio = "En preparacion"

        else:

            estado_envio = "Pendiente"

        cursor.execute("""
            UPDATE envios_pedido
            SET estado = %s
            WHERE id_envio = %s
        """, (
            estado_envio,
            id_envio
        ))

        conexion.commit()

        return jsonify({
            "ok": True,
            "mensaje": "Estado actualizado correctamente.",
            "estado_producto": nuevo_estado,
            "estado_envio": estado_envio
        })

    except Exception as error:

        if conexion:
            conexion.rollback()

        print("ERROR ACTUALIZAR ESTADO BARTENDER:", repr(error))

        return respuesta_error(
            "No fue posible actualizar el estado.",
            500
        )

    finally:

        if conexion:
            conexion.close()
