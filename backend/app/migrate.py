"""Aplica las migraciones SQL pendientes en orden de nombre.

- db/init/*.sql siempre; db/dev/*.sql sólo con APP_ENV=dev.
- Registra archivo y checksum en public.schema_migrations.
- Un advisory lock evita que dos contenedores migren a la vez.
- Una migración ya aplicada cuyo checksum cambió detiene el arranque:
  no se editan migraciones aplicadas; se agrega una nueva.

Uso: python -m app.migrate
"""

import hashlib
import sys
from pathlib import Path

import psycopg

from app.core.config import get_settings

LOCK_ID = 7_310_115  # identificador arbitrario y estable del advisory lock


def _files(base: Path, include_dev: bool) -> list[tuple[str, Path]]:
    found = [(f"init/{p.name}", p) for p in sorted((base / "init").glob("*.sql"))]
    if include_dev:
        found += [(f"dev/{p.name}", p) for p in sorted((base / "dev").glob("*.sql"))]
    return found


def migrate() -> int:
    settings = get_settings()
    base = Path(settings.migrations_dir)
    if not (base / "init").is_dir():
        print(f"[migrate] No existe {base / 'init'}", file=sys.stderr)
        return 1

    with psycopg.connect(settings.database_url, autocommit=True) as conn:
        conn.execute("SELECT pg_advisory_lock(%s)", (LOCK_ID,))
        try:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS public.schema_migrations (
                  archivo     text PRIMARY KEY,
                  checksum    text NOT NULL,
                  aplicado_en timestamptz NOT NULL DEFAULT now()
                )
                """
            )
            applied = {
                row[0]: row[1]
                for row in conn.execute("SELECT archivo, checksum FROM public.schema_migrations")
            }

            pending = 0
            for name, path in _files(base, settings.is_dev):
                sql = path.read_text(encoding="utf-8")
                checksum = hashlib.sha256(sql.encode("utf-8")).hexdigest()
                if name in applied:
                    if applied[name] != checksum:
                        print(
                            f"[migrate] {name} cambió después de aplicarse. "
                            "Agrega una migración nueva en lugar de editarla.",
                            file=sys.stderr,
                        )
                        return 1
                    continue

                print(f"[migrate] aplicando {name}")
                with conn.transaction():
                    conn.execute(sql)
                    conn.execute("SET search_path TO public")
                    conn.execute(
                        "INSERT INTO public.schema_migrations (archivo, checksum) VALUES (%s, %s)",
                        (name, checksum),
                    )
                pending += 1

            print(f"[migrate] listo: {pending} aplicada(s), {len(applied)} previa(s)")
            return 0
        finally:
            conn.execute("SELECT pg_advisory_unlock(%s)", (LOCK_ID,))


if __name__ == "__main__":
    sys.exit(migrate())
