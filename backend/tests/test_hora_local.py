from datetime import datetime, timedelta, timezone

from utils.hora_local import hora_actual, hoy


def test_fecha_y_hora_son_de_argentina_y_no_del_reloj_del_servidor():
    ahora_ar = (datetime.now(timezone.utc) - timedelta(hours=3)).replace(tzinfo=None)
    assert abs(datetime.combine(hoy(), hora_actual()) - ahora_ar) < timedelta(minutes=1)
