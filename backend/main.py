from fastapi import FastAPI, Depends, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
import shutil
import os
import uuid
import datetime
import models
from database import engine, get_db

models.Base.metadata.create_all(bind=engine)

app = FastAPI(title="Bache-Radar API")

# Configurar CORS para permitir requests desde Vite (React)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # En producción cambiar al dominio específico
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

def get_city_from_coords(lat: float, lng: float) -> str:
    # Delimitadores geográficos aproximados de Gran Asunción
    if -25.35 <= lat <= -25.23 and -57.68 <= lng <= -57.53:
        return "Asunción"
    elif -25.29 <= lat <= -25.21 and -57.53 <= lng <= -57.41:
        return "Luque"
    elif -25.37 <= lat <= -25.31 and -57.54 <= lng <= -57.48:
        return "San Lorenzo"
    elif -25.36 <= lat <= -25.32 and -57.65 <= lng <= -57.59:
        return "Lambaré"
    elif -25.34 <= lat <= -25.31 and -57.55 <= lng <= -57.51:
        return "Fernando de la Mora"
    return "Otros"

@app.get("/api/v1/potholes")
def get_potholes(min_lat: float, max_lat: float, min_lng: float, max_lng: float, db: Session = Depends(get_db)):
    """
    Retorna los baches que están dentro del bounding box (cuadrante) visible en la pantalla.
    """
    potholes = db.query(models.Pothole).filter(
        models.Pothole.latitude >= min_lat,
        models.Pothole.latitude <= max_lat,
        models.Pothole.longitude >= min_lng,
        models.Pothole.longitude <= max_lng,
        models.Pothole.status != "reparado_total"
    ).all()
    return potholes

@app.get("/api/v1/potholes/all")
def get_all_potholes(db: Session = Depends(get_db)):
    """
    Retorna la lista completa de todos los baches para el dashboard global de análisis.
    """
    potholes = db.query(models.Pothole).all()
    return potholes

@app.post("/api/v1/potholes")
def create_pothole(
    latitude: float = Form(...),
    longitude: float = Form(...),
    device_id: str = Form(...),
    severity: str = Form("amarillo"),
    image: UploadFile = File(...),
    db: Session = Depends(get_db)
):
    """
    Recibe la foto WebP, las coordenadas y severidad para registrar un nuevo bache.
    """
    # 1. Validación Geográfica Servidor (Paraguay Bounding Box)
    if not (-27.6 <= latitude <= -19.0 and -62.7 <= longitude <= -54.2):
        raise HTTPException(status_code=400, detail="Coordenadas fuera del territorio de Paraguay.")
    
    # 2. Gestionar Usuario / Device ID
    user = db.query(models.User).filter(models.User.device_id == device_id).first()
    if not user:
        user = models.User(device_id=device_id, karma=0)
        db.add(user)
        db.commit()
        db.refresh(user)

    # 3. Auto-detectar ciudad según coordenadas
    city = get_city_from_coords(latitude, longitude)

    # 4. Guardar archivo localmente
    file_ext = image.filename.split('.')[-1] if '.' in image.filename else 'webp'
    file_name = f"{uuid.uuid4()}.{file_ext}"
    file_path = os.path.join(UPLOAD_DIR, file_name)
    
    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(image.file, buffer)
    
    # 5. Crear el registro
    image_url = f"/uploads/{file_name}"
    new_pothole = models.Pothole(
        latitude=latitude,
        longitude=longitude,
        image_url=image_url,
        severity=severity,
        city=city,
        reporter_device_id=user.device_id
    )
    
    # 6. Sumar Karma
    user.karma += 10

    db.add(new_pothole)
    db.commit()
    db.refresh(new_pothole)

    return {"message": "Bache reportado con éxito", "karma_earned": 10, "pothole": new_pothole}

@app.get("/api/v1/users/{device_id}")
def get_user_profile(device_id: str, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.device_id == device_id).first()
    if not user:
        user = models.User(device_id=device_id, karma=0)
        db.add(user)
        db.commit()
        db.refresh(user)
    return {"device_id": user.device_id, "karma": user.karma}

