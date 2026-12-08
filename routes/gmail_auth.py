import hmac
import html
import secrets

from flask import (
    Blueprint,
    current_app,
    request,
    session,
    redirect,
    url_for
)

from google_auth_oauthlib.flow import Flow


gmail_auth_bp = Blueprint("gmail_auth", __name__)

GMAIL_SCOPE = [
    "https://www.googleapis.com/auth/gmail.send"
]


def crear_flujo():

    client_id = current_app.config.get("GMAIL_CLIENT_ID")
    client_secret = current_app.config.get("GMAIL_CLIENT_SECRET")

    if not client_id or not client_secret:
        raise ValueError("Faltan las credenciales OAuth de Gmail.")

    configuracion = {
        "web": {
            "client_id": client_id,
            "client_secret": client_secret,
            "auth_uri": "https://accounts.google.com/o/oauth2/auth",
            "token_uri": "https://oauth2.googleapis.com/token",
            "redirect_uris": [
                current_app.config["GMAIL_REDIRECT_URI"]
            ]
        }
    }

    flow = Flow.from_client_config(
        configuracion,
        scopes=GMAIL_SCOPE
    )

    flow.redirect_uri = current_app.config["GMAIL_REDIRECT_URI"]

    return flow


# ==========================================
# INICIAR AUTORIZACIÓN
# ==========================================

@gmail_auth_bp.route("/gmail/autorizar", methods=["GET", "POST"])
def autorizar_gmail():

    if request.method == "GET":

        return """
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Autorizar Gmail - La Cantina</title>
        </head>
        <body style="font-family:Arial;max-width:500px;margin:60px auto;padding:20px">
            <h2>Autorización de Gmail</h2>
            <p>Introduce tu clave de configuración para continuar.</p>
            <form method="POST">
                <input type="password" name="setup_key"
                    placeholder="Clave de configuración"
                    required style="width:100%;padding:12px;box-sizing:border-box">
                <button type="submit"
                    style="margin-top:15px;padding:12px 20px">
                    Autorizar Gmail
                </button>
            </form>
        </body>
        </html>
        """

    clave_configurada = current_app.config.get("GMAIL_SETUP_KEY")
    clave_recibida = request.form.get("setup_key", "")

    if not clave_configurada or not hmac.compare_digest(
        clave_recibida,
        clave_configurada
    ):
        return "Acceso no autorizado.", 403

    try:

        flow = crear_flujo()

        # Generar clave temporal PKCE
        flow.code_verifier = secrets.token_urlsafe(64)

        url_autorizacion, state = flow.authorization_url(
            access_type="offline",
            include_granted_scopes="true",
            prompt="consent"
        )

        # Guardar los datos necesarios para el callback
        session["gmail_oauth_state"] = state
        session["gmail_code_verifier"] = flow.code_verifier

        return redirect(url_autorizacion)

    except Exception as error:

        current_app.logger.exception(
            "ERROR AL INICIAR AUTORIZACIÓN DE GMAIL"
        )

        return "No se pudo iniciar la autorización. Revisa los registros.", 500


# ==========================================
# RESPUESTA DE GOOGLE
# ==========================================

@gmail_auth_bp.route("/oauth2callback")
def callback_gmail():

    if request.args.get("error"):
        return "Google canceló o rechazó la autorización.", 400

    estado_guardado = session.pop("gmail_oauth_state", None)
    estado_recibido = request.args.get("state")

    if not estado_guardado or not estado_recibido:
        return "La sesión de autorización no es válida. Intenta nuevamente.", 400

    if not hmac.compare_digest(estado_guardado, estado_recibido):
        return "El estado de autorización no coincide.", 400

    try:

        # Recuperar la clave temporal PKCE
        code_verifier = session.pop("gmail_code_verifier", None)

        if not code_verifier:
            return (
                "No se encontró la clave de seguridad PKCE. "
                "Inicia nuevamente la autorización.",
                400
            )

        flow = crear_flujo()

        # Restaurar la clave original del primer flujo
        flow.code_verifier = code_verifier

        codigo = request.args.get("code")

        if not codigo:
            return "Google no proporcionó el código de autorización.", 400

        flow.fetch_token(code=codigo)

        credenciales = flow.credentials

        refresh_token = credenciales.refresh_token

        if not refresh_token:
            return (
                "Google no devolvió un refresh token. "
                "Revisa el consentimiento y vuelve a autorizar.",
                400
            )

        # Mostrar el token una sola vez para guardarlo en Railway.
        token_seguro = html.escape(refresh_token)

        return f"""
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Gmail autorizado</title>
        </head>
        <body style="font-family:Arial;max-width:750px;margin:40px auto;padding:20px">
            <h2>Gmail autorizado correctamente</h2>

            <p>
                Copia el siguiente token y guárdalo en Railway
                como GMAIL_REFRESH_TOKEN.
            </p>

            <textarea readonly
                style="width:100%;height:120px;box-sizing:border-box">{token_seguro}</textarea>

            <p>
                Este token es privado. No lo compartas ni lo publiques.
            </p>
        </body>
        </html>
        """

    except Exception:

        current_app.logger.exception(
            "ERROR EN LA AUTORIZACIÓN DE GMAIL"
        )

        return "No se pudo completar la autorización. Revisa los registros.", 500
