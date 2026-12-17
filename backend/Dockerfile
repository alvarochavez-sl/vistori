# Contexto de build: la raíz del repositorio (necesita backend/ y db/)

# ---------- base ----------
FROM python:3.13-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 MIGRATIONS_DIR=/srv/db
WORKDIR /srv
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# ---------- dev: código y SQL montados como volumen, uvicorn con reload ----------
FROM base AS dev
RUN mkdir -p /srv/archivos
# Recarga con cambios en app/**/*.py y en db/**/*.sql; al arrancar en dev, la app aplica las migraciones pendientes
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload", "--reload-dir", "app", "--reload-dir", "/srv/db", "--reload-include", "*.sql"]

# ---------- prod: código copiado, migraciones antes de iniciar ----------
FROM base AS prod
COPY backend/app ./app
COPY db ./db
COPY backend/entrypoint.sh .
RUN chmod +x entrypoint.sh && useradd --create-home vistori \
 && mkdir -p /srv/archivos && chown vistori /srv/archivos
USER vistori
CMD ["./entrypoint.sh"]
