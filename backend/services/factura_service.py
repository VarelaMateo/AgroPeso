from typing import Optional

from models.factura_model import Factura
from repository.factura_repository import FacturaRepository
from repository.supplier_repository import SupplierRepository
from utils.hora_local import ahora
from utils.exceptions import FacturaDuplicadaError, ReferenciaNoEncontradaError, ReglaNegocioError


class FacturaService:
    def __init__(self, repository: FacturaRepository, supplier_repository: SupplierRepository):
        self.repository = repository
        self.supplier_repository = supplier_repository

    def crear_factura(self, factura: Factura, ticket_ids: list[int]) -> Factura:
        """Factura las pesadas elegidas a mano; el período va de la primera a la última."""
        if self.supplier_repository.get_supplier_by_id(factura.supplier_id) is None:
            raise ReferenciaNoEncontradaError(f"No existe el proveedor con id {factura.supplier_id}")
        if self.repository.get_factura_by_numero(factura.numero_factura) is not None:
            raise FacturaDuplicadaError(f"Ya existe la factura '{factura.numero_factura}'")

        fechas = self.repository.fechas_de_pesadas(factura.supplier_id, ticket_ids)
        ajenas = sorted(set(ticket_ids) - fechas.keys())
        if ajenas:
            raise ReglaNegocioError(f"Las pesadas {ajenas} no existen o no son de ese proveedor")
        factura.fecha_desde = min(fechas.values())
        factura.fecha_hasta = max(fechas.values())
        return self.repository.crear_factura(factura, ticket_ids)

    def obtener_facturas(self, supplier_id: Optional[int] = None) -> list[Factura]:
        return self.repository.get_all_facturas(supplier_id)

    def obtener_facturas_de_empresas(self, supplier_ids: list[int]) -> list[Factura]:
        return self.repository.get_facturas_de_empresas(supplier_ids)

    def registrar_pago(self, factura_id: int, pagado: bool, metodo_pago: Optional[str]) -> Factura:
        self._no_anulada(factura_id)
        actualizada = self.repository.actualizar_pago(factura_id, pagado, metodo_pago)
        if actualizada is None:
            raise ReferenciaNoEncontradaError(f"No existe la factura con id {factura_id}")
        return actualizada

    def anular_factura(self, factura_id: int, motivo: str, usuario: str) -> Factura:
        """La factura queda guardada como anulada (con motivo, usuario y fecha) y sus pesadas se pueden volver a facturar."""
        self._no_anulada(factura_id)
        return self.repository.anular_factura(factura_id, motivo, usuario, ahora().replace(microsecond=0))

    def _no_anulada(self, factura_id: int) -> None:
        factura = self.repository.get_factura_by_id(factura_id)
        if factura is None:
            raise ReferenciaNoEncontradaError(f"No existe la factura con id {factura_id}")
        if factura.anulada:
            raise ReglaNegocioError(f"La factura {factura.numero_factura} esta anulada: no se puede modificar")
