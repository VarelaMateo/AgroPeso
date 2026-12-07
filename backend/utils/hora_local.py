from datetime import date, datetime, time, timedelta, timezone

# Los servidores (Railway) corren en UTC: sin esto la hora del ticket sale 3 horas adelantada.
# shortcut: UTC-3 fijo (Argentina no tiene horario de verano); si una báscula está en otro país, pasarlo a zoneinfo + tzdata
ARGENTINA = timezone(timedelta(hours=-3), "ART")


def ahora() -> datetime:
    return datetime.now(ARGENTINA).replace(tzinfo=None)


def hoy() -> date:
    return ahora().date()


def hora_actual() -> time:
    return ahora().time().replace(microsecond=0)
