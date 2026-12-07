from models.products import ProductEntity
from repository.product_repository import ProductRepository
from utils.exceptions import ProductoDuplicadoError, ReferenciaNoEncontradaError, ReglaNegocioError


class ProductService:
    def __init__(self, repository: ProductRepository):
        self.repository = repository

    def obtener_todos_los_productos(self) -> list[ProductEntity]:
        return self.repository.get_all_products()

    def crear_producto(self, product: ProductEntity) -> ProductEntity:
        if self.repository.get_product_by_name(product.name) is not None:
            raise ProductoDuplicadoError(f"Ya existe un producto con el nombre '{product.name}'")
        return self.repository.create_product(product)

    def _existente(self, product_id: int) -> ProductEntity:
        producto = self.repository.get_product_by_id(product_id)
        if producto is None:
            raise ReferenciaNoEncontradaError(f"No existe el producto con id {product_id}")
        return producto

    def modificar_producto(self, product_id: int, name: str) -> ProductEntity:
        self._existente(product_id)
        otro = self.repository.get_product_by_name(name)
        if otro is not None and otro.id != product_id:
            raise ProductoDuplicadoError(f"Ya existe un producto con el nombre '{name}'")
        return self.repository.update_product(ProductEntity(name = name, id = product_id))

    def eliminar_producto(self, product_id: int) -> None:
        """Solo se borra si ningún ticket lo usa."""
        producto = self._existente(product_id)
        if self.repository.product_en_uso(product_id):
            raise ReglaNegocioError(f"'{producto.name}' tiene tickets: no se puede borrar. Podés renombrarlo.")
        self.repository.delete_product(product_id)
