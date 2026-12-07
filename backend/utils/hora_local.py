from datetime import date, datetime, time, timedelta, timezone

# Los servidores (Railway) corren en UTC: sin esto la hora del ticket sale 3 horas adelantada.
# shortcut: UTC-3 fijo (Argentina no tiene horario de verano); si una báscula está en otro país, pasarlo a zoneinfo + tzdata
ARGENTINA = timezone(timedelta(hours=-3), "ART")


def hoy() -> date:
    return datetime.now(ARGENTINA).date()


def hora_actual() -> time:
    return datetime.now(ARGENTINA).time().replace(microsecond=0)
