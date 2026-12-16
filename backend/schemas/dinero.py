from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated

from pydantic import AfterValidator, Field, PlainSerializer

# Plata en Decimal (como la columna Numeric(12, 2)), no float: sin errores de redondeo en los centavos.
# En el JSON sale como número: un Decimal saldría como texto y el frontend lo sumaría como string.
Pesos = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]

# Lo que se carga: mayor a 0, entra en Numeric(12, 2) y se redondea a centavos (0,005 sube)
Monto = Annotated[Pesos, Field(gt=0, le=Decimal("9999999999.99")),
                  AfterValidator(lambda v: v.quantize(Decimal("0.01"), ROUND_HALF_UP))]
