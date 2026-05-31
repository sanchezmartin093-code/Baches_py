# Bache-Radar Paraguay 🗺️🕳️
*Documento Vivo de Arquitectura y Especificaciones*
*Última actualización: 2026-05-31*

---

## 1. Visión General
**Bache-Radar Paraguay** es una PWA (Progressive Web App) Mobile-First diseñada para el mapeo colaborativo y gamificado de baches en el territorio paraguayo. Su principal objetivo es reducir la fricción en el reporte ciudadano mediante autenticación anónima y funcionamiento offline.

## 2. Arquitectura "Zero-Dependencies" (Prototipo Actual)
Para agilizar el desarrollo inicial sin requerir contenedores de Docker o servicios en la nube, el sistema opera con un stack 100% local:

*   **Frontend:** React (Vite) + Tailwind CSS v4 + Leaflet.js (con soporte integrado de `leaflet.heat` para mapas de calor y `leaflet.markercluster` para agrupación visual de marcadores).
*   **Backend:** API REST en Python (FastAPI).
*   **Base de Datos:** SQLite (Base de datos local `bache_radar.db` optimizada con modo WAL para concurrencia de sincronización masiva).
*   **Almacenamiento de Fotos:** Disco duro local (Carpeta estática `uploads/`).
*   **Caché Offline:** Service Workers (`sw.js` para interceptar y almacenar en caché tiles de OpenStreetMap y assets de la PWA) e IndexedDB (`localforage` para encolar reportes offline).

## 3. Flujo de Funcionamiento del Usuario
1.  **Captura Segura:** El usuario hace clic en el botón de cámara (FAB). La interfaz enciende la cámara trasera (`facingMode: environment`) del móvil de manera nativa mediante HTML5. Al cerrar o confirmar, se cierran adecuadamente los flujos de la cámara para liberar recursos de hardware.
2.  **Compresión Local:** Al confirmar la captura, la imagen se dibuja en un `<canvas>` y se convierte a formato **WebP** con calidad `0.8`. Esto reduce drásticamente el tamaño del archivo y purga silenciosamente metadatos EXIF (para privacidad).
3.  **Validación Geográfica:** El navegador extrae el GPS (solo vía HTTPS/Localhost). La posición se valida matemáticamente contra el Bounding Box de Paraguay (Lat: -27.6 a -19.0 | Lng: -62.7 a -54.2). Reportes extranjeros se descartan.
4.  **Subida/Sincronización:**
    *   *Si hay red:* El blob WebP y las coordenadas se envían al Backend vía POST.
    *   *Si NO hay red:* Se encolan en IndexedDB usando `localforage`. La app escucha el evento de red `online` en el navegador y desencadena automáticamente la sincronización en background de la cola acumulada.
5.  **Gamificación (Karma) y Moderación Colectiva:**
    *   Por cada reporte de bache nuevo válido, el Device ID del usuario acumula **+10 puntos de Karma**.
    *   Otros usuarios pueden validar el bache: confirmando su presencia (**upvote**, da **+2 puntos de Karma** al validador) o indicando que se ha reparado (**downvote**, da **+5 puntos de Karma** al validador).
    *   Si un bache recibe **3 o más downvotes (confirmaciones de reparación)**, el servidor cambia su estado automáticamente a `reparado_total`, ocultándolo de la visualización regular del mapa.
6.  **Participación en Hilos de Comentarios:** Cada bache cuenta con su propia sección de comentarios donde la comunidad puede interactuar. Es posible responder a un comentario existente para formar hilos anidados (estructurados jerárquicamente) y votar comentarios para ordenarlos según relevancia.

## 4. Paneles de Visualización y Análisis (Frontend)
El frontend integra dos vistas principales optimizadas:
*   **Mapa Interactivo (`/index.html`):** Centrado en la experiencia móvil y el reporte rápido. Ofrece:
    *   *Capa de Marcadores (Clustering):* Agrupa marcadores cercanos usando `leaflet.markercluster` en burbujas con color dinámico (Amarillo para <10 baches, Naranja para 10-49 y Rojo para 50+).
    *   *Capa de Calor (Heatmap):* Renderiza la densidad espacial de baches críticos mediante `leaflet.heat`.
