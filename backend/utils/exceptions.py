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

class FacturaDesactualizadaError(ReglaNegocioError):
    """Las pesadas del período cambiaron desde que se calculó el total (409)."""
    pass

class SolicitudDuplicadaError(Exception):
    """Ya hay una igual sin resolver, o ya se resolvió (409)."""
    pass

class TicketDuplicadoError(Exception):
    pass
