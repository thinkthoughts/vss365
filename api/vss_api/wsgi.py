"""WSGI entry point for gunicorn: vss_api.wsgi:application (configuration from environment)."""
from .app import create_app

application = create_app()
