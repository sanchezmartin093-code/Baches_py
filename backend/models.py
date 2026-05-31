from sqlalchemy import Column, Integer, String, Float, ForeignKey, DateTime
from sqlalchemy.orm import relationship
import uuid
import datetime
from database import Base

class User(Base):
    __tablename__ = "users"

    device_id = Column(String, primary_key=True, index=True)
    karma = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    potholes = relationship("Pothole", back_populates="reporter")

class Pothole(Base):
    __tablename__ = "potholes"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()), index=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    image_url = Column(String, nullable=False)
    status = Column(String, default="activo") # activo, reparado_parcial, reparado_total, aniversario
    severity = Column(String, default="amarillo") # amarillo, naranja, rojo
    city = Column(String, default="Otros")
    upvotes = Column(Integer, default=0)
    downvotes = Column(Integer, default=0)
    reporter_device_id = Column(String, ForeignKey("users.device_id"))
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    reporter = relationship("User", back_populates="potholes")
    comments = relationship("Comment", back_populates="pothole", cascade="all, delete-orphan")

class Comment(Base):
    __tablename__ = "comments"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()), index=True)
    pothole_id = Column(String, ForeignKey("potholes.id"), nullable=False)
    parent_id = Column(String, ForeignKey("comments.id"), nullable=True)
    device_id = Column(String, ForeignKey("users.device_id"), nullable=False)
    text = Column(String, nullable=False)
    votes = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    pothole = relationship("Pothole", back_populates="comments")
