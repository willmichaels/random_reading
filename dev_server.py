"""
Local development server: serves the API from app.py plus the static files in public/
(on Vercel, public/ is served by the platform, so this file is only for local use).

    python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
    .venv/bin/python dev_server.py

Then open http://localhost:8000. Local accounts/data are stored in data/ (JSON files).
"""

from pathlib import Path

import uvicorn
from fastapi.staticfiles import StaticFiles

from app import app

app.mount("/", StaticFiles(directory=Path(__file__).parent / "public", html=True), name="public")

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
