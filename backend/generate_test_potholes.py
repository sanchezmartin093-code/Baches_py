import sqlite3
import os
import random
import uuid
import datetime

db_path = os.path.join(os.path.dirname(__file__), 'bache_radar.db')

def get_city_from_coords(lat: float, lng: float) -> str:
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

def generate_random_coords(city: str):
    # Genera coordenadas aleatorias acotadas a la caja de cada ciudad
    if city == "Asunción":
        lat = random.uniform(-25.34, -25.24)
        lng = random.uniform(-57.67, -57.54)
    elif city == "Luque":
        lat = random.uniform(-25.28, -25.22)
        lng = random.uniform(-57.52, -57.42)
    elif city == "San Lorenzo":
        lat = random.uniform(-25.36, -25.32)
        lng = random.uniform(-57.53, -57.49)
    elif city == "Lambaré":
        lat = random.uniform(-25.35, -25.33)
        lng = random.uniform(-57.64, -57.60)
    elif city == "Fernando de la Mora":
        lat = random.uniform(-25.335, -25.315)
        lng = random.uniform(-57.545, -57.515)
    else:  # Gran Asunción General
        lat = random.uniform(-25.38, -25.20)
        lng = random.uniform(-57.70, -57.40)
    return lat, lng

def main():
    if not os.path.exists(db_path):
        print(f"Error: La base de datos en '{db_path}' no existe.")
        return

    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()

    try:
        print("Limpiando tablas de la base de datos...")
        cursor.execute("DELETE FROM comments;")
        cursor.execute("DELETE FROM potholes;")
        cursor.execute("DELETE FROM users;")
        
        # Insertar un usuario de prueba principal
        user_id = '5b72c36f-d7b5-4f3f-be3d-586a7fa60b4d'
        cursor.execute("INSERT INTO users (device_id, karma, created_at) VALUES (?, 100, ?);", 
                       (user_id, datetime.datetime.utcnow().isoformat()))
        
        cities = ["Asunción", "Luque", "San Lorenzo", "Lambaré", "Fernando de la Mora", "Otros"]
        statuses = ['activo', 'reparado_parcial', 'reparado_total', 'aniversario']
        severities = ['amarillo', 'naranja', 'rojo']
        
        comment_templates = [
            "Es enorme, tengan cuidado de noche.",
            "Casi rompí mi suspensión en este bache.",
            "Ojo, no hay iluminación y no se ve nada.",
            "Ya tiene meses en el mismo estado, la municipalidad no hace nada.",
            "Imposible circular por esta calle.",
            "Es el bache de aniversario número 1 de la cuadra 🎂",
            "Cuidado motociclistas, es profundo.",
            "Por suerte ya lo rellenaron un poco.",
            "Esquiven por la izquierda."
        ]
        
        reply_templates = [
            "Totalmente de acuerdo, pasé por ahí ayer y es un peligro.",
            "¿En serio sigue ahí? Qué desastre.",
            "Gracias por avisar, suelo pasar por ahí para ir al trabajo.",
            "Ayer casi me tragué ese bache, gracias por el mapa.",
            "Yo ya voté para que lo reparen.",
            "La municipalidad de esta zona brilla por su ausencia."
        ]

        print("Generando 1000 baches aleatorios...")
        potholes_inserted = 0
        comments_inserted = 0
        
        for i in range(1000):
            pothole_id = str(uuid.uuid4())
            city_choice = random.choices(cities, weights=[35, 20, 15, 15, 10, 5], k=1)[0]
            lat, lng = generate_random_coords(city_choice)
            city = get_city_from_coords(lat, lng) # Garantizar consistencia con get_city_from_coords
            
            # Distribución de estados y severidades
            status = random.choices(statuses, weights=[65, 15, 10, 10], k=1)[0]
            severity = random.choices(severities, weights=[40, 40, 20], k=1)[0]
            
            upvotes = random.randint(0, 15)
            # Si el estado es reparado_total, asegurar downvotes para coincidir con la lógica del backend
            if status == 'reparado_total':
                downvotes = random.randint(3, 8)
            else:
                downvotes = random.randint(0, 2)
            
            # Fecha dentro de los últimos 30 días
            days_ago = random.randint(0, 30)
            hours_ago = random.randint(0, 23)
            minutes_ago = random.randint(0, 59)
            created_at = (datetime.datetime.utcnow() - datetime.timedelta(days=days_ago, hours=hours_ago, minutes=minutes_ago)).isoformat()
            
            # Foto de bache genérica (placeholder existente)
            image_url = '/uploads/a11bfe03-db9c-460f-a476-2b2a04510594.webp'
            
            cursor.execute("""
                INSERT INTO potholes (id, latitude, longitude, image_url, status, severity, city, upvotes, downvotes, reporter_device_id, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
            """, (pothole_id, lat, lng, image_url, status, severity, city, upvotes, downvotes, user_id, created_at))
            
            potholes_inserted += 1

            # Generar comentarios aleatorios para algunos baches
            if random.random() < 0.25: # 25% de los baches tendrán comentarios
                num_comments = random.randint(1, 3)
                for _ in range(num_comments):
                    comment_id = str(uuid.uuid4())
                    comment_text = random.choice(comment_templates)
                    comment_votes = random.randint(-2, 10)
                    comment_device = str(uuid.uuid4())
                    
                    comment_date = (datetime.datetime.fromisoformat(created_at) + datetime.timedelta(hours=random.randint(1, 24))).isoformat()
                    
                    cursor.execute("""
                        INSERT INTO comments (id, pothole_id, parent_id, device_id, text, votes, created_at)
                        VALUES (?, ?, NULL, ?, ?, ?, ?);
                    """, (comment_id, pothole_id, comment_device, comment_text, comment_votes, comment_date))
                    
                    comments_inserted += 1
                    
                    # 50% de probabilidad de tener una respuesta anidada (Reddit-style)
                    if random.random() < 0.5:
                        reply_id = str(uuid.uuid4())
                        reply_text = random.choice(reply_templates)
                        reply_votes = random.randint(-1, 5)
                        reply_device = str(uuid.uuid4())
                        reply_date = (datetime.datetime.fromisoformat(comment_date) + datetime.timedelta(hours=random.randint(1, 12))).isoformat()
                        
                        cursor.execute("""
                            INSERT INTO comments (id, pothole_id, parent_id, device_id, text, votes, created_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?);
                        """, (reply_id, pothole_id, comment_id, reply_device, reply_text, reply_votes, reply_date))
                        
                        comments_inserted += 1

        conn.commit()
        print(f"Sembrado completado con éxito.")
        print(f"Total de baches insertados: {potholes_inserted}")
        print(f"Total de comentarios/respuestas insertados: {comments_inserted}")

    except Exception as e:
        print("Error durante el sembrado:", e)
        conn.rollback()
    finally:
        conn.close()

if __name__ == '__main__':
    main()