*   **Panel de Control Vial (`/dashboard.html`):** Diseñado para visualización de escritorio o auditoría detallada. Ofrece:
    *   *KPIs clave:* Total de baches reportados, activos actuales, cantidad de baches de peligro crítico (severidad roja) y la tasa de solución porcentual.
    *   *Gráficas dinámicas:* Desglose por gravedad, baches por ciudad y una línea de tiempo del histórico de reportes (últimos 30 días agrupados por semana).
    *   *Buscador y Filtros:* Tabla interactiva con búsqueda por ID o dispositivo reportero, filtros por Ciudad, Severidad, Estado (Activo, Aniversario, Reparado) y ordenación configurable.

## 5. Estructura de Datos (Modelos)
El esquema relacional mapeado con SQLAlchemy se estructura de la siguiente manera:

### `User` (Ciudadano Anónimo)
*   `device_id`: UUID único generado por el cliente (String, llave primaria).
*   `karma`: Puntuación acumulada por reportar y verificar (Integer, default 0).
*   `created_at`: Fecha y hora de registro en el sistema (DateTime).

### `Pothole` (Bache)
*   `id`: UUID generado por el backend al registrarse (String, llave primaria).
*   `latitude` y `longitude`: Coordenadas geográficas de ubicación (Float).
*   `image_url`: Ruta local estática de la fotografía WebP almacenada (String).
*   `status`: Estado actual del reporte (`activo`, `reparado_parcial`, `reparado_total`, `aniversario`).
*   `severity`: Nivel de severidad asignado (`amarillo`, `naranja`, `rojo`).
*   `city`: Ciudad auto-detectada según el rango de coordenadas geográficas en Gran Asunción (`Asunción`, `Luque`, `San Lorenzo`, `Lambaré`, `Fernando de la Mora`, `Otros`).
*   `upvotes`: Cantidad de confirmaciones de actividad (Integer, default 0).
*   `downvotes`: Cantidad de confirmaciones de reparación (Integer, default 0).
*   `reporter_device_id`: ID del usuario que realizó el reporte original (String, Foreign Key).
*   `created_at`: Fecha y hora de creación (DateTime).

### `Comment` (Comentario)
*   `id`: UUID único generado por el backend (String, llave primaria).
*   `pothole_id`: ID del bache asociado (String, Foreign Key).
*   `parent_id`: ID del comentario padre, que permite estructurar hilos y respuestas anidadas (String, Foreign Key, nullable).
*   `device_id`: ID del dispositivo del autor del comentario (String, Foreign Key).
*   `text`: Contenido del texto ingresado (String).
*   `votes`: Puntuación del comentario sumada de forma acumulativa (+1 por upvote, -1 por downvote) (Integer, default 0).
*   `created_at`: Fecha y hora de creación (DateTime).

## 6. Roadmap e Ideas a Futuro
> Este apartado evolucionará conforme iteremos en el MVP.

*   **Fase de Producción:** Migración de la base de datos a **PostgreSQL con PostGIS** para clustering geoespacial y consultas geográficas avanzadas de alto rendimiento, y **Supabase Storage** para albergar las fotos en un CDN.
*   **Autenticación Híbrida:** Mantener el modo anónimo por defecto, pero permitir "vincular" el Device ID a una cuenta de Google/Apple para guardar el karma si se cambia de teléfono.
*   **Automatización del Bache-Aniversario:** Configurar un Cron Job que llame periódicamente a `/api/v1/potholes/anniversary-check` para marcar baches sin reparar con antigüedad mayor a 30 días como "aniversario" y asignarles un icono especial en el mapa (ej. pastel de cumpleaños) para incentivar la viralidad.
*   **Bypass de Aprobación Municipal:** Integrar alertas vía bot de Telegram o X (Twitter) etiquetando a los municipios correspondientes de manera automatizada tras validación colectiva.

---
*Nota para Agentes IA:* Este archivo debe actualizarse de forma automática cada vez que se agreguen nuevos modelos a la base de datos o se aprueben nuevas características en el diseño de la API o la interfaz.
