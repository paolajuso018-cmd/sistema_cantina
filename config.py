
import os
from dotenv import load_dotenv

load_dotenv()


class Config:

    # ==================================
    # SEGURIDAD
    # ==================================

    SECRET_KEY = os.getenv("SECRET_KEY")

    # ==================================
    # BASE DE DATOS MYSQL
    # ==================================

    MYSQL_HOST = os.getenv("DB_HOST")
    MYSQL_PORT = int(os.getenv("DB_PORT", 3306))
    MYSQL_USER = os.getenv("DB_USER")
    MYSQL_PASSWORD = os.getenv("DB_PASSWORD")
    MYSQL_DATABASE = os.getenv("DB_NAME")

    # ==================================
    # CONFIGURACIÓN ANTERIOR DE CORREO
    # ==================================

    MAIL_SERVER = os.getenv("MAIL_SERVER", "smtp.gmail.com")
    MAIL_PORT = int(os.getenv("MAIL_PORT", 587))
    MAIL_USERNAME = os.getenv("MAIL_USERNAME")
    MAIL_PASSWORD = os.getenv("MAIL_PASSWORD")

    MAIL_DEFAULT_SENDER = (
        os.getenv("MAIL_DEFAULT_SENDER")
        or os.getenv("MAIL_USERNAME")
    )

    # ==================================
    # GMAIL API - OAUTH 2.0
    # ==================================

    GMAIL_CLIENT_ID = os.getenv("GMAIL_CLIENT_ID")
    GMAIL_CLIENT_SECRET = os.getenv("GMAIL_CLIENT_SECRET")

    GMAIL_SENDER = os.getenv("GMAIL_SENDER")

    GMAIL_REDIRECT_URI = os.getenv(
        "GMAIL_REDIRECT_URI",
        "https://sistemacantina-cantina.up.railway.app/oauth2callback"
    )

    GMAIL_REFRESH_TOKEN = os.getenv("GMAIL_REFRESH_TOKEN")

    # Protección temporal para autorizar Gmail
    GMAIL_SETUP_KEY = os.getenv("GMAIL_SETUP_KEY")
