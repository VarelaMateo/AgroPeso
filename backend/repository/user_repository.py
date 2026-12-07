from typing import Optional
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from models.user_model import Rol, User, UserDB
from utils.exceptions import UsuarioDuplicadoError

class UserRepository:
    def __init__(self, session: Session):
        self.session = session

    def get_user_by_username(self, username: str) -> Optional[User]:
        stmt = select(UserDB).where(UserDB.username == username)
        user_db = self.session.scalars(stmt).first()
        
        return self._to_entity(user_db) if user_db else None

    def get_clients(self) -> list[User]:
        consulta = select(UserDB).where(UserDB.rol == Rol.CLIENTE.value).order_by(UserDB.username)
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
        user_db.supplier_id = user.supplier_id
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
            supplier_id = user.supplier_id,
            activo = user.activo
        )

    @staticmethod
    def _to_entity(user_db: UserDB) -> User:
        return User(
            id = user_db.id,
            username = user_db.username,
            password_hash = user_db.password_hash,
            rol = Rol(user_db.rol),
            supplier_id = user_db.supplier_id,
            activo = user_db.activo
        )