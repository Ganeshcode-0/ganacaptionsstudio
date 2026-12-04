"""
Root-level FastAPI entrypoint for deployment platforms that discover
ASGI applications using the conventional `main:app` import path.

The implementation stays in backend/main.py. This module only re-exports
the existing FastAPI application; it does not create a second app.
"""

from backend.main import app

__all__ = ["app"]
