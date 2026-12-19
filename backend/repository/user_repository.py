from datetime import datetime
from typing import Optional
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from models.user_model import IntentoLoginDB, Rol, User, UserDB, UserSupplierDB
from utils.exceptions import UsuarioDuplicadoError

class UserRepository:
    def __init__(self, session: Session):
        self.session = session

    def get_user_by_username(self, username: str) -> Optional[User]:
        stmt = select(UserDB).where(UserDB.username == username)
        user_db = self.session.scalars(stmt).first()
        
        return self._to_entity(user_db) if user_db else None

    def get_clients(self) -> list[User]:
        return self._get_by_rol(Rol.CLIENTE)

    def get_employees(self) -> list[User]:
        return self._get_by_rol(Rol.EMPLEADO)

    def _get_by_rol(self, rol: Rol) -> list[User]:
        consulta = select(UserDB).where(UserDB.rol == rol.value).order_by(UserDB.username)
        return [self._to_entity(u) for u in self.session.scalars(consulta).all()]

    def create_user(self, user:User) -> User:
        user_db = self._to_db(user)
        self.session.add(user_db)
        try:
            self.session.commit()
        except IntegrityError:
            # Otra petición creó el mismo usuario entre la validación del servicio y este insert
            self.session.rollback()
            raise UsuarioDuplicadoError(f"Ya existe el usuario '{user.username}'")
        self.session.refresh(user_db)

        return self._to_entity(user_db)

    def update_user(self, user: User) -> User:
        user_db = self.session.get(UserDB, user.id)
        user_db.password_hash = user.password_hash
        # Solo se agregan y se sacan las que cambiaron; las demás filas no se tocan
        pedidas = set(user.supplier_ids)
        actuales = {e.supplier_id for e in user_db.empresas}
        user_db.empresas = [e for e in user_db.empresas if e.supplier_id in pedidas] + [
            UserSupplierDB(supplier_id = s) for s in sorted(pedidas - actuales)]
        user_db.activo = user.activo
        self.session.commit()
        self.session.refresh(user_db)
        return self._to_entity(user_db)

    @staticmethod
    def _to_db(user: User) -> UserDB:
        return UserDB(
            username = user.username,
            password_hash = user.password_hash,
            rol = user.rol.value,
            empresas = [UserSupplierDB(supplier_id = s) for s in sorted(set(user.supplier_ids))],
            activo = user.activo
        )

    def fallos_desde(self, clave: str, desde: datetime) -> list[datetime]:
        consulta = (select(IntentoLoginDB.momento)
                    .where(IntentoLoginDB.clave == clave, IntentoLoginDB.momento > desde)
                    .order_by(IntentoLoginDB.momento))
        return list(self.session.scalars(consulta).all())

    def registrar_fallo(self, clave: str, momento: datetime, borrar_antes_de: datetime) -> None:
        # De paso se limpian los intentos vencidos de todos, para que la tabla no crezca
        self.session.execute(delete(IntentoLoginDB).where(IntentoLoginDB.momento <= borrar_antes_de))
        self.session.add(IntentoLoginDB(clave=clave, momento=momento))
        self.session.commit()

    def borrar_fallos(self, clave: str) -> None:
        self.session.execute(delete(IntentoLoginDB).where(IntentoLoginDB.clave == clave))
        self.session.commit()

    @staticmethod
    def _to_entity(user_db: UserDB) -> User:
        return User(
            id = user_db.id,
            username = user_db.username,
            password_hash = user_db.password_hash,
            rol = Rol(user_db.rol),
            supplier_ids = sorted(e.supplier_id for e in user_db.empresas),
            activo = user_db.activo
        )