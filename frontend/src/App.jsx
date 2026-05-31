import { useState, useEffect } from 'react';
import localforage from 'localforage';
import MapEngine from './components/MapEngine';
import CameraCapture from './components/CameraCapture';

function App() {
  const [isReporting, setIsReporting] = useState(false);
  const [karma, setKarma] = useState(0);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem('bache_dark_mode');
    return saved !== 'false';
  });

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.remove('light-mode');
      localStorage.setItem('bache_dark_mode', 'true');
    } else {
      document.documentElement.classList.add('light-mode');
      localStorage.setItem('bache_dark_mode', 'false');
    }
  }, [isDarkMode]);

  // Estados elevados para el Mapa y la Lista
  const [potholes, setPotholes] = useState([]);
  const [currentBounds, setCurrentBounds] = useState(null);

  // Estados de control para el Panel de Información y Ranking
  const [showPanel, setShowPanel] = useState(true);
  const [activeTab, setActiveTab] = useState('about'); // 'about' | 'ranking' | 'details'
  const [sortBy, setSortBy] = useState('votes'); // 'votes' | 'recent' | 'anniversary'
  const [filterCity, setFilterCity] = useState('Todas'); // Ciudad activa para filtrar
  const [filterSeverity, setFilterSeverity] = useState('Todas'); // Gravedad activa para filtrar
  const [filterAge, setFilterAge] = useState('Todas'); // Antigüedad activa para filtrar
  const [customStartDate, setCustomStartDate] = useState(''); // Rango de fecha inicio
  const [customEndDate, setCustomEndDate] = useState(''); // Rango de fecha fin
  const [showMobileFilters, setShowMobileFilters] = useState(false); // Popover móvil

  // Estados para Detalle de Bache y Comentarios estilo Reddit
  const [selectedPothole, setSelectedPothole] = useState(null);
  const [comments, setComments] = useState([]);
  const [newCommentText, setNewCommentText] = useState('');
  const [replyToId, setReplyToId] = useState(null);
  const [replyText, setReplyText] = useState('');

  // Inicializar Device ID y cargar Karma
  const fetchUserProfile = async (deviceId) => {
    try {
      const response = await fetch(`http://localhost:8000/api/v1/users/${deviceId}`);
      if (response.ok) {
        const data = await response.json();
        setKarma(data.karma);
        localStorage.setItem('bache_karma_cache', data.karma);
      }
    } catch (e) {
      console.warn("Fallo cargando perfil desde API (modo offline):", e);
      const cachedKarma = localStorage.getItem('bache_karma_cache');
      if (cachedKarma) {
        setKarma(parseInt(cachedKarma, 10));
      }
    }
  };

  const fetchPotholes = async (bounds) => {
    if (!bounds) return;
    try {
      const min_lat = bounds.getSouth();
      const max_lat = bounds.getNorth();
      const min_lng = bounds.getWest();
      const max_lng = bounds.getEast();
      const res = await fetch(`http://localhost:8000/api/v1/potholes?min_lat=${min_lat}&max_lat=${max_lat}&min_lng=${min_lng}&max_lng=${max_lng}`);
      if (res.ok) {
        const data = await res.json();
        // Filtrar baches reparados (reparado_total y reparado_parcial), mostrando solo presentes/activos
        const activeData = data.filter(p => p.status !== 'reparado_total' && p.status !== 'reparado_parcial');
        setPotholes(activeData);
      }
    } catch (e) {
      console.error("Error cargando baches:", e);
    }
  };

  const checkPendingReports = async () => {
    try {
      const reports = await localforage.getItem('offline_potholes') || [];
      setPendingCount(reports.length);
    } catch (e) {
      console.error("Error al leer cola offline:", e);
    }
  };

  const syncOfflineReports = async () => {
    if (syncing) return;
    const reports = await localforage.getItem('offline_potholes') || [];
    if (reports.length === 0) return;

    setSyncing(true);
    let successCount = 0;
    let karmaGained = 0;
    const remainingReports = [];

    for (const report of reports) {
      try {
        const res = await fetch(report.photoDataUrl);
        const blob = await res.blob();

        const formData = new FormData();
        formData.append('latitude', report.latitude);
        formData.append('longitude', report.longitude);
        formData.append('device_id', report.device_id);
        formData.append('severity', report.severity || 'amarillo');
        formData.append('image', blob, 'bache.webp');

        const apiResponse = await fetch('http://localhost:8000/api/v1/potholes', {
          method: 'POST',
          body: formData,
        });

        if (apiResponse.ok) {
          const data = await apiResponse.json();
          successCount++;
          karmaGained += data.karma_earned;
        } else {
          remainingReports.push(report);
        }
      } catch (err) {
        console.error("Fallo al subir reporte offline:", err);
        remainingReports.push(report);
      }
    }

    await localforage.setItem('offline_potholes', remainingReports);
    setPendingCount(remainingReports.length);
    setSyncing(false);

    if (successCount > 0) {
      alert(`🔄 ¡Conexión restablecida! Se sincronizaron con éxito ${successCount} reportes de baches guardados localmente. (+${karmaGained} Karma acumulado)`);
      const newKarma = karma + karmaGained;
      setKarma(newKarma);
      localStorage.setItem('bache_karma_cache', newKarma);
      if (currentBounds) {
        fetchPotholes(currentBounds);
      }
    }
  };

  // Cargar comentarios del bache seleccionado
  const fetchComments = async (potholeId) => {
    try {
      const res = await fetch(`http://localhost:8000/api/v1/potholes/${potholeId}/comments`);
      if (res.ok) {
        const data = await res.json();
        setComments(data);
      }
    } catch (e) {
      console.error("Error al cargar comentarios:", e);
    }
  };

  const submitComment = async (parentId = null) => {
    const text = parentId ? replyText : newCommentText;
    if (!text.trim() || !selectedPothole) return;

    let deviceId = localStorage.getItem('bache_device_id');
    if (!deviceId) return;

    try {
      const formData = new FormData();
      formData.append('text', text);
      formData.append('device_id', deviceId);
      if (parentId) {
        formData.append('parent_id', parentId);
      }

      const res = await fetch(`http://localhost:8000/api/v1/potholes/${selectedPothole.id}/comments`, {
        method: 'POST',
        body: formData
      });

      if (res.ok) {
        setNewCommentText('');
        setReplyText('');
        setReplyToId(null);
        fetchComments(selectedPothole.id);
      } else {
        alert("Error al enviar comentario.");
      }
    } catch (e) {
      console.error("Error de red enviando comentario:", e);
    }
  };

  const handleCommentVote = async (commentId, voteType) => {
    let deviceId = localStorage.getItem('bache_device_id');
    if (!deviceId) return;

    try {
      const formData = new FormData();
      formData.append('vote_type', voteType);
      formData.append('device_id', deviceId);

      const res = await fetch(`http://localhost:8000/api/v1/comments/${commentId}/vote`, {
        method: 'POST',
        body: formData
      });

      if (res.ok) {
        fetchComments(selectedPothole.id);
      }
    } catch (e) {
      console.error("Error al votar comentario:", e);
    }
  };

  useEffect(() => {
    let deviceId = localStorage.getItem('bache_device_id');
    if (!deviceId) {
      deviceId = crypto.randomUUID ? crypto.randomUUID() : 'dev-' + Math.random().toString(36).substring(2);
      localStorage.setItem('bache_device_id', deviceId);
    }

    fetchUserProfile(deviceId);
    checkPendingReports();

    const handleOnline = () => {
      setIsOnline(true);
      syncOfflineReports();
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    const handleOfflineReportsUpdated = () => {
      checkPendingReports();
    };

    const handleKarmaUpdated = (e) => {
      const earned = e.detail || 0;
      setKarma(prev => {
        const next = prev + earned;
        localStorage.setItem('bache_karma_cache', next);
        return next;
      });
      if (currentBounds) {
        fetchPotholes(currentBounds);
      }
    };

    const handleReload = () => {
      if (currentBounds) {
        fetchPotholes(currentBounds);
      }
    };

    const handleOpenDetails = (e) => {
      const p = e.detail;
      setSelectedPothole(p);
      setActiveTab('details');
      setShowPanel(true);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('offline-reports-updated', handleOfflineReportsUpdated);
    window.addEventListener('karma-updated', handleKarmaUpdated);
    window.addEventListener('reload-map', handleReload);
    window.addEventListener('open-pothole-details', handleOpenDetails);

    if (navigator.onLine) {
      syncOfflineReports();
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('offline-reports-updated', handleOfflineReportsUpdated);
      window.removeEventListener('karma-updated', handleKarmaUpdated);
      window.removeEventListener('reload-map', handleReload);
      window.removeEventListener('open-pothole-details', handleOpenDetails);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [karma, currentBounds]);

  // Cargar baches y comentarios
  useEffect(() => {
    if (currentBounds) {
      fetchPotholes(currentBounds);
    }
  }, [currentBounds]);

  useEffect(() => {
    if (selectedPothole) {
      fetchComments(selectedPothole.id);
    }
  }, [selectedPothole]);

  // Detectar navegación cruzada por Hash (desde dashboard.html a mapa)
  useEffect(() => {
    const checkHashNavigation = () => {
      const hash = window.location.hash;
      if (hash && hash.startsWith('#')) {
        const params = new URLSearchParams(hash.substring(1));
        const lat = parseFloat(params.get('lat'));
        const lng = parseFloat(params.get('lng'));
        const id = params.get('id');

        if (!isNaN(lat) && !isNaN(lng)) {
          // Dar tiempo a Leaflet para inicializar
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('focus-pothole', { 
              detail: { potholeId: id, latitude: lat, longitude: lng } 
            }));
            
            const found = potholes.find(p => p.id === id);
            if (found) {
              setSelectedPothole(found);
              setActiveTab('details');
              setShowPanel(true);
            }
          }, 1200);
        }
      }
    };

    if (potholes.length > 0) {
      checkHashNavigation();
    }
  }, [potholes]);

  // Filtrar baches por ciudad, gravedad y antigüedad seleccionadas
  const getFilteredPotholes = () => {
    return potholes.filter(p => {
      // 1. Filtro por Ciudad
      if (filterCity !== 'Todas' && p.city !== filterCity) return false;

      // 2. Filtro por Gravedad
      if (filterSeverity !== 'Todas' && p.severity !== filterSeverity) return false;

      // 3. Filtro por Antigüedad/Tiempo de existencia
      if (filterAge !== 'Todas') {
        const potholeDate = new Date(p.created_at);
        const now = new Date();
        const diffTime = Math.abs(now - potholeDate);
        const diffDays = diffTime / (1000 * 60 * 60 * 24);

        if (filterAge === 'hoy') {
          if (diffDays > 1) return false;
        } else if (filterAge === 'semana') {
          if (diffDays > 7) return false;
        } else if (filterAge === 'mes') {
          if (diffDays > 30) return false;
        } else if (filterAge === 'mas_mes') {
          if (diffDays <= 30) return false;
        } else if (filterAge === 'personalizado') {
          potholeDate.setHours(0, 0, 0, 0);
          if (customStartDate) {
            const targetStartDate = new Date(customStartDate);
            targetStartDate.setHours(0, 0, 0, 0);
            if (potholeDate < targetStartDate) return false;
          }
          if (customEndDate) {
            const targetEndDate = new Date(customEndDate);
            targetEndDate.setHours(0, 0, 0, 0);
            if (potholeDate > targetEndDate) return false;
          }
        }
      }

      return true;
    });
  };

  const filteredPotholes = getFilteredPotholes();

  // Procesar, ordenar y filtrar los baches para la lista
  const getProcessedPotholes = () => {
    let list = [...filteredPotholes];
    if (sortBy === 'votes') {
      list.sort((a, b) => (b.upvotes || 0) - (a.upvotes || 0));
    } else if (sortBy === 'recent') {
      list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    } else if (sortBy === 'anniversary') {
      const anniversaries = list.filter(p => p.status === 'aniversario');
      const others = list.filter(p => p.status !== 'aniversario');
      anniversaries.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      list = [...anniversaries, ...others];
    }
    return list;
  };

  const handlePotholeClick = (p) => {
    setSelectedPothole(p);
    setActiveTab('details');
    window.dispatchEvent(new CustomEvent('focus-pothole', { 
      detail: { potholeId: p.id, latitude: p.latitude, longitude: p.longitude } 
    }));
  };

  const processedPotholes = getProcessedPotholes();

  // Construir árbol de comentarios estilo Reddit
  const buildCommentTree = (flat) => {
    const map = {};
    flat.forEach(c => {
      c.replies = [];
      map[c.id] = c;
    });
    const tree = [];
    flat.forEach(c => {
      if (c.parent_id && map[c.parent_id]) {
        map[c.parent_id].replies.push(c);
      } else {
        tree.push(c);
      }
    });
    return tree;
  };

  const commentTree = buildCommentTree(comments);

  // Renderizador recursivo para comentarios
  const renderCommentNode = (c, depth = 0) => {
    return (
      <div key={c.id} className={`mt-2 ${depth > 0 ? 'border-l-2 border-white/10 pl-2.5 ml-1' : ''}`}>
        <div className="bg-white/5 p-2.5 rounded-xl border border-white/5">
          <div className="flex justify-between items-center text-[9px] text-white/40 mb-1 select-none">
            <span className="font-mono truncate max-w-[120px]">👤 {c.device_id.substring(0, 8)}...</span>
            <span>{new Date(c.created_at).toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
          </div>
          <p className="text-xs text-white/90 leading-relaxed break-words">{c.text}</p>
          <div className="flex justify-between items-center mt-2 text-[10px] select-none">
            <div className="flex items-center gap-2 text-white/40">
              <button 
                onClick={() => handleCommentVote(c.id, 'upvote')} 
                className="hover:text-brand-success transition-colors cursor-pointer text-xs"
              >
                ▲
              </button>
              <span className={`font-mono font-bold ${c.votes > 0 ? 'text-brand-success' : c.votes < 0 ? 'text-red-400' : 'text-white'}`}>
                {c.votes}
              </span>
              <button 
                onClick={() => handleCommentVote(c.id, 'downvote')} 
                className="hover:text-red-400 transition-colors cursor-pointer text-xs"
              >
                ▼
              </button>
            </div>
            
            <button 
              onClick={() => setReplyToId(replyToId === c.id ? null : c.id)}
              className="text-brand-amber hover:underline text-[9px] font-bold cursor-pointer"
            >
              💬 Responder
            </button>
          </div>
        </div>

        {replyToId === c.id && (
          <div className="mt-1.5 flex gap-1.5 items-center pl-2">
            <input 
              type="text" 
              placeholder="Escribe tu respuesta..." 
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              className="flex-1 bg-brand-dark border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white placeholder-white/35 focus:outline-none focus:border-brand-amber"
              onKeyDown={(e) => { if (e.key === 'Enter') submitComment(c.id); }}
            />
            <button 
              onClick={() => submitComment(c.id)}
              className="bg-brand-amber hover:bg-yellow-500 text-brand-dark font-bold text-[10px] px-3 py-1 rounded-lg cursor-pointer transition-transform active:scale-95"
            >
              Enviar
            </button>
          </div>
        )}

        {c.replies && c.replies.map(r => renderCommentNode(r, depth + 1))}
      </div>
    );
  };

  return (
    <div className="relative w-full h-full bg-brand-dark flex flex-col overflow-hidden">
      {/* Header Premium Glassmorphic con Navbar Unificada */}
      <header className="absolute top-0 left-0 w-full z-[1001] p-4 bg-brand-dark/75 backdrop-blur-lg shadow-lg border-b border-white/10 flex justify-between items-center transition-all duration-300">
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-black text-white tracking-wider flex items-center gap-1 select-none">
            Bache<span className="text-brand-amber">Radar</span>
            <span className="text-[9px] uppercase font-bold tracking-widest px-2 py-0.5 rounded-md bg-brand-amber/10 text-brand-amber border border-brand-amber/20 ml-2">PY</span>
          </h1>

          {/* Unified Navigation Links */}
          <nav className="hidden md:flex gap-1.5 ml-6 border-l border-white/10 pl-6 select-none">
            <a 
              href="/index.html"
              className="px-3.5 py-1.5 text-xs font-bold rounded-lg bg-white/10 text-white shadow-sm transition-all cursor-pointer animate-fade-in"
            >
              🗺️ Mapa de Reportes
            </a>
            <a 
              href="/dashboard.html"
              className="px-3.5 py-1.5 text-xs font-bold rounded-lg text-white/50 hover:text-white/80 transition-all cursor-pointer"
            >
              📊 Panel de Análisis
            </a>
          </nav>

          {/* Karma & Connection Status (Desktop Only - Left Side) */}
          <div className="hidden md:flex items-center gap-2 border-l border-white/10 pl-4 select-none">
            {/* Karma Counter */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 shadow-inner text-xs font-semibold text-brand-amber">
              <span>✨</span>
              <span className="text-white font-mono">{karma}</span>
              <span className="text-[10px] text-white/50 font-light">Karma</span>
            </div>

            {/* Connection Status Badge */}
            {isOnline ? (
              pendingCount > 0 ? (
                <button 
                  onClick={syncOfflineReports}
                  disabled={syncing}
                  className="text-[10px] px-3 py-1.5 bg-yellow-500/25 border border-yellow-500/40 rounded-full text-yellow-400 font-bold animate-pulse cursor-pointer flex items-center gap-1"
                >
                  <span>🔄 Sync ({pendingCount})</span>
                </button>
              ) : null
            ) : (
              <div className="text-[10px] px-3 py-1.5 bg-red-500/15 border border-red-500/30 rounded-full text-red-400 font-bold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-red-400"></span>
                <span>Offline {pendingCount > 0 && `(${pendingCount})`}</span>
              </div>
            )}
          </div>
        </div>
        
        <div className="flex items-center gap-2">
          {/* Mobile Navigation */}
          <nav className="flex md:hidden gap-1 select-none">
            <a 
              href="/dashboard.html"
              className="px-2.5 py-1 text-[10px] font-bold rounded-lg text-white/50 border border-white/5 bg-white/5"
            >
              📊 Análisis
            </a>
          </nav>

          {/* Filtros de Escritorio (Desktop - Right Side) */}
          <div className="hidden md:flex items-center gap-2 select-none">
            {/* Selector de Ciudad */}
            <select 
              value={filterCity} 
              onChange={(e) => {
                setFilterCity(e.target.value);
                setSelectedPothole(null);
                if (activeTab === 'details') setActiveTab('ranking');
              }}
              className="bg-white/5 border border-white/10 rounded-full px-2.5 py-1 text-[11px] font-semibold text-white focus:outline-none focus:border-brand-amber cursor-pointer"
            >
              {['Todas', 'Asunción', 'Luque', 'San Lorenzo', 'Lambaré', 'Fernando de la Mora', 'Otros'].map(c => (
                <option key={c} value={c} className="bg-brand-dark">{c === 'Todas' ? '📍 Ciudad: Todas' : c}</option>
              ))}
            </select>

            {/* Selector de Gravedad */}
            <select
              value={filterSeverity}
              onChange={(e) => {
                setFilterSeverity(e.target.value);
                setSelectedPothole(null);
                if (activeTab === 'details') setActiveTab('ranking');
              }}
              className="bg-white/5 border border-white/10 rounded-full px-2.5 py-1 text-[11px] font-semibold text-white focus:outline-none focus:border-brand-amber cursor-pointer"
            >
              <option value="Todas" className="bg-brand-dark">⚠️ Gravedad: Todas</option>
              <option value="amarillo" className="bg-brand-dark">🟡 Desgaste (Amarillo)</option>
              <option value="naranja" className="bg-brand-dark">🟠 Crítico (Naranja)</option>
              <option value="rojo" className="bg-brand-dark">🔴 Rompe llantas (Rojo)</option>
            </select>

            {/* Selector de Antigüedad */}
            <select
              value={filterAge}
              onChange={(e) => {
                setFilterAge(e.target.value);
                if (e.target.value !== 'personalizado') {
                  setCustomStartDate('');
                  setCustomEndDate('');
                }
                setSelectedPothole(null);
                if (activeTab === 'details') setActiveTab('ranking');
              }}
              className="bg-white/5 border border-white/10 rounded-full px-2.5 py-1 text-[11px] font-semibold text-white focus:outline-none focus:border-brand-amber cursor-pointer"
            >
              <option value="Todas" className="bg-brand-dark">📅 Rango: Todo</option>
              <option value="hoy" className="bg-brand-dark">🕒 Hoy (&lt; 24h)</option>
              <option value="semana" className="bg-brand-dark">📅 Esta semana (&lt; 7d)</option>
              <option value="mes" className="bg-brand-dark">📅 Este mes (&lt; 30d)</option>
              <option value="mas_mes" className="bg-brand-dark">⏳ Más de un mes (&gt; 30d)</option>
              <option value="personalizado" className="bg-brand-dark">📅 Personalizado...</option>
            </select>

            {/* Inputs de Rango de Fechas */}
            {filterAge === 'personalizado' && (
              <div className="flex items-center gap-1.5 animate-fade-in bg-white/5 border border-white/10 rounded-full px-3 py-1">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => {
                    setCustomStartDate(e.target.value);
                    setSelectedPothole(null);
                    if (activeTab === 'details') setActiveTab('ranking');
                  }}
                  className="bg-transparent border-none text-[11px] font-semibold text-white focus:outline-none cursor-pointer w-[105px]"
                  title="Fecha de Inicio"
                />
                <span className="text-white/30 text-[10px]">➔</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => {
                    setCustomEndDate(e.target.value);
                    setSelectedPothole(null);
                    if (activeTab === 'details') setActiveTab('ranking');
                  }}
                  className="bg-transparent border-none text-[11px] font-semibold text-white focus:outline-none cursor-pointer w-[105px]"
                  title="Fecha de Fin"
                />
              </div>
            )}
          </div>

          {/* Botones de Control del Panel y UI */}
          <div className="flex items-center gap-2 select-none">
            {/* Botón de Filtros para Móviles */}
            <button
              onClick={() => setShowMobileFilters(!showMobileFilters)}
              className={`md:hidden text-[10px] font-bold px-3 py-1.5 rounded-full border transition-all cursor-pointer flex items-center gap-1 ${
                showMobileFilters 
                  ? 'bg-brand-amber text-brand-dark border-brand-amber font-black shadow-lg scale-105' 
                  : 'bg-white/5 text-white border-white/10 hover:bg-white/10'
              }`}
            >
              <span>⚙️</span>
              <span>Filtros</span>
            </button>

            {/* Botón Toggle del Panel Lateral (Sólo Móvil) */}
            <button 
              onClick={() => setShowPanel(!showPanel)}
              className={`md:hidden text-xs font-bold px-3 py-1.5 rounded-full border transition-all cursor-pointer flex items-center gap-1 active:scale-95 ${
                showPanel 
                  ? 'bg-brand-amber text-brand-dark border-brand-amber' 
                  : 'bg-white/5 text-white border-white/10 hover:bg-white/10'
              }`}
              title={showPanel ? "Ocultar lista de baches" : "Ver lista de baches"}
            >
              <span>📋</span>
              <span>{showPanel ? 'Ocultar' : 'Panel'}</span>
            </button>

            {/* Theme Toggle Button con Animación e Icono SVG Premium */}
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="p-2 rounded-full bg-white/5 border border-white/10 hover:bg-white/10 transition-all cursor-pointer flex items-center justify-center active:scale-90"
              title={isDarkMode ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
            >
              <div className={`theme-toggle-icon ${isDarkMode ? 'theme-toggle-active-dark' : 'theme-toggle-active-light'}`}>
                {isDarkMode ? (
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                    <path fillRule="evenodd" d="M9.528 1.718a.75.75 0 0 1 .162.819A8.97 8.97 0 0 0 9 6a9 9 0 0 0 9 9 8.97 8.97 0 0 0 3.463-.69.75.75 0 0 1 .981.98 10.503 10.503 0 0 1-9.694 6.46c-5.799 0-10.5-4.701-10.5-10.5 0-4.368 2.667-8.112 6.46-9.694a.75.75 0 0 1 .818.162Z" clipRule="evenodd" />
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                    <path d="M12 2.25a.75.75 0 0 1 .75.75v2.25a.75.75 0 0 1-1.5 0V3a.75.75 0 0 1 .75-.75ZM6.16 5.1a.75.75 0 0 1 1.06 0l1.59 1.59a.75.75 0 1 1-1.06 1.06L6.16 6.16a.75.75 0 0 1 0-1.06ZM3 12a.75.75 0 0 1 .75-.75h2.25a.75.75 0 0 1 0 1.5H3.75A.75.75 0 0 1 3 12ZM5.1 17.84a.75.75 0 0 1 0-1.06l1.59-1.59a.75.75 0 1 1 1.06 1.06l-1.59 1.59a.75.75 0 0 1-1.06 0ZM12 17.25a.75.75 0 0 1 .75.75v2.25a.75.75 0 0 1-1.5 0V18a.75.75 0 0 1 .75-.75ZM16.24 16.24a.75.75 0 0 1 1.06 0l1.59 1.59a.75.75 0 1 1-1.06 1.06l-1.59-1.59a.75.75 0 0 1 0-1.06ZM21 12a.75.75 0 0 1-.75.75h-2.25a.75.75 0 0 1 0-1.5h2.25A.75.75 0 0 1 21 12ZM17.84 5.1a.75.75 0 0 1 0 1.06l-1.59 1.59a.75.75 0 1 1-1.06-1.06l1.59-1.59a.75.75 0 0 1 1.06 0zM12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z" />
                  </svg>
                )}
              </div>
            </button>
          </div>

          {/* Karma & Connection Status (Mobile Only - Compact Mode) */}
          <div className="flex md:hidden items-center gap-1.5 select-none">
            {/* Karma Compacto */}
            <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold text-brand-amber">
              <span>✨</span>
              <span className="text-white font-mono">{karma}</span>
            </div>

            {/* Sync/Offline Compacto */}
            {isOnline ? (
              pendingCount > 0 && (
                <button 
                  onClick={syncOfflineReports}
                  disabled={syncing}
                  className="text-[9px] px-2 py-1 bg-yellow-500/25 border border-yellow-500/40 rounded-full text-yellow-400 font-bold animate-pulse cursor-pointer flex items-center gap-0.5"
                >
                  <span>🔄 {pendingCount}</span>
                </button>
              )
            ) : (
              <div className="text-[9px] px-2 py-1 bg-red-500/15 border border-red-500/30 rounded-full text-red-400 font-bold flex items-center gap-0.5" title="Dispositivo sin internet">
                <span className="w-1.5 h-1.5 rounded-full bg-red-400"></span>
                <span>Off {pendingCount > 0 && `(${pendingCount})`}</span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Contenedor de Filtros Móviles Flotantes */}
      {showMobileFilters && (
        <div className="absolute top-[76px] right-4 left-4 z-[1002] bg-brand-dark/95 backdrop-blur-xl border border-white/10 p-4 rounded-2xl shadow-2xl flex flex-col gap-3 md:hidden animate-fade-in select-none">
          <div className="flex justify-between items-center border-b border-white/5 pb-2">
            <h4 className="text-xs font-bold text-white/50 uppercase tracking-wider">Filtros de Baches</h4>
            <button 
              onClick={() => setShowMobileFilters(false)}
              className="text-white/40 hover:text-white text-xs font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>

          {/* Selector de Ciudad Móvil */}
          <div className="flex flex-col gap-1">
            <span className="text-[9px] font-bold text-white/40 uppercase tracking-widest">Ciudad</span>
            <select 
              value={filterCity} 
              onChange={(e) => {
                setFilterCity(e.target.value);
                setSelectedPothole(null);
                if (activeTab === 'details') setActiveTab('ranking');
              }}
              className="bg-white/5 border border-white/10 rounded-xl px-2.5 py-2 text-xs font-semibold text-white focus:outline-none focus:border-brand-amber cursor-pointer w-full"
            >
              {['Todas', 'Asunción', 'Luque', 'San Lorenzo', 'Lambaré', 'Fernando de la Mora', 'Otros'].map(c => (
                <option key={c} value={c} className="bg-brand-dark">{c === 'Todas' ? '📍 Todas las ciudades' : c}</option>
              ))}
            </select>
          </div>

          {/* Selector de Gravedad Móvil */}
          <div className="flex flex-col gap-1">
            <span className="text-[9px] font-bold text-white/40 uppercase tracking-widest">Gravedad</span>
            <select
              value={filterSeverity}
              onChange={(e) => {
                setFilterSeverity(e.target.value);
                setSelectedPothole(null);
                if (activeTab === 'details') setActiveTab('ranking');
              }}
              className="bg-white/5 border border-white/10 rounded-xl px-2.5 py-2 text-xs font-semibold text-white focus:outline-none focus:border-brand-amber cursor-pointer w-full"
            >
              <option value="Todas" className="bg-brand-dark">⚠️ Todas las gravedades</option>
              <option value="amarillo" className="bg-brand-dark">🟡 Desgaste (Amarillo)</option>
              <option value="naranja" className="bg-brand-dark">🟠 Crítico (Naranja)</option>
              <option value="rojo" className="bg-brand-dark">🔴 Rompe llantas (Rojo)</option>
            </select>
          </div>

          {/* Selector de Antigüedad Móvil */}
          <div className="flex flex-col gap-1">
            <span className="text-[9px] font-bold text-white/40 uppercase tracking-widest">Antigüedad</span>
            <select
              value={filterAge}
              onChange={(e) => {
                setFilterAge(e.target.value);
                if (e.target.value !== 'personalizado') {
                  setCustomStartDate('');
                  setCustomEndDate('');
                }
                setSelectedPothole(null);
                if (activeTab === 'details') setActiveTab('ranking');
              }}
              className="bg-white/5 border border-white/10 rounded-xl px-2.5 py-2 text-xs font-semibold text-white focus:outline-none focus:border-brand-amber cursor-pointer w-full"
            >
              <option value="Todas" className="bg-brand-dark">📅 Todas las fechas</option>
              <option value="hoy" className="bg-brand-dark">🕒 Hoy (&lt; 24h)</option>
              <option value="semana" className="bg-brand-dark">📅 Esta semana (&lt; 7d)</option>
              <option value="mes" className="bg-brand-dark">📅 Este mes (&lt; 30d)</option>
              <option value="mas_mes" className="bg-brand-dark">⏳ Más de un mes (&gt; 30d)</option>
              <option value="personalizado" className="bg-brand-dark">📅 Rango personalizado...</option>
            </select>
          </div>

          {/* Rango de Fechas Móvil */}
          {filterAge === 'personalizado' && (
            <div className="flex flex-col gap-2 animate-fade-in border-t border-white/5 pt-2 mt-1">
              <div className="flex gap-2 items-center">
                <div className="flex-1 flex flex-col gap-1">
                  <span className="text-[8px] font-bold text-white/40 uppercase tracking-widest">Desde</span>
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => {
                      setCustomStartDate(e.target.value);
                      setSelectedPothole(null);
                      if (activeTab === 'details') setActiveTab('ranking');
                    }}
                    className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-brand-amber cursor-pointer w-full"
                  />
                </div>
                <span className="text-white/40 text-xs mt-4">➔</span>
                <div className="flex-1 flex flex-col gap-1">
                  <span className="text-[8px] font-bold text-white/40 uppercase tracking-widest">Hasta</span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => {
                      setCustomEndDate(e.target.value);
                      setSelectedPothole(null);
                      if (activeTab === 'details') setActiveTab('ranking');
                    }}
                    className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-brand-amber cursor-pointer w-full"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mapa */}
      <div className="flex-1 w-full h-full">
        <MapEngine 
          potholes={filteredPotholes} 
          onBoundsChange={setCurrentBounds} 
          fetchPotholes={() => fetchPotholes(currentBounds)} 
          showPanel={showPanel}
          onMapClick={() => setShowPanel(false)}
          isDarkMode={isDarkMode}
        />
      </div>

      {/* Panel Lateral / Bottom Sheet Glassmorphic */}
      <div className={`fixed bottom-0 left-0 w-full h-[55vh] md:absolute md:top-24 md:left-6 md:w-[304px] md:h-[calc(80vh-96px)] z-[1001] bg-brand-dark/90 backdrop-blur-xl border-t md:border border-white/10 shadow-2xl md:rounded-2xl flex flex-col transition-sidebar ${
        showPanel 
          ? 'translate-y-0 md:translate-x-0 opacity-100' 
          : 'translate-y-full md:-translate-x-[328px] md:translate-y-0 opacity-0 pointer-events-none'
      }`}>

        {/* Cabecera del Panel */}
        <div className="p-4 border-b border-white/10 flex justify-between items-center select-none gap-2">
          <div className="flex gap-2 flex-1">
            <button 
              onClick={() => setActiveTab('about')}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                activeTab === 'about' 
                  ? 'bg-white/10 text-white shadow-sm' 
                  : 'text-white/50 hover:text-white/80'
              }`}
            >
              ❔ ¿Cómo usar?
            </button>
            <button 
              onClick={() => setActiveTab('ranking')}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 ${
                activeTab === 'ranking' || activeTab === 'details'
                  ? 'bg-white/10 text-white shadow-sm' 
                  : 'text-white/50 hover:text-white/80'
              }`}
            >
              🏆 Ranking {filteredPotholes.length > 0 && <span className="px-1.5 py-0.5 rounded bg-brand-amber text-brand-dark text-[9px] font-black">{filteredPotholes.length}</span>}
            </button>
          </div>
          
          {/* Botón de cerrar/colapsar en móviles */}
          <button
            onClick={() => setShowPanel(false)}
            className="md:hidden p-1.5 rounded-lg bg-white/5 border border-white/10 text-white/50 hover:text-white hover:bg-white/10 transition-all cursor-pointer"
            title="Ocultar Panel"
          >
            ✕
          </button>
        </div>

        {/* Contenido del Panel */}
        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
          {activeTab === 'about' && (
            <div className="space-y-4 text-sm text-white/80 select-none">
              <div className="p-3.5 rounded-xl bg-white/5 border border-white/5">
                <h3 className="font-bold text-white mb-1 flex items-center gap-1.5 text-brand-amber">🗺️ Mapeo Ciudadano</h3>
                <p className="text-xs leading-relaxed">
                  BacheRadar es una plataforma para mapear y clasificar el estado de las calles de Paraguay. Todos los reportes son anónimos y validados por la comunidad.
                </p>
              </div>

              <div className="space-y-3">
                <h4 className="font-bold text-white text-xs uppercase tracking-wider text-white/40">Guía de Operaciones</h4>
                
                <div className="flex gap-3 items-start text-xs">
                  <div className="p-2 bg-white/5 rounded-lg text-lg">📷</div>
                  <div>
                    <h5 className="font-semibold text-white">1. Reportar Bache</h5>
                    <p className="text-white/60">Haz clic en el botón de cámara flotante, saca una foto del bache y confirma seleccionando la gravedad del mismo.</p>
                  </div>
                </div>

                <div className="flex gap-3 items-start text-xs">
                  <div className="p-2 bg-white/5 rounded-lg text-lg">⚠️</div>
                  <div>
                    <h5 className="font-semibold text-white">2. Elegir Gravedad</h5>
                    <p className="text-white/60">Clasifica el bache: Amarillo (Desgaste), Naranja (Crítico) o Rojo (Rompe llantas 🔴).</p>
                  </div>
                </div>


              </div>
            </div>
          )}

          {activeTab === 'ranking' && (
            <div className="space-y-4">
              {/* Controles de Ordenamiento */}
              <div className="flex items-center justify-between text-xs text-white/60 select-none pb-2 border-b border-white/5">
                <span>Ordenar cuadrante por:</span>
                <select 
                  value={sortBy} 
                  onChange={(e) => setSortBy(e.target.value)}
                  className="bg-brand-dark border border-white/10 rounded px-2 py-1 text-white font-semibold focus:outline-none focus:border-brand-amber cursor-pointer"
                >
                  <option value="votes">⚠️ Peores (Votos)</option>
                  <option value="recent">📅 Más Recientes</option>
                  <option value="anniversary">🎂 Aniversarios</option>
                </select>
              </div>

              {/* Lista de Baches */}
              {processedPotholes.length === 0 ? (
                <div className="text-center py-12 text-white/40 space-y-2 select-none">
                  <p className="text-3xl">🏜️</p>
                  <p className="text-xs font-semibold">No hay baches en este cuadrante del mapa.</p>
                  <p className="text-[10px] opacity-80">Mueve el mapa o reporta uno nuevo para comenzar.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {processedPotholes.map((p, idx) => (
                    <div 
                      key={p.id}
                      onClick={() => handlePotholeClick(p)}
                      className="p-2.5 rounded-xl bg-white/5 border border-white/5 hover:bg-white/10 hover:border-white/10 transition-all cursor-pointer flex gap-3 items-center group relative overflow-hidden"
                    >
                      {/* Ranking badge si está ordenado por votos */}
                      {sortBy === 'votes' && idx < 3 && (
                        <span className={`absolute top-0 left-0 text-[8px] font-black px-1.5 py-0.5 rounded-br-lg ${
                          idx === 0 ? 'bg-red-600 text-white' :
                          idx === 1 ? 'bg-amber-600 text-white' :
                          'bg-slate-600 text-white'
                        }`}>
                          #{idx + 1}
                        </span>
                      )}

                      {/* Miniatura */}
                      <div className="w-14 h-14 rounded-lg overflow-hidden bg-white/5 border border-white/10 shrink-0">
                        <img 
                          src={`http://localhost:8000${p.image_url}`} 
                          alt="Miniatura" 
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>

                      {/* Detalles */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className={`text-[8px] font-black px-1.5 py-0.5 rounded ${
                            p.status === 'aniversario' ? 'bg-fuchsia-500/25 text-fuchsia-300 border border-fuchsia-500/30' :
                            p.status === 'reparado_parcial' ? 'bg-sky-500/25 text-sky-300 border border-sky-500/30' :
                            p.severity === 'rojo' ? 'bg-red-500/25 text-red-300 border border-red-500/30 animate-pulse' :
                            p.severity === 'naranja' ? 'bg-orange-500/25 text-orange-300 border border-orange-500/30' :
                            'bg-yellow-500/25 text-yellow-300 border border-yellow-500/30'
                          }`}>
                            {p.status === 'aniversario' ? '🎂 ANIV.' : p.severity.toUpperCase()}
                          </span>
                          <span className="text-[9px] text-white/40 font-mono">
                            {new Date(p.created_at).toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit' })}
                          </span>
                        </div>
                        <div className="flex gap-2 text-[10px] text-white/60 font-semibold truncate">
                          <span className="text-white font-bold">📍 {p.city}</span>
                          <span>• ⚠️ {p.upvotes || 0}</span>
                        </div>
                      </div>

                      {/* Icono indicador hover */}
                      <div className="text-white/20 group-hover:text-brand-amber transition-colors select-none text-xs font-bold shrink-0">
                        ➔
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'details' && selectedPothole && (
            <div className="space-y-4">
              {/* Botón Volver */}
              <button 
                onClick={() => {
                  setSelectedPothole(null);
                  setActiveTab('ranking');
                }}
                className="text-xs font-bold text-white/50 hover:text-white flex items-center gap-1 py-1 cursor-pointer transition-colors"
              >
                <span>🡠</span> Volver al Ranking
              </button>

              {/* Información del Bache */}
              <div className="p-3 bg-white/5 rounded-2xl border border-white/5 space-y-3">
                <div className="w-full h-44 rounded-xl overflow-hidden bg-gray-900 border border-white/10 relative">
                  <img 
                    src={`http://localhost:8000${selectedPothole.image_url}`} 
                    alt="Detalle" 
                    className="w-full h-full object-cover"
                  />
                  <span className={`absolute top-2.5 left-2.5 text-[9px] font-black px-2 py-0.5 rounded-full text-white shadow-sm tracking-wide ${
                    selectedPothole.status === 'aniversario' ? 'bg-fuchsia-600' :
                    selectedPothole.status === 'reparado_parcial' ? 'bg-sky-600' :
                    selectedPothole.severity === 'rojo' ? 'bg-red-600' :
                    selectedPothole.severity === 'naranja' ? 'bg-orange-500' :
                    'bg-yellow-500 text-brand-dark'
                  }`}>
                    {selectedPothole.status === 'aniversario' ? '🎂 Aniversario' : selectedPothole.severity.toUpperCase()}
                  </span>
                </div>
                
                <div className="flex justify-between items-center text-xs px-1">
                  <div className="font-bold text-white">📍 {selectedPothole.city}</div>
                  <div className="text-white/40 font-mono">
                    📅 {new Date(selectedPothole.created_at).toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                  </div>
                </div>

                <div className="flex gap-3 text-[10px] text-white/60 font-semibold px-1">
                  <span>👍 {selectedPothole.upvotes || 0} confirmaciones</span>
                  <span>• 🛠️ {selectedPothole.downvotes || 0} reparaciones</span>
                </div>
              </div>

              {/* Sección de Comentarios Reddit-style */}
              <div className="space-y-3">
                <h4 className="font-bold text-xs uppercase tracking-wider text-white/40 px-1">Comentarios de la Comunidad</h4>
                
                {/* Cuadro de comentario raíz */}
                <div className="flex gap-2 items-center">
                  <input 
                    type="text" 
                    placeholder="Escribe un comentario..." 
                    value={newCommentText}
                    onChange={(e) => setNewCommentText(e.target.value)}
                    className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-white/35 focus:outline-none focus:border-brand-amber"
                    onKeyDown={(e) => { if (e.key === 'Enter') submitComment(); }}
                  />
                  <button 
                    onClick={() => submitComment()}
                    className="bg-brand-amber hover:bg-yellow-500 text-brand-dark font-black text-xs px-3.5 py-2 rounded-xl cursor-pointer transition-transform active:scale-95 shadow"
                  >
                    Publicar
                  </button>
                </div>

                {/* Hilo de Comentarios */}
                <div className="space-y-1 mt-2">
                  {comments.length === 0 ? (
                    <p className="text-center py-6 text-white/30 text-xs select-none">Nadie ha comentado aún. ¡Sé el primero!</p>
                  ) : (
                    commentTree.map(c => renderCommentNode(c))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Floating Action Button (FAB) para la Cámara */}
      {!isReporting && (
        <button 
          onClick={() => setIsReporting(true)}
          className={`absolute right-8 z-[1001] bg-brand-amber hover:bg-yellow-500 text-brand-dark font-bold p-4 rounded-full shadow-lg shadow-black/60 transition-all hover:scale-105 active:scale-95 cursor-pointer flex items-center justify-center hover:shadow-brand-amber/30 hover:shadow-xl ${
            showPanel ? 'bottom-[calc(55vh+16px)] md:bottom-8' : 'bottom-8'
          }`}
          aria-label="Reportar Bache"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </button>
      )}

      {/* Botón flotante para colapsar/expandir el panel en escritorio con deslizamiento suave */}
      <button
        onClick={() => setShowPanel(!showPanel)}
        className={`hidden md:flex absolute top-1/2 -translate-y-1/2 w-8 h-14 bg-brand-dark/90 backdrop-blur-xl border border-white/10 border-l-0 rounded-r-xl items-center justify-center text-white/50 hover:text-white hover:bg-brand-amber hover:text-brand-dark hover:border-brand-amber transition-sidebar cursor-pointer shadow-2xl z-[1002] active:scale-95 md:left-[328px] ${
          showPanel ? 'translate-x-0' : '-translate-x-[328px]'
        }`}
        title={showPanel ? "Colapsar Panel" : "Expandir Panel"}
      >
        <span className="text-[10px] font-bold">{showPanel ? "◀" : "▶"}</span>
      </button>

      {/* Overlay de la Cámara */}
      {isReporting && (
        <div className="absolute inset-0 z-[2000] bg-black flex flex-col">
          <CameraCapture onClose={() => setIsReporting(false)} />
        </div>
      )}
    </div>
  );
}

export default App;
