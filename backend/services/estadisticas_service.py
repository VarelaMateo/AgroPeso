from collections import Counter, defaultdict

from models.tarifa_model import precio_predeterminado
from models.ticket_model import EstadoTicket
from repository.estadisticas_repository import EstadisticasRepository

TOP = 10  # proveedores que entran en cada ranking


def _promedio(total: float, cantidad: int) -> float:
    return round(total / cantidad, 2) if cantidad else 0


def _porcentaje(parte: float, total: float) -> float:
    return round(parte * 100 / total, 1) if total else 0


class EstadisticasService:
    def __init__(self, repository: EstadisticasRepository):
        self.repository = repository

    def resumen(self, anio: int) -> dict:
        pesadas = self.repository.pesadas(anio)
        facturas = self.repository.facturas(anio)
        gastos = self.repository.gastos(anio)
        tarifa = self.repository.tarifas()
        meses = [{"mes": m, "camiones": 0, "kg_netos": 0, "facturado": 0.0, "cobrado": 0.0, "pendiente": 0.0,
                  "gastos": 0.0, "gastos_pagados": 0.0, "gastos_pendientes": 0.0} for m in range(1, 13)]

        kg_por_proveedor, viajes_por_proveedor = Counter(), Counter()
        por_producto = defaultdict(lambda: {"kg_netos": 0, "camiones": 0})
        franja_horaria = [0] * 24
        sin_hora = sin_facturar = 0

        camiones = 0
        for p in pesadas:
            mes = meses[p["fecha"].month - 1]
            if p["estado"] == EstadoTicket.CERRADO.value:  # la abierta no tiene kilos: solo cuenta su plata
                camiones += 1
                kg = p["peso_neto"] or 0
                mes["camiones"] += 1
                mes["kg_netos"] += kg
                kg_por_proveedor[p["proveedor"]] += kg
                viajes_por_proveedor[p["proveedor"]] += 1
                producto = por_producto[p["producto"] or "Sin producto"]
                producto["kg_netos"] += kg
                producto["camiones"] += 1
                if p["hora"] is None:
                    sin_hora += 1  # tickets anteriores a la columna hora
                else:
                    franja_horaria[p["hora"].hour] += 1
            if p["pagado"]:  # pago aparte sin factura: es plata cobrada en el mes de la pesada
                monto = p["monto_pagado"] or 0
                mes["facturado"] += monto
                mes["cobrado"] += monto
            elif not p["facturado"]:  # sin pagar ni facturar: se espera cobrarla a su precio
                sin_facturar += 1
                precio = p["precio"]
                mes["pendiente"] += precio if precio is not None else precio_predeterminado(
                    tarifa, p["peso_bruto"], p["producto"])

        for f in facturas:
            mes = meses[f["fecha_factura"].month - 1]
            mes["facturado"] += f["total"]
            mes["cobrado" if f["pagado"] else "pendiente"] += f["total"]

        por_categoria = defaultdict(lambda: {"monto": 0.0, "cantidad": 0})
        for g in gastos:
            mes = meses[g["fecha"].month - 1]
            mes["gastos"] += g["monto"]
            mes["gastos_pagados" if g["pagado"] else "gastos_pendientes"] += g["monto"]
            categoria = por_categoria[g["categoria"]]
            categoria["monto"] += g["monto"]
            categoria["cantidad"] += 1

        for mes in meses:
            mes["promedio_kg_camion"] = _promedio(mes["kg_netos"], mes["camiones"])
            for clave in ("facturado", "cobrado", "pendiente", "gastos", "gastos_pagados", "gastos_pendientes"):
                mes[clave] = round(mes[clave], 2)
            mes["neto"] = round(mes["facturado"] - mes["gastos"], 2)  # lo facturado en el mes menos sus gastos

        kg_total = sum(m["kg_netos"] for m in meses)
        facturado = round(sum(m["facturado"] for m in meses), 2)
        meses_con_camiones = sum(1 for m in meses if m["camiones"])
        meses_con_facturacion = sum(1 for m in meses if m["facturado"])
        cobrado = round(sum(m["cobrado"] for m in meses), 2)
        pendiente = round(sum(m["pendiente"] for m in meses), 2)
        total_gastos = round(sum(m["gastos"] for m in meses), 2)
        gastos_pagados = round(sum(m["gastos_pagados"] for m in meses), 2)

        return {
            "anio": anio,
            "anios": self.repository.anios_con_datos(),
            "kpis": {
                "kg_netos": kg_total,
                "toneladas": round(kg_total / 1000, 2),
                "camiones": camiones,
                "promedio_camiones_mes": _promedio(camiones, meses_con_camiones),
                "promedio_kg_camion": _promedio(kg_total, camiones),
                "total_facturado": facturado,
                "promedio_facturado_mes": _promedio(facturado, meses_con_facturacion),
                "total_cobrado": cobrado,
                "total_esperado": round(cobrado + pendiente, 2),  # cobrado + todo lo que falta cobrar
                "pendiente_cobro": pendiente,
                "tickets_sin_facturar": sin_facturar,
                "total_gastos": total_gastos,
                "gastos_pagados": gastos_pagados,
                "gastos_pendientes": round(total_gastos - gastos_pagados, 2),
                # La facturación neta: lo cobrado menos lo ya pagado, y lo esperado menos todos los gastos del año
                "neto_actual": round(cobrado - gastos_pagados, 2),
                "neto_esperado": round(cobrado + pendiente - total_gastos, 2),
            },
            "meses": meses,
            "top_volumen": [{"proveedor": n, "kg_netos": kg, "porcentaje": _porcentaje(kg, kg_total)}
                            for n, kg in kg_por_proveedor.most_common(TOP)],
            "top_viajes": [{"proveedor": n, "camiones": c} for n, c in viajes_por_proveedor.most_common(TOP)],
            "productos": sorted(
                ({"producto": n, **d, "porcentaje": _porcentaje(d["kg_netos"], kg_total)} for n, d in por_producto.items()),
                key=lambda d: d["kg_netos"], reverse=True),
            "franja_horaria": franja_horaria,
            "tickets_sin_hora": sin_hora,
            "gastos_por_categoria": sorted(
                ({"categoria": n, "monto": round(d["monto"], 2), "cantidad": d["cantidad"],
                  "porcentaje": _porcentaje(d["monto"], total_gastos)} for n, d in por_categoria.items()),
                key=lambda d: d["monto"], reverse=True),
        }
