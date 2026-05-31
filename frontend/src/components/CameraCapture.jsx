import { useRef, useState, useEffect } from 'react';
import localforage from 'localforage';

async function queueReportOffline(latitude, longitude, deviceId, photoDataUrl, severity) {
  try {
    const offlineQueue = await localforage.getItem('offline_potholes') || [];
    const newReport = {
      id: crypto.randomUUID ? crypto.randomUUID() : 'off-' + Math.random().toString(36).substring(2),
      latitude,
      longitude,
      device_id: deviceId,
      photoDataUrl,
      severity,
      created_at: new Date().toISOString()
    };
    offlineQueue.push(newReport);
    await localforage.setItem('offline_potholes', offlineQueue);
    alert('⚠️ Estás offline o el servidor no responde. Tu reporte ha sido guardado localmente y se subirá automáticamente cuando vuelvas a tener conexión.');
    window.dispatchEvent(new CustomEvent('offline-reports-updated'));
  } catch (err) {
    console.error("Error guardando reporte offline:", err);
    alert('❌ Error al guardar el reporte de forma offline.');
  }
}

export default function CameraCapture({ onClose }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [hasError, setHasError] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [flash, setFlash] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState(null);
  const [severity, setSeverity] = useState('amarillo');

  useEffect(() => {
    let currentStream = null;

    async function initCamera() {
      // 1. Manejo estricto de HTTPS / Dispositivos sin API
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setHasError('Navegador no soporta cámara o necesitas usar HTTPS / red local segura.');
        return;
      }
      try {
        currentStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: "environment" } }
        });
        if (videoRef.current) {
          videoRef.current.srcObject = currentStream;
        }
      } catch {
        try {
          currentStream = await navigator.mediaDevices.getUserMedia({ video: true });
          if (videoRef.current) {
            videoRef.current.srcObject = currentStream;
          }
        } catch {
          setHasError('No se pudo acceder a la cámara. Revisa los permisos de tu navegador.');
        }
      }
    }
    initCamera();

    return () => {
      if (currentStream) {
        currentStream.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  const takePhoto = () => {
    if (hasError || isProcessing || photoDataUrl) return;
    
    if (videoRef.current && canvasRef.current) {
      // Efecto interactivo de Flash (Pantallazo blanco)
      setFlash(true);
      setTimeout(() => setFlash(false), 150);

      const canvas = canvasRef.current;
      const context = canvas.getContext('2d');
      canvas.width = videoRef.current.videoWidth;
      canvas.height = videoRef.current.videoHeight;
      context.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      
      const webpDataUrl = canvas.toDataURL('image/webp', 0.8);
      // Poner la foto en revisión en lugar de enviar directo
      setPhotoDataUrl(webpDataUrl);
    }
  };

  const retryPhoto = () => {
    setPhotoDataUrl(null); // Vuelve al modo cámara en vivo
  };

  const confirmPhoto = async () => {
    // 2. Manejo de error de GPS por falta de HTTPS
    if (!("geolocation" in navigator)) {
      alert('La Geolocalización no está soportada o fue bloqueada (Asegúrate de usar HTTPS o localhost).');
      return;
    }

    setIsProcessing(true);
    
    // Obtener o generar Device ID anónimo
    let deviceId = localStorage.getItem('bache_device_id');
    if (!deviceId) {
      deviceId = crypto.randomUUID ? crypto.randomUUID() : 'dev-' + Math.random().toString(36).substring(2);
      localStorage.setItem('bache_device_id', deviceId);
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        const inParaguay = (latitude >= -27.6 && latitude <= -19.0 && longitude >= -62.7 && longitude <= -54.2);
        
        if (!inParaguay) {
          setIsProcessing(false);
          alert('❌ Ubicación fuera de Paraguay. No se puede generar el reporte.');
          return;
        }

        // Si el usuario está offline explícitamente, guardamos en cola local de inmediato
        if (!navigator.onLine) {
          await queueReportOffline(latitude, longitude, deviceId, photoDataUrl, severity);
          setIsProcessing(false);
          onClose();
          return;
        }

        try {
          // Convertir DataURL (WebP) a Blob
          const res = await fetch(photoDataUrl);
          const blob = await res.blob();

          // Preparar FormData
          const formData = new FormData();
          formData.append('latitude', latitude);
          formData.append('longitude', longitude);
          formData.append('device_id', deviceId);
          formData.append('severity', severity);
          formData.append('image', blob, 'bache.webp');

          // POST a FastAPI Local
          const apiResponse = await fetch('http://localhost:8000/api/v1/potholes', {
            method: 'POST',
            body: formData,
          });

          if (!apiResponse.ok) {
            throw new Error(`Error del servidor: ${apiResponse.status}`);
          }

          const data = await apiResponse.json();
          alert(`✅ ¡Bache reportado con éxito! (+${data.karma_earned} Karma)`);
          
          // Disparar evento para actualizar el karma en el Header
          window.dispatchEvent(new CustomEvent('karma-updated', { detail: data.karma_earned }));
          onClose();
        } catch (error) {
          console.warn("Fallo en la subida directa, encolando offline:", error);
          await queueReportOffline(latitude, longitude, deviceId, photoDataUrl, severity);
          onClose();
        } finally {
          setIsProcessing(false);
        }
      },
      (err) => {
        setIsProcessing(false);
        alert('Activa tu GPS y otorga permisos para poder reportar. (' + err.message + ')');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="flex flex-col h-full bg-black relative">
      {/* Efecto visual Flash */}
      {flash && <div className="absolute inset-0 bg-white z-[3000] opacity-80 transition-opacity duration-150" />}

      {/* Selector de Gravedad flotante sobre la foto capturada */}
      {photoDataUrl && (
        <div className="absolute bottom-36 left-4 right-4 z-[2500] bg-brand-dark/95 backdrop-blur-md p-4 rounded-2xl border border-white/10 shadow-2xl flex flex-col items-center gap-3 select-none">
          <p className="text-xs font-bold text-white/50 uppercase tracking-wider">Gravedad del bache</p>
          <div className="flex gap-2 w-full">
            {[
              { id: 'amarillo', color: 'bg-yellow-500 text-black', label: 'Amarillo', sub: 'Desgaste' },
              { id: 'naranja', color: 'bg-orange-500 text-white', label: 'Naranja', sub: 'Crítico' },
              { id: 'rojo', color: 'bg-red-600 text-white animate-pulse', label: 'Rojo', sub: 'Rompe llantas' }
            ].map(opt => (
              <button
                key={opt.id}
                onClick={() => setSeverity(opt.id)}
                className={`flex-1 py-2 px-1.5 rounded-xl border transition-all flex flex-col items-center justify-center cursor-pointer ${
                  severity === opt.id 
                    ? `${opt.color} border-white shadow-lg scale-105 font-black` 
                    : 'bg-white/5 border-white/5 hover:bg-white/10 text-white/80'
                }`}
              >
                <span className="text-xs font-black">{opt.label}</span>
                <span className="text-[9px] opacity-75 font-normal text-center leading-tight">{opt.sub}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Overlay de procesamiento (Loading UI interactivo) */}
      {isProcessing && (
        <div className="absolute inset-0 z-[3000] bg-black/60 flex flex-col items-center justify-center backdrop-blur-sm">
          <div className="w-12 h-12 border-4 border-brand-amber border-t-transparent rounded-full animate-spin"></div>
          <p className="text-white font-bold mt-4 animate-pulse">Obteniendo coordenadas GPS precisas...</p>
        </div>
      )}

      {/* Visor de la cámara o Foto Congelada */}
      <div className="flex-1 relative flex items-center justify-center overflow-hidden">
        {hasError ? (
          <div className="text-red-400 p-8 text-center bg-gray-900 mx-4 rounded-xl shadow-lg border border-red-500/30">
            <p className="text-3xl mb-4">📷🚫</p>
            <p className="text-lg font-bold mb-2">Error de Cámara</p>
            <p className="text-sm opacity-80">{hasError}</p>
          </div>
        ) : photoDataUrl ? (
          <img src={photoDataUrl} alt="Borrador de bache" className="object-cover w-full h-full" />
        ) : (
          <video 
            ref={videoRef} 
            autoPlay 
            playsInline 
            className="object-cover w-full h-full"
          />
        )}
        <canvas ref={canvasRef} className="hidden" />
      </div>

      {/* Controles Dinámicos (Foto vs Revisión) */}
      <div className="h-32 bg-brand-dark p-6 flex justify-between items-center border-t border-white/10 shadow-[0_-4px_10px_rgba(0,0,0,0.5)]">
        {photoDataUrl ? (
          <>
            <button onClick={retryPhoto} className="text-red-400 hover:text-red-300 font-medium px-4 py-2">
              Reintentar
            </button>
            <button 
              onClick={confirmPhoto}
              disabled={isProcessing}
              className="bg-brand-success hover:bg-green-400 text-brand-dark font-bold px-8 py-3 rounded-full shadow-lg active:scale-95 transition-transform disabled:opacity-50"
            >
              Confirmar
            </button>
          </>
        ) : (
          <>
            <button onClick={onClose} className="text-white hover:text-gray-300 font-medium px-4 py-2">
              Volver
            </button>
            <button 
              onClick={takePhoto}
              disabled={hasError}
              className={`w-16 h-16 rounded-full border-4 ${hasError ? 'border-gray-500 bg-gray-400' : 'border-brand-amber bg-white'} flex items-center justify-center active:scale-90 transition-transform cursor-pointer disabled:opacity-50 disabled:active:scale-100`}
            >
              <div className={`w-12 h-12 rounded-full border-2 border-transparent ${hasError ? 'bg-gray-500' : 'bg-brand-amber'}`} />
            </button>
            <div className="w-20" />
          </>
        )}
      </div>
    </div>
  );
}
