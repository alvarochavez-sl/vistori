"""Correo de avisos por SMTP. Sin SMTP_HOST no se envía nada: los avisos quedan en la app."""

import logging
import smtplib
from email.message import EmailMessage

from app.core.config import get_settings

log = logging.getLogger("vistori.correo")


def _dinero(v) -> str:
    return "sin costo capturado" if v is None else f"${float(v):,.2f}"


def asunto_y_frase(n: dict) -> tuple[str, str]:
    """El asunto y la primera frase del correo según el evento."""
    folio, actor, paso = n["folio"], n.get("actor") or "Alguien", n.get("paso") or "el paso"
    frases = {
        "enviada": (f"{folio} enviada", "Tu solicitud se envió y ya está en aprobación."),
        "paso_pendiente": (f"{folio} espera tu respuesta", f"Te toca resolver: {paso}."),
        "aprobar": (f"{folio}: {paso} aprobada", f"{actor} aprobó {paso}. Sigue al siguiente nivel."),
        "aprobada": (f"{folio} aprobada", "Tu solicitud tiene todas las aprobaciones."),
        "aviso_gmc": (f"{folio} aprobada (aviso)", "Se aprobó una solicitud de Garantía Extendida o Mazda Care."),
        "devolver": (f"{folio} devuelta para corrección", f"{actor} la devolvió: {n.get('comentario') or ''}"),
        "rechazar": (f"{folio} rechazada", f"{actor} la rechazó: {n.get('comentario') or ''}"),
        "hecho": (f"{folio}: {paso} hecho", f"{actor} marcó como hecho: {paso}."),
        "certificado": (f"{folio}: certificado Mazda Care {n.get('comentario') or ''}".strip(),
                        f"{actor} emitió el certificado Mazda Care ({n.get('comentario') or 'sin folio'})."),
        "cerrada": (f"{folio} cerrada", "La solicitud terminó todos sus pasos."),
        "cancelada": (f"{folio} cancelada", f"{actor} canceló la solicitud; ya no necesita tu respuesta."),
        "recordatorio": (f"Recordatorio: {folio} sigue esperando", f"{paso} sigue pendiente de tu respuesta."),
        "escalado": (f"{folio} escalada a ti como suplente", f"{paso} lleva días sin respuesta; como suplente ya puedes resolverla."),
    }
    return frases.get(n["evento"], (f"{folio}: {n['evento']}", "Hay una novedad en la solicitud."))


def mensaje(n: dict) -> EmailMessage:
    """Cada aviso incluye folio, tipo y subtipo, cliente, costo total y un enlace (reglas, Notificaciones)."""
    s = get_settings()
    asunto, frase = asunto_y_frase(n)
    caso = f"{n['tipo']} · {n['subtipo']}" if n.get("subtipo") else n["tipo"]
    enlace = f"{s.frontend_url.rstrip('/')}/solicitudes/{n['solicitud_id']}"
    cuerpo = "\n".join(
        [
            f"Hola, {n['destinatario'].split(' ')[0]}:",
            "",
            frase,
            "",
            f"Folio: {n['folio']}",
            f"Solicitud: {caso}",
            f"Cliente: {n.get('cliente_nombre') or 'sin capturar'}",
            f"Costo total: {_dinero(n.get('costo_total'))}",
            "",
            f"Ábrela aquí: {enlace}",
            "",
            "Vistori",
        ]
    )
    m = EmailMessage()
    m["Subject"] = f"[Vistori] {asunto}"
    m["From"] = s.smtp_from or s.smtp_user
    m["To"] = n["correo"]
    m.set_content(cuerpo)
    return m


def enviar(mensajes: list[EmailMessage]) -> list[str | None]:
    """Envía en una sola conexión; regresa el error de cada mensaje (None = enviado)."""
    s = get_settings()
    errores: list[str | None] = []
    try:
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=20) as smtp:
            if s.smtp_tls:
                smtp.starttls()
            if s.smtp_user:
                smtp.login(s.smtp_user, s.smtp_password)
            for m in mensajes:
                try:
                    smtp.send_message(m)
                    errores.append(None)
                except smtplib.SMTPException as e:
                    errores.append(str(e))
    except (OSError, smtplib.SMTPException) as e:
        log.warning("No se pudo conectar al SMTP: %s", e)
        return [str(e)] * len(mensajes)
    return errores
