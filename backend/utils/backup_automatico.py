import asyncio
import base64
import json
import logging
import os
import urllib.request
from pathlib import Path

from config.database import SessionLocal
from repository.backup_repository import BackupRepository
from services.backup_service import BackupService

logger = logging.getLogger("agropeso.backup")

CARPETA_BACKUPS = Path(os.getenv("BACKUP_DIR", Path(__file__).resolve().parent.parent / "backups"))
INTERVALO_SEGUNDOS = 3600  # se revisa cada 1 hora
DIAS_A_GUARDAR = int(os.getenv("BACKUP_DIAS", "30"))


def enviar_por_mail(archivo: Path) -> bool:
    """Manda el backup como adjunto con la API de Resend: una copia fuera de Railway.

    Railway bloquea SMTP en los planes Free/Hobby, por eso se usa una API HTTP.
    Sin RESEND_API_KEY o BACKUP_EMAIL_TO no hace nada (desarrollo local).
    """
    clave = os.getenv("RESEND_API_KEY")
    destino = os.getenv("BACKUP_EMAIL_TO")
    if not clave or not destino:
        return False
    cuerpo = {
        "from": os.getenv("BACKUP_EMAIL_FROM", "AgroPeso <onboarding@resend.dev>"),
        "to": [d.strip() for d in destino.split(",")],
        # RAILWAY_PROJECT_NAME lo pone Railway: con varias básculas, cada mail dice de cuál es
        "subject": f"Backup {os.getenv('RAILWAY_PROJECT_NAME', 'AgroPeso')} {archivo.stem.rsplit('_', 1)[-1]}",
        "text": "Backup diario de la base de AgroPeso adjunto.",
        "attachments": [{"filename": archivo.name,
                         "content": base64.b64encode(archivo.read_bytes()).decode()}],
    }
    pedido = urllib.request.Request(
        "https://api.resend.com/emails",
        data=json.dumps(cuerpo).encode(),
        # Resend rechaza el User-Agent por defecto de urllib
        headers={"Authorization": f"Bearer {clave}", "Content-Type": "application/json",
                 "User-Agent": "agropeso-backup"},
    )
    with urllib.request.urlopen(pedido, timeout=60):
        return True


def respaldar_si_falta() -> None:
    """Genera backups/agropeso_backup_<hoy>.sql si todavía no existe y borra los de más de BACKUP_DIAS."""
    db = SessionLocal()
    try:
        creado = BackupService(BackupRepository(db)).guardar_backup_del_dia(CARPETA_BACKUPS)
        if creado:
            logger.info("Backup diario guardado en %s", creado)
            for viejo in BackupService.borrar_viejos(CARPETA_BACKUPS, DIAS_A_GUARDAR):
                logger.info("Backup viejo borrado: %s", viejo)
            # shortcut: si el mail falla no se reintenta ese día; el backup del día siguiente es completo
            try:
                if enviar_por_mail(creado):
                    logger.info("Backup enviado por mail")
            except Exception:
                logger.exception("No se pudo enviar el backup por mail")
    finally:
        db.close()


async def respaldo_diario() -> None:
    """Tarea de fondo: cada hora verifica que exista el backup del día."""
    while True:
        try:
            # La base es sincrónica: se corre en otro hilo para no bloquear la API
            await asyncio.to_thread(respaldar_si_falta)
        except Exception:
            logger.exception("No se pudo generar el backup automático")
        await asyncio.sleep(INTERVALO_SEGUNDOS)
