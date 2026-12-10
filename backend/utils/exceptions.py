class ReglaNegocioError(Exception):
    pass

class TicketFacturadoError(ReglaNegocioError):
    """El ticket ya está en una factura: no se edita hasta anularla (409)."""
    pass

class TicketNoEncontradoError(Exception):
    pass

class ProveedorDuplicadoError(Exception):
    pass

class ProductoDuplicadoError(Exception):
    pass

class UsuarioDuplicadoError(Exception):
    pass

class UsuarioNoEncontradoError(Exception):
    pass

class ReferenciaNoEncontradaError(Exception):
    """El proveedor, producto o factura indicado no existe (404)."""
    pass

class FacturaDuplicadaError(Exception):
    pass

class TicketDuplicadoError(Exception):
    pass
