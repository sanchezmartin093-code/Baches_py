import { useEffect, useState, useRef } from 'react';
import { MapContainer, TileLayer, useMapEvents, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import 'leaflet.heat';
import { hexbin } from 'd3-hexbin';

// Diseñar Marcadores SVG Personalizados Premium con colores inline, minimalistas y sin emojis (excepto aniversario)
const createPotholeIcon = (status, severity, upvotes) => {
  let color1;
  let color2;
  let emoji = "";
  let pulseHtml = "";
  let size;

  if (status === "aniversario") {
    color1 = "#d946ef"; // fuchsia-500
    color2 = "#a21caf"; // fuchsia-700
    emoji = "🎂";
    size = 28;
    pulseHtml = `
      <span class="absolute -top-1 -right-1 flex h-4 w-4">
        <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-fuchsia-400 opacity-75"></span>
        <span class="relative inline-flex rounded-full h-4 w-4 bg-fuchsia-500 flex items-center justify-center text-[8px]">🎉</span>
      </span>
    `;
  } else if (status === "reparado_parcial") {
    color1 = "#38bdf8"; // sky-400
    color2 = "#0369a1"; // sky-700
    size = 14;
  } else {
    // Activo estándar - color y tamaño compacto sin emojis
    size = 14;
    if (severity === "rojo") {
      color1 = "#ef4444"; // red-500
      color2 = "#b91c1c"; // red-700
      pulseHtml = `
        <span class="absolute -inset-0.5 rounded-full animate-ping bg-red-500/35 pointer-events-none"></span>
      `;
    } else if (severity === "naranja") {
      color1 = "#f97316"; // orange-500
      color2 = "#c2410c"; // orange-700
    } else { // amarillo
      color1 = "#fbbf24"; // amber-400
      color2 = "#d97706"; // amber-600
    }
  }

  // Si tiene muchos upvotes, lo hacemos ligeramente más grande para destacar
  if (status !== "aniversario" && upvotes > 3) {
    size = 18;
  }

  const radius = size / 2;
  const isAniv = status === "aniversario";

  return L.divIcon({
    html: `
      <div class="relative flex items-center justify-center rounded-full border ${isAniv ? 'border-2' : 'border'} border-white shadow-[0_2px_6px_rgba(0,0,0,0.5)]" 
           style="width: ${size}px; height: ${size}px; background: linear-gradient(135deg, ${color1}, ${color2});">
        ${emoji ? `<span class="text-xs select-none" style="margin-top: -1px;">${emoji}</span>` : ""}
        ${pulseHtml}
      </div>
    `,
    className: "bg-transparent border-none",
    iconSize: [size, size],
    iconAnchor: [radius, radius],
    popupAnchor: [0, -radius]
  });
};

// Componente para manejar eventos del mapa y pasar los bounds al componente padre
function MapEvents({ onBoundsChange, onMapClick }) {
  const map = useMapEvents({
    moveend(e) {
      onBoundsChange(e.target.getBounds());
    },
    click() {
      if (onMapClick) {
        onMapClick();
      }
    }
  });

  useEffect(() => {
    if (map) {
      onBoundsChange(map.getBounds());
    }
  }, [map, onBoundsChange]);

  return null;
}

// Componente para agrupar marcadores mediante Leaflet.markercluster
function MarkerClusterGroup({ potholes, handleVote }) {
  const map = useMap();
  const clusterGroupRef = useRef(null);
  const markerRefs = useRef({});

  useEffect(() => {
    if (!map) return;

    // Inicializar el Marker Cluster Group con burbujas de colores sólidos de alta visibilidad
    const clusterGroup = L.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 45, // Agrupa marcadores dentro de 45px
      iconCreateFunction: (cluster) => {
        const childCount = cluster.getChildCount();
        let bgClass = 'bg-yellow-500 text-slate-950'; // Amarillo (<10)
        
        if (childCount >= 50) {
          bgClass = 'bg-red-600 text-white'; // Rojo (50+)
        } else if (childCount >= 10) {
          bgClass = 'bg-orange-500 text-slate-950'; // Naranja (10-49)
        }

        return L.divIcon({
          html: `
            <div class="relative flex items-center justify-center rounded-full font-black shadow-[0_4px_12px_rgba(0,0,0,0.5)] border border-white/20 select-none animate-fade-in ${bgClass}" 
                 style="width: 36px; height: 36px;">
              <span style="font-family: monospace; font-size: 12px; line-height: 1;">${childCount}</span>
            </div>
          `,
          className: 'marker-cluster bg-transparent border-none',
          iconSize: [36, 36],
          iconAnchor: [18, 18]
        });
      }
    });

    clusterGroupRef.current = clusterGroup;
    map.addLayer(clusterGroup);

    // Escuchar el evento personalizado de enfoque
    const handleFocus = (e) => {
      const { potholeId, latitude, longitude } = e.detail;
      const marker = markerRefs.current[potholeId];
      if (marker && clusterGroupRef.current) {
        clusterGroupRef.current.zoomToShowLayer(marker, () => {
          marker.openPopup();
        });
      } else {
        map.setView([latitude, longitude], 17, { animate: true, duration: 1.2 });
      }
    };

    window.addEventListener('focus-pothole', handleFocus);

    return () => {
      window.removeEventListener('focus-pothole', handleFocus);
      if (clusterGroupRef.current) {
        map.removeLayer(clusterGroupRef.current);
      }
    };
  }, [map]);

  // Actualizar los marcadores cuando los baches cambien
  useEffect(() => {
    if (!clusterGroupRef.current || !map) return;

    const clusterGroup = clusterGroupRef.current;
    clusterGroup.clearLayers();
    markerRefs.current = {};

    potholes.forEach(p => {
      const marker = L.marker([p.latitude, p.longitude], {
        icon: createPotholeIcon(p.status, p.severity, p.upvotes || 0)
      });

      markerRefs.current[p.id] = marker;

      // Popup
      const popupEl = document.createElement('div');
      popupEl.className = 'flex flex-col items-center p-1.5 min-w-[200px] text-gray-900';
      
      const isAniversary = p.status === 'aniversario';
      const isReparadoParcial = p.status === 'reparado_parcial';
      const badgeColor = isAniversary ? 'bg-fuchsia-600' : isReparadoParcial ? 'bg-sky-600' : 'bg-red-600';
      const statusLabel = isAniversary ? '🎂 Aniversario' : p.status.toUpperCase();

      popupEl.innerHTML = `
        <div class="relative w-full h-32 mb-2 rounded overflow-hidden shadow-sm bg-gray-200 border border-gray-300">
          <img src="http://localhost:8000${p.image_url}" alt="Bache" class="w-full h-full object-cover select-none pointer-events-none" />
          <span class="absolute top-2 left-2 text-[9px] font-bold px-2 py-0.5 rounded-full text-white shadow-sm tracking-wide ${badgeColor}">
            ${statusLabel}
          </span>
          ${p.created_at ? `
            <span class="absolute bottom-2 right-2 text-[8px] font-mono font-bold px-1.5 py-0.5 rounded bg-black/65 text-white/90 backdrop-blur-[2px] border border-white/10 shadow-sm select-none">
              📅 ${new Date(p.created_at).toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit', year: 'numeric' })}
            </span>
          ` : ''}
        </div>
        <div class="flex gap-4 text-[10px] font-bold text-gray-500 mb-2">
          <span>👍 ${p.upvotes || 0} siguen</span>
          <span>🛠️ ${p.downvotes || 0} reparado</span>
        </div>
      `;

      const actionRow = document.createElement('div');
      actionRow.className = 'flex gap-1.5 w-full justify-between';

      const btnUp = document.createElement('button');
      btnUp.className = 'flex-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[10px] font-bold transition-all border border-slate-300 active:scale-95 flex items-center justify-center gap-1 cursor-pointer';
      btnUp.innerHTML = '<span>⚠️ Sigue ahí</span>';
      btnUp.onclick = () => handleVote(p.id, 'upvote');

      const btnDown = document.createElement('button');
      btnDown.className = 'flex-1 py-1.5 px-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded text-[10px] font-bold transition-all border border-emerald-300 active:scale-95 flex items-center justify-center gap-1 cursor-pointer';
      btnDown.innerHTML = '<span>🛠️ Reparado</span>';
      btnDown.onclick = () => handleVote(p.id, 'downvote');

      actionRow.appendChild(btnUp);
      actionRow.appendChild(btnDown);
      popupEl.appendChild(actionRow);

      const btnComments = document.createElement('button');
      btnComments.className = 'w-full mt-2 py-1.5 px-2 bg-slate-800 hover:bg-slate-700 text-white rounded text-[10px] font-bold transition-all border border-slate-700 active:scale-95 flex items-center justify-center gap-1 cursor-pointer';
      btnComments.innerHTML = '<span>💬 Ver Comentarios e Hilos</span>';
      btnComments.onclick = () => {
        window.dispatchEvent(new CustomEvent('open-pothole-details', { detail: p }));
      };
      popupEl.appendChild(btnComments);

      const popup = L.popup({ className: 'custom-popup' }).setContent(popupEl);
      marker.bindPopup(popup);

      // Point 3: Vista Previa Rápida (Tooltip Hover)
      const tooltipHtml = `
        <div class="flex items-center gap-3 bg-brand-dark/95 backdrop-blur-xl border border-white/10 rounded-xl p-2 shadow-2xl text-white">
          <div class="relative w-12 h-12 rounded-lg overflow-hidden border border-white/20 shrink-0">
            <img src="http://localhost:8000${p.image_url}" class="w-full h-full object-cover" />
            <span class="absolute bottom-0 right-0 bg-black/60 px-1 text-[8px] font-bold text-white backdrop-blur-md">
              ${p.created_at ? new Date(p.created_at).toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit' }) : ''}
            </span>
          </div>
          <div class="flex flex-col gap-0.5">
            <span class="text-[10px] font-black uppercase tracking-wider ${isAniversary ? 'text-fuchsia-400' : isReparadoParcial ? 'text-sky-400' : 'text-brand-amber'}">
              ${statusLabel}
            </span>
            <div class="flex gap-2 text-[9px] font-bold text-white/70">
              <span class="flex items-center gap-0.5"><span class="text-xs">👍</span> ${p.upvotes || 0}</span>
              <span class="flex items-center gap-0.5"><span class="text-xs">🛠️</span> ${p.downvotes || 0}</span>
            </div>
          </div>
        </div>
      `;
      marker.bindTooltip(tooltipHtml, { 
        direction: 'top', 
        className: 'bg-transparent border-none shadow-none p-0', 
        offset: [0, -radius - 5],
        opacity: 1
      });

      clusterGroup.addLayer(marker);
    });

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [potholes, map]);

  return null;
}

function HeatmapLayer({ potholes }) {
  const map = useMap();
  const heatLayerRef = useRef(null);

  useEffect(() => {
    if (!map) return;

    // Remove existing if any
    if (heatLayerRef.current) {
      map.removeLayer(heatLayerRef.current);
    }

    // Convert potholes to heat data: [lat, lng, intensity]
    const heatData = potholes.map(p => {
      let intensity = 0.5; // amarillo
      if (p.severity === 'naranja') intensity = 0.8;
      if (p.severity === 'rojo') intensity = 1.0;
      return [p.latitude, p.longitude, intensity];
    });

    const heatLayer = L.heatLayer(heatData, {
      radius: 25,
      blur: 15,
      maxZoom: 16,
      gradient: {
        0.4: '#fbbf24', // amber-400
        0.7: '#f97316', // orange-500
        1.0: '#ef4444'  // red-500
      }
    });

    heatLayerRef.current = heatLayer;
    map.addLayer(heatLayer);

    return () => {
      if (heatLayerRef.current) {
        map.removeLayer(heatLayerRef.current);
      }
    };
  }, [map, potholes]);

  return null;
}

// Componente para Capa de Grilla Hexagonal (Punto 5)
function HexbinLayerComponent({ potholes }) {
  const map = useMap();
  const hexLayerRef = useRef(null);

  useEffect(() => {
    if (!map) return;

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
    svg.appendChild(g);

    svg.classList.add('leaflet-zoom-hide');
    svg.style.position = 'absolute';
    svg.style.top = '0';
    svg.style.left = '0';
    svg.style.pointerEvents = 'none';

    const overlayPane = map.getPanes().overlayPane;
    overlayPane.appendChild(svg);

    const colorScale = (count) => {
      const colors = ["#fef0d9", "#fdcc8a", "#fc8d59", "#e34a33", "#b30000"];
      if (count >= 15) return colors[4];
      if (count >= 8) return colors[3];
      if (count >= 4) return colors[2];
      if (count >= 2) return colors[1];
      return colors[0];
    };

    const updateHexbins = () => {
      const bounds = map.getBounds();
      const topLeft = map.latLngToLayerPoint(bounds.getNorthWest());
      const size = map.getSize();

      L.DomUtil.setPosition(svg, topLeft);
      svg.setAttribute('width', size.x);
      svg.setAttribute('height', size.y);
      svg.setAttribute('viewBox', `${topLeft.x} ${topLeft.y} ${size.x} ${size.y}`);

      const points = potholes
        .filter(p => bounds.contains([p.latitude, p.longitude]))
        .map(p => {
          const pt = map.latLngToLayerPoint([p.latitude, p.longitude]);
          return [pt.x, pt.y];
        });

      const radius = 35; // Tamaño del hexágono ajustado
      const hex = hexbin().radius(radius).x(d => d[0]).y(d => d[1]);
      const bins = hex(points);

      g.innerHTML = '';
      bins.forEach(bin => {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute('d', hex.hexagon());
        path.setAttribute('transform', `translate(${bin.x},${bin.y})`);
        path.setAttribute('fill', colorScale(bin.length));
        path.setAttribute('fill-opacity', '0.7');
        path.setAttribute('stroke', '#ffffff');
        path.setAttribute('stroke-width', '1.5');
        path.setAttribute('stroke-opacity', '0.4');
        path.classList.add('transition-all', 'duration-300'); // Smooth color transition if needed
        g.appendChild(path);
      });
    };

    map.on('moveend zoomend', updateHexbins);
    updateHexbins();
    hexLayerRef.current = svg;

    return () => {
      map.off('moveend zoomend', updateHexbins);
      if (hexLayerRef.current && hexLayerRef.current.parentNode === overlayPane) {
        overlayPane.removeChild(hexLayerRef.current);
      }
    };
  }, [map, potholes]);

  return null;
}

// Componente para Seguimiento GPS en Tiempo Real (Punto 6)
function LocationTracker({ tracking }) {
  const map = useMap();
  const markerRef = useRef(null);

  useEffect(() => {
    if (!tracking) {
      if (markerRef.current) {
        map.removeLayer(markerRef.current);
        markerRef.current = null;
      }
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const latlng = [latitude, longitude];

        // Centrar mapa suavemente
        map.setView(latlng, map.getZoom() < 16 ? 16 : map.getZoom(), { animate: true, duration: 1.5 });

        if (!markerRef.current) {
          const icon = L.divIcon({
            html: `
              <div class="relative flex items-center justify-center w-6 h-6">
                <div class="absolute w-12 h-12 bg-blue-500/20 rounded-full animate-ping"></div>
                <div class="relative w-4 h-4 bg-blue-500 rounded-full border-2 border-white shadow-[0_0_12px_rgba(59,130,246,0.9)]"></div>
              </div>
            `,
            className: 'bg-transparent border-none',
            iconSize: [24, 24],
            iconAnchor: [12, 12]
          });
          markerRef.current = L.marker(latlng, { icon, zIndexOffset: 1000 }).addTo(map);
        } else {
          markerRef.current.setLatLng(latlng);
        }
      },
      (err) => {
        console.error("Geolocation error:", err);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
      if (markerRef.current) {
        map.removeLayer(markerRef.current);
        markerRef.current = null;
      }
    };
  }, [tracking, map]);

  return null;
}


export default function MapEngine({ potholes, onBoundsChange, fetchPotholes, showPanel, onMapClick, isDarkMode }) {
  const [position] = useState([-25.2865, -57.6363]); // Asunción por defecto
  const [showLegend, setShowLegend] = useState(true); // Control de la leyenda colapsable
  
  // Punto 4: Estado unificado de capas (active, heatmap, hexbin, repaired)
  const [activeLayer, setActiveLayer] = useState('active'); 
  const [showLayersMenu, setShowLayersMenu] = useState(false); // Toggle para el menú flotante
  
  // Punto 6: Estado de seguimiento
  const [tracking, setTracking] = useState(false);

  const legendPositionClass = "top-24 right-6 md:top-24 md:right-6";



  const handleVote = async (potholeId, voteType) => {
    let deviceId = localStorage.getItem('bache_device_id');
    if (!deviceId) return;

    try {
      const formData = new FormData();
      formData.append('vote_type', voteType);
      formData.append('device_id', deviceId);

      const res = await fetch(`http://localhost:8000/api/v1/potholes/${potholeId}/vote`, {
        method: 'POST',
        body: formData
      });

      if (res.ok) {
        const data = await res.json();
        alert(`👍 Voto registrado con éxito. (+${data.karma_earned} Karma)`);
        
        window.dispatchEvent(new CustomEvent('karma-updated', { detail: data.karma_earned }));
        fetchPotholes();
      } else {
        const errData = await res.json();
        alert(`❌ Error al votar: ${errData.detail || 'Error desconocido'}`);
      }
    } catch {
      alert(`❌ Error de red al registrar tu voto.`);
    }
  };

  return (
    <div className="relative w-full h-full z-0">
      <MapContainer 
        center={position} 
        zoom={14} 
        className="w-full h-full z-0"
        zoomControl={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://carto.com/attributions">CARTO</a>'
          url={isDarkMode 
            ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
            : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
          }
        />
        
        {activeLayer === 'heatmap' && <HeatmapLayer potholes={potholes} />}
        {activeLayer === 'hexbin' && <HexbinLayerComponent potholes={potholes} />}
        
        {/* Capas basadas en marcadores */}
        {(activeLayer === 'active' || activeLayer === 'repaired') && (
          <MarkerClusterGroup 
            potholes={activeLayer === 'repaired' ? potholes.filter(p => p.status === 'reparado_parcial') : potholes} 
            handleVote={handleVote} 
          />
        )}

        <MapEvents onBoundsChange={onBoundsChange} onMapClick={onMapClick} />
        <LocationTracker tracking={tracking} />
      </MapContainer>

      {/* Panel de Control Flotante (Derecha) para Capas y Seguimiento */}
      <div className="absolute z-[1000] right-6 top-1/2 -translate-y-1/2 flex flex-col gap-3">
        {/* Botón de Seguimiento GPS (Punto 6) */}
        <button
          onClick={() => {
            if (!tracking && navigator.geolocation) {
              navigator.geolocation.getCurrentPosition(() => setTracking(true), () => alert("Se requieren permisos de GPS."));
            } else {
              setTracking(false);
            }
          }}
          className={`w-12 h-12 rounded-full flex items-center justify-center shadow-2xl backdrop-blur-xl border transition-all ${
            tracking 
              ? 'bg-blue-600/90 border-blue-400 text-white animate-pulse-glow' 
              : 'bg-brand-dark/90 border-white/10 text-white/80 hover:bg-brand-dark hover:text-white'
          }`}
          title="Modo Copiloto / Seguimiento"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"></path></svg>
        </button>

        {/* Botón de Capas (Punto 4) */}
        <div className="relative">
          <button
            onClick={() => setShowLayersMenu(!showLayersMenu)}
            className={`w-12 h-12 rounded-full flex items-center justify-center shadow-2xl backdrop-blur-xl border transition-all ${
              showLayersMenu 
                ? 'bg-brand-amber text-brand-dark border-brand-amber' 
                : 'bg-brand-dark/90 border-white/10 text-white/80 hover:bg-brand-dark hover:text-white'
            }`}
            title="Capas Avanzadas"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16m-7 6h7"></path></svg>
          </button>

          {/* Menú de Capas Glassmorphic */}
          {showLayersMenu && (
            <div className="absolute right-16 top-0 w-64 bg-brand-dark/95 backdrop-blur-xl border border-white/10 shadow-2xl rounded-2xl p-3 flex flex-col gap-2 animate-fade-in origin-right">
              <h4 className="text-xs font-black uppercase tracking-wider text-brand-amber border-b border-white/10 pb-2 mb-1 px-2">Capas del Mapa</h4>
              
              <button onClick={() => setActiveLayer('active')} className={`flex items-center justify-between p-2 rounded-xl transition-all ${activeLayer === 'active' ? 'bg-white/10' : 'hover:bg-white/5'}`}>
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.5)]"></span>
                  <span className="text-sm font-bold text-white">Baches Activos</span>
                </div>
                {activeLayer === 'active' && <span className="text-brand-amber">✓</span>}
              </button>

              <button onClick={() => setActiveLayer('repaired')} className={`flex items-center justify-between p-2 rounded-xl transition-all ${activeLayer === 'repaired' ? 'bg-white/10' : 'hover:bg-white/5'}`}>
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]"></span>
                  <span className="text-sm font-bold text-white">Reparaciones</span>
                </div>
                {activeLayer === 'repaired' && <span className="text-brand-amber">✓</span>}
              </button>

              <button onClick={() => setActiveLayer('heatmap')} className={`flex items-center justify-between p-2 rounded-xl transition-all ${activeLayer === 'heatmap' ? 'bg-white/10' : 'hover:bg-white/5'}`}>
                <div className="flex items-center gap-2">
                  <span className="text-base">🔥</span>
                  <span className="text-sm font-bold text-white">Mapa de Calor</span>
                </div>
                {activeLayer === 'heatmap' && <span className="text-brand-amber">✓</span>}
              </button>

              <button onClick={() => setActiveLayer('hexbin')} className={`flex items-center justify-between p-2 rounded-xl transition-all ${activeLayer === 'hexbin' ? 'bg-white/10' : 'hover:bg-white/5'}`}>
                <div className="flex items-center gap-2">
                  <span className="text-base">🐝</span>
                  <span className="text-sm font-bold text-white">Grilla Analítica</span>
                </div>
                {activeLayer === 'hexbin' && <span className="text-brand-amber">✓</span>}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Leyenda Colapsable del Mapa */}
      {showLegend ? (
        <div 
          className={`absolute z-[1000] w-60 p-4 rounded-2xl bg-brand-dark/95 backdrop-blur-xl border border-white/10 text-white shadow-2xl space-y-3.5 select-none animate-fade-in opacity-70 hover:opacity-100 active:opacity-100 focus-within:opacity-100 transition-opacity duration-300 cursor-pointer ${legendPositionClass}`}
        >
          {activeLayer === 'heatmap' ? (
            // Leyenda propia para el Mapa de Calor
            <>
              <div className="flex justify-between items-center border-b border-white/10 pb-1.5">
                <h4 className="text-xs font-black uppercase tracking-wider text-brand-amber flex items-center gap-1">
                  <span>🔥</span> Densidad de Baches
                </h4>
                <button 
                  onClick={() => setShowLegend(false)}
                  className="text-white/40 hover:text-white transition-colors cursor-pointer text-[10px]"
                  title="Ocultar Leyenda"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-2">
                <h5 className="text-[8px] font-black text-white/40 uppercase tracking-widest">Intensidad de Riesgo</h5>
                <div className="h-3 w-full rounded-md bg-gradient-to-r from-blue-500 via-yellow-400 to-red-600 border border-white/10" />
                <div className="flex justify-between text-[9px] font-bold text-white/60">
                  <span>Baja (Aislado)</span>
                  <span>Media</span>
                  <span>Alta (Crítica)</span>
                </div>
              </div>

              <div className="text-[10px] text-white/50 leading-relaxed border-t border-white/5 pt-2">
                Visualización termográfica del peligro vial. Las concentraciones rojas alertan sobre múltiples reportes de baches activos y severos acumulados en la misma zona.
              </div>
            </>
          ) : activeLayer === 'hexbin' ? (
            // Leyenda propia para la Grilla Hexagonal
            <>
              <div className="flex justify-between items-center border-b border-white/10 pb-1.5">
                <h4 className="text-xs font-black uppercase tracking-wider text-brand-amber flex items-center gap-1">
                  <span>🐝</span> Grilla Analítica
                </h4>
                <button 
                  onClick={() => setShowLegend(false)}
                  className="text-white/40 hover:text-white transition-colors cursor-pointer text-[10px]"
                  title="Ocultar Leyenda"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-2">
                <h5 className="text-[8px] font-black text-white/40 uppercase tracking-widest">Densidad por Hexágono</h5>
                <div className="flex items-center gap-1">
                  <div className="h-4 flex-1 rounded bg-[#fef0d9] border border-white/20"></div>
                  <div className="h-4 flex-1 rounded bg-[#fdcc8a] border border-white/20"></div>
                  <div className="h-4 flex-1 rounded bg-[#fc8d59] border border-white/20"></div>
                  <div className="h-4 flex-1 rounded bg-[#e34a33] border border-white/20"></div>
                  <div className="h-4 flex-1 rounded bg-[#b30000] border border-white/20"></div>
                </div>
                <div className="flex justify-between text-[9px] font-bold text-white/60">
                  <span>Pocos</span>
                  <span>Numerosos</span>
                </div>
              </div>
            </>
          ) : activeLayer === 'repaired' ? (
            // Leyenda para Baches Reparados
            <>
              <div className="flex justify-between items-center border-b border-white/10 pb-1.5">
                <h4 className="text-xs font-black uppercase tracking-wider text-brand-amber flex items-center gap-1">
                  <span>✅</span> Zonas Reparadas
                </h4>
                <button 
                  onClick={() => setShowLegend(false)}
                  className="text-white/40 hover:text-white transition-colors cursor-pointer text-[10px]"
                  title="Ocultar Leyenda"
                >
                  ✕
                </button>
              </div>
              <div className="space-y-1.5 text-[10px]">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 border border-white/20"></span>
                  <span className="text-white/80">Reparado (Por confirmar)</span>
                </div>
              </div>
            </>
          ) : (
            // Leyenda de Simbología Vial Regular
            <>
              <div className="flex justify-between items-center border-b border-white/10 pb-1.5">
                <h4 className="text-xs font-black uppercase tracking-wider text-brand-amber flex items-center gap-1">
                  <span>🗺️</span> Simbología Vial
                </h4>
                <button 
                  onClick={() => setShowLegend(false)}
                  className="text-white/40 hover:text-white transition-colors cursor-pointer text-[10px]"
                  title="Ocultar Leyenda"
                >
                  ✕
                </button>
              </div>
              
              {/* Escala de Clusters */}
              <div className="space-y-1.5">
                <h5 className="text-[8px] font-black text-white/40 uppercase tracking-widest">Zonas de Densidad (Clúster)</h5>
                <div className="grid grid-cols-3 gap-1.5 text-[9px] font-bold text-center">
                  <div className="py-1 rounded bg-yellow-500 text-slate-950">
                    &lt;10
                  </div>
                  <div className="py-1 rounded bg-orange-500 text-slate-950">
                    10-49
                  </div>
                  <div className="py-1 rounded bg-red-600 text-white">
                    50+
                  </div>
                </div>
              </div>

              {/* Gravedades Individuales */}
              <div className="space-y-1.5 border-t border-white/5 pt-2">
                <h5 className="text-[8px] font-black text-white/40 uppercase tracking-widest">Reportes Individuales</h5>
                <div className="space-y-1.5 text-[10px]">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-600 border border-white/20"></span>
                    <span className="text-white/80">Rojo: Rompe llantas</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-orange-500 border border-white/20"></span>
                    <span className="text-white/80">Naranja: Crítico</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-yellow-500 border border-white/20"></span>
                    <span className="text-white/80">Amarillo: Desgaste</span>
                  </div>

                  <div className="flex items-center gap-2 border-t border-white/5 pt-1.5 mt-1">
                    <span className="text-xs">🎂</span>
                    <span className="text-white/80">Aniversario (&gt;30d inactivo)</span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <button 
          onClick={() => setShowLegend(true)}
          className={`absolute z-[1000] px-3 py-2 rounded-xl bg-brand-dark/95 backdrop-blur-md border border-white/10 text-xs font-bold text-white/80 hover:text-white hover:bg-brand-amber hover:text-brand-dark hover:border-brand-amber transition-all shadow-xl flex items-center gap-1.5 cursor-pointer opacity-70 hover:opacity-100 active:opacity-100 focus:opacity-100 ${legendPositionClass}`}
        >
          {activeLayer === 'heatmap' ? (
            <>
              <span>🔥</span>
              <span>Ver Leyenda de Calor</span>
            </>
          ) : activeLayer === 'hexbin' ? (
            <>
              <span>🐝</span>
              <span>Ver Leyenda de Grilla</span>
            </>
          ) : activeLayer === 'repaired' ? (
            <>
              <span>✅</span>
              <span>Ver Leyenda Reparados</span>
            </>
          ) : (
            <>
              <span>📖</span>
              <span>Ver Simbología</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
