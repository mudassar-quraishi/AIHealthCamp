"""
SQLAlchemy 2.0 database engine, session management, and PostgreSQL initialization.
Requires PostgreSQL configured via DATABASE_URL (psycopg v3 driver).
"""

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker, Session
from config import DATABASE_URL


class Base(DeclarativeBase):
    """Declarative base for all CampPulse AI 2.0 models."""


engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, class_=Session)


def get_db():
    """FastAPI dependency yielding a transactional database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Create missing tables safely in PostgreSQL without dropping existing data."""
    import db_models  # noqa: F401
    Base.metadata.create_all(bind=engine)
