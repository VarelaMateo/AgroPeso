from models.suppliers import SupplierEntity
from repository.supplier_repository import SupplierRepository
from models.user_model import Rol
from utils.exceptions import ProveedorDuplicadoError, ReferenciaNoEncontradaError, ReglaNegocioError

class SupplierService:
    def __init__(self, repository: SupplierRepository):
        self.repository = repository

    def obtener_todos_los_proveedores(self, user) -> list[SupplierEntity]:
        todos = self.repository.get_all_suppliers()
        if user.rol == Rol.CLIENTE:
            return [s for s in todos if s.id in user.supplier_ids]
        return todos

    def crear_proveedor(self, supplier: SupplierEntity) -> SupplierEntity:
        if self.repository.get_supplier_by_name(supplier.name) is not None:
            raise ProveedorDuplicadoError(f"Ya existe un proveedor con el nombre '{supplier.name}'")
        return self.repository.create_supplier(supplier)

    def _existente(self, supplier_id: int) -> SupplierEntity:
        proveedor = self.repository.get_supplier_by_id(supplier_id)
        if proveedor is None:
            raise ReferenciaNoEncontradaError(f"No existe el proveedor con id {supplier_id}")
        return proveedor

    def modificar_proveedor(self, supplier_id: int, name: str) -> SupplierEntity:
        self._existente(supplier_id)
        otro = self.repository.get_supplier_by_name(name)
        if otro is not None and otro.id != supplier_id:
            raise ProveedorDuplicadoError(f"Ya existe un proveedor con el nombre '{name}'")
        return self.repository.update_supplier(SupplierEntity(name = name, id = supplier_id))

    def modificar_contacto(self, supplier_id: int, cuit, telefono) -> SupplierEntity:
        """CUIT y teléfono son opcionales; None borra el dato. El CUIT no puede repetirse."""
        self._existente(supplier_id)
        if cuit is not None:
            otro = self.repository.get_supplier_by_cuit(cuit)
            if otro is not None and otro.id != supplier_id:
                raise ProveedorDuplicadoError(f"El CUIT {cuit} ya es de '{otro.name}'")
        return self.repository.update_contacto(supplier_id, cuit, telefono)

    def eliminar_proveedor(self, supplier_id: int) -> None:
        """Solo se borra si nada lo usa: los tickets, facturas y clientes viejos no pueden quedar sin proveedor."""
        proveedor = self._existente(supplier_id)
        if self.repository.supplier_en_uso(supplier_id):
            raise ReglaNegocioError(f"'{proveedor.name}' tiene tickets, facturas o clientes: no se puede borrar. Podés renombrarlo.")
        self.repository.delete_supplier(supplier_id)