@app.post("/api/v1/potholes/{pothole_id}/vote")
def vote_pothole(pothole_id: str, vote_type: str = Form(...), device_id: str = Form(...), db: Session = Depends(get_db)):
    if vote_type not in ["upvote", "downvote"]:
        raise HTTPException(status_code=400, detail="Tipo de voto inválido.")
    
    pothole = db.query(models.Pothole).filter(models.Pothole.id == pothole_id).first()
    if not pothole:
        raise HTTPException(status_code=404, detail="Bache no encontrado.")
    
    user = db.query(models.User).filter(models.User.device_id == device_id).first()
    if not user:
        user = models.User(device_id=device_id, karma=0)
        db.add(user)
        db.commit()
        db.refresh(user)
        
    karma_earned = 0
    if vote_type == "upvote":
        pothole.upvotes += 1
        user.karma += 2
        karma_earned = 2
    elif vote_type == "downvote":
        pothole.downvotes += 1
        user.karma += 5
        karma_earned = 5
        
        if pothole.downvotes >= 3:
            pothole.status = "reparado_total"
            
    db.commit()
    db.refresh(pothole)
    db.refresh(user)
    
    return {
        "message": "Voto registrado con éxito",
        "karma_earned": karma_earned,
        "pothole": pothole,
        "user_karma": user.karma
    }

@app.post("/api/v1/potholes/anniversary-check")
def check_anniversaries(force_test: bool = Form(False), db: Session = Depends(get_db)):
    now = datetime.datetime.utcnow()
    potholes = db.query(models.Pothole).filter(models.Pothole.status == "activo").all()
    updated_count = 0
    
    for p in potholes:
        age_delta = now - p.created_at
        is_anniversary = False
        if force_test:
            is_anniversary = age_delta.total_seconds() > 60
        else:
            is_anniversary = age_delta.days >= 30
            
        if is_anniversary:
            p.status = "aniversario"
            updated_count += 1
            
    if updated_count > 0:
        db.commit()
        
    return {"message": f"Chequeo de aniversarios completado. {updated_count} baches actualizados."}

@app.get("/api/v1/potholes/{pothole_id}/comments")
def get_pothole_comments(pothole_id: str, db: Session = Depends(get_db)):
    comments = db.query(models.Comment).filter(models.Comment.pothole_id == pothole_id).all()
    # Ordenar por votos de forma descendente, luego por fecha
    sorted_comments = sorted(comments, key=lambda c: (-c.votes, c.created_at), reverse=False)
    return [
        {
            "id": c.id,
            "pothole_id": c.pothole_id,
            "parent_id": c.parent_id,
            "device_id": c.device_id,
            "text": c.text,
            "votes": c.votes,
            "created_at": c.created_at.isoformat()
        } for c in sorted_comments
    ]

@app.post("/api/v1/potholes/{pothole_id}/comments")
def create_comment(
    pothole_id: str,
    text: str = Form(...),
    device_id: str = Form(...),
    parent_id: str = Form(None),
    db: Session = Depends(get_db)
):
    # Asegurar que el usuario existe
    user = db.query(models.User).filter(models.User.device_id == device_id).first()
    if not user:
        user = models.User(device_id=device_id, karma=0)
        db.add(user)
        db.commit()
        db.refresh(user)

    new_comment = models.Comment(
        pothole_id=pothole_id,
        parent_id=parent_id if parent_id else None,
        device_id=device_id,
        text=text
    )
    db.add(new_comment)
    db.commit()
    db.refresh(new_comment)
    return new_comment

@app.post("/api/v1/comments/{comment_id}/vote")
def vote_comment(
    comment_id: str,
    vote_type: str = Form(...),
    device_id: str = Form(...),
    db: Session = Depends(get_db)
):
    if vote_type not in ["upvote", "downvote"]:
        raise HTTPException(status_code=400, detail="Tipo de voto inválido.")
    comment = db.query(models.Comment).filter(models.Comment.id == comment_id).first()
    if not comment:
        raise HTTPException(status_code=404, detail="Comentario no encontrado.")
    
    if vote_type == "upvote":
        comment.votes += 1
    elif vote_type == "downvote":
        comment.votes -= 1
        
    db.commit()
    db.refresh(comment)
    return comment

# Montar carpeta de uploads para acceso estático
from fastapi.staticfiles import StaticFiles
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")
