from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from config.database import get_db
from middleware.security import exigir_admin, get_current_user
from models.factura_model import Factura
from models.user_model import Rol, UsuarioActual
from repository.factura_repository import FacturaRepository
from repository.supplier_repository import SupplierRepository
from schemas.factura_schema import EstadoDeCuenta, FacturaAnular, FacturaCreate, FacturaPagoUpdate, FacturaResponse
from services.factura_service import FacturaService
from utils.exceptions import FacturaDesactualizadaError, FacturaDuplicadaError, ReferenciaNoEncontradaError, ReglaNegocioError

router = APIRouter(prefix="/facturas", tags=["Facturas"])


def crear_servicio(db: Session) -> FacturaService:
    return FacturaService(FacturaRepository(db), SupplierRepository(db))


@router.post("/", response_model=FacturaResponse, status_code=201)
def crear_factura(datos: FacturaCreate, db: Session = Depends(get_db), user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    try:
        # fecha_desde y fecha_hasta las calcula el servicio con las pesadas elegidas
        factura = Factura(**datos.model_dump(exclude={"ticket_ids"}), fecha_desde=None, fecha_hasta=None)
        return crear_servicio(db).crear_factura(factura, datos.ticket_ids)
    except ReferenciaNoEncontradaError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except (FacturaDuplicadaError, FacturaDesactualizadaError) as e:
        raise HTTPException(status_code=409, detail=str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/", response_model=list[FacturaResponse])
def listar_facturas(supplier_id: Optional[int] = None, db: Session = Depends(get_db),
                    user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    return crear_servicio(db).obtener_facturas(supplier_id)


# Estado de cuenta del cliente: solo las facturas vigentes de sus empresas, sin quién anuló ni otras internas del admin.
# supplier_id elige una de sus empresas; si no es suya no encuentra nada (no se distingue de "no existe")
@router.get("/mias", response_model=EstadoDeCuenta)
def mis_facturas(supplier_id: Optional[int] = None, db: Session = Depends(get_db),
                 user: UsuarioActual = Depends(get_current_user)):
    if user.rol != Rol.CLIENTE or not user.supplier_ids:
        raise HTTPException(status_code=403, detail="Solo un cliente tiene estado de cuenta")
    empresas = user.supplier_ids if supplier_id is None else [s for s in user.supplier_ids if s == supplier_id]
    facturas = [f for f in crear_servicio(db).obtener_facturas_de_empresas(empresas) if not f.anulada]
    return EstadoDeCuenta(
        facturas=facturas,
        total_pagado=round(sum(f.total for f in facturas if f.pagado), 2),
        total_adeudado=round(sum(f.total for f in facturas if not f.pagado), 2),
    )


@router.patch("/{factura_id}/pago", response_model=FacturaResponse)
def registrar_pago(factura_id: int, datos: FacturaPagoUpdate, db: Session = Depends(get_db),
                   user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    try:
        return crear_servicio(db).registrar_pago(factura_id, datos.pagado, datos.metodo_pago)
    except ReferenciaNoEncontradaError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))


# Anular no borra la factura: queda con motivo, usuario y fecha, y sus pesadas se pueden volver a facturar
@router.patch("/{factura_id}/anular", response_model=FacturaResponse)
def anular_factura(factura_id: int, datos: FacturaAnular, db: Session = Depends(get_db),
                   user: UsuarioActual = Depends(get_current_user)):
    exigir_admin(user)
    try:
        return crear_servicio(db).anular_factura(factura_id, datos.motivo, user.username)
    except ReferenciaNoEncontradaError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ReglaNegocioError as e:
        raise HTTPException(status_code=400, detail=str(e))
