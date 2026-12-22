from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from models.factura_model import FacturaDB
from models.solicitud_model import SolicitudDB
from models.suppliers import Supplier, SupplierEntity
from models.ticket_model import TicketDB
from models.user_model import UserSupplierDB
from utils.exceptions import ProveedorDuplicadoError

class SupplierRepository:
    def __init__(self, session: Session):
        self.session = session

    def get_all_suppliers(self) -> list[SupplierEntity]:
        consulta = select(Supplier).order_by(Supplier.name)
        Suppliers_db = self.session.scalars(consulta).all()
        return [self._to_entity(s) for s in Suppliers_db]

    def get_supplier_by_id(self, supplier_id: int) -> Optional[SupplierEntity]:
        supplier_db = self.session.get(Supplier, supplier_id)
        if supplier_db is None:
            return None
        return self._to_entity(supplier_db)

    def get_supplier_by_name(self, name: str) -> Optional[SupplierEntity]:
        # Sin distinguir mayúsculas: "Berg" y "berg" son el mismo proveedor
        consulta = select(Supplier).where(func.lower(Supplier.name) == name.lower())
        supplier_db = self.session.scalars(consulta).first()
        if supplier_db is None:
            return None
        return self._to_entity(supplier_db)

    def create_supplier(self, supplier: SupplierEntity) -> SupplierEntity:
        supplier_db = self._to_db(supplier)
        self.session.add(supplier_db)
        try:
            self.session.commit()
        except IntegrityError:
            # Otra petición creó el mismo nombre entre la validación del servicio y este insert
            self.session.rollback()
            raise ProveedorDuplicadoError(f"Ya existe un proveedor con el nombre '{supplier.name}'")
        self.session.refresh(supplier_db)

        return self._to_entity(supplier_db)

    def update_supplier(self, supplier: SupplierEntity) -> SupplierEntity:
        supplier_db = self.session.get(Supplier, supplier.id)
        supplier_db.name = supplier.name
        try:
            self.session.commit()
        except IntegrityError:
            self.session.rollback()
            raise ProveedorDuplicadoError(f"Ya existe un proveedor con el nombre '{supplier.name}'")
        self.session.refresh(supplier_db)
        return self._to_entity(supplier_db)

    def update_contacto(self, supplier_id: int, cuit: Optional[str], telefono: Optional[str]) -> SupplierEntity:
        supplier_db = self.session.get(Supplier, supplier_id)
        supplier_db.cuit = cuit
        supplier_db.phone = telefono
        try:
            self.session.commit()
        except IntegrityError:
            # cuit es UNIQUE: otra petición lo guardó entre la validación del servicio y este commit
            self.session.rollback()
            raise ProveedorDuplicadoError(f"El CUIT {cuit} ya es de otro proveedor")
        self.session.refresh(supplier_db)
        return self._to_entity(supplier_db)

    def get_supplier_by_cuit(self, cuit: str) -> Optional[SupplierEntity]:
        supplier_db = self.session.scalars(select(Supplier).where(Supplier.cuit == cuit)).first()
        return None if supplier_db is None else self._to_entity(supplier_db)

    def supplier_en_uso(self, supplier_id: int) -> bool:
        """True si algún ticket, factura, cliente o solicitud apunta al proveedor."""
        return any(
            self.session.scalars(select(tabla.supplier_id).where(tabla.supplier_id == supplier_id).limit(1)).first() is not None
            for tabla in (TicketDB, FacturaDB, UserSupplierDB, SolicitudDB)
        )

    def delete_supplier(self, supplier_id: int) -> None:
        self.session.delete(self.session.get(Supplier, supplier_id))
        self.session.commit()

    def _to_db(self, supplier: SupplierEntity) -> Supplier:
        return Supplier(name = supplier.name, cuit = supplier.cuit, phone = supplier.telefono)

    def _to_entity(self, supplier_db: Supplier) -> SupplierEntity:
        return SupplierEntity(id = supplier_db.id, name = supplier_db.name, cuit = supplier_db.cuit, telefono = supplier_db.phone)
