import { useState, useEffect } from 'react';

function parseSafeDate(dateStr) {
  if (!dateStr) return new Date(NaN);
  let d = new Date(dateStr);
  if (isNaN(d.getTime())) {
    // Intentar limpiar formatos incompatibles con algunos navegadores (ej. Safari sin 'T' o con microsegundos excesivos)
    const cleanStr = dateStr.split('.')[0].replace(' ', 'T');
    d = new Date(cleanStr);
  }
  return d;
}

function formatSafeDate(dateStr) {
  const d = parseSafeDate(dateStr);
  if (isNaN(d.getTime())) return 'N/A';
  return d.toLocaleDateString('es-PY', { 
    day: '2-digit', 
    month: '2-digit', 
    year: 'numeric', 
    hour: '2-digit', 
    minute: '2-digit' 
  });
}

export default function DashboardApp() {
  const [potholes, setPotholes] = useState([]);
  const [karma, setKarma] = useState(0);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  
  // Filtros de la Tabla
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCity, setFilterCity] = useState('Todas');
  const [filterSeverity, setFilterSeverity] = useState('Todas');
  const [filterStatus, setFilterStatus] = useState('Todos');
  const [sortBy, setSortBy] = useState('recent'); // 'recent' | 'oldest' | 'votes'

  useEffect(() => {
    // Cargar Karma desde caché local
    const cachedKarma = localStorage.getItem('bache_karma_cache') || '0';
    setKarma(parseInt(cachedKarma, 10));

    // Cargar todos los baches del backend
    const fetchAllPotholes = async () => {
      try {
        const res = await fetch('http://localhost:8000/api/v1/potholes/all');
        if (res.ok) {
          const data = await res.json();
          setPotholes(data);
        }
      } catch (e) {
        console.error("Fallo al obtener baches globales:", e);
      }
    };
    fetchAllPotholes();

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // --- Procesamiento de Datos del Dashboard ---
  const totalCount = potholes.length;
  const activeCount = potholes.filter(p => p.status !== 'reparado_total').length;
  const resolvedCount = potholes.filter(p => p.status === 'reparado_total' || p.downvotes >= 3).length;
  const criticalCount = potholes.filter(p => p.severity === 'rojo' && p.status !== 'reparado_total').length;

  const resolvedPercent = totalCount > 0 ? Math.round((resolvedCount / totalCount) * 100) : 0;

  // Bache más antiguo
  const getOldestPotholeDate = () => {
    if (potholes.length === 0) return 'Ninguno';
    const sorted = [...potholes].map(p => ({
      ...p,
      _parsedDate: parseSafeDate(p.created_at)
    })).sort((a, b) => a._parsedDate - b._parsedDate);
    const oldest = sorted[0];
    if (isNaN(oldest._parsedDate.getTime())) return `Desconocido (${oldest.city})`;
    const diffTime = Math.abs(new Date() - oldest._parsedDate);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return `Hace ${diffDays} días (${oldest.city})`;
  };

  // Desglose por Ciudad
  const getCityBreakdown = () => {
    const cities = ['Asunción', 'Luque', 'San Lorenzo', 'Lambaré', 'Fernando de la Mora', 'Otros'];
    const counts = {};
    cities.forEach(c => counts[c] = 0);
    potholes.forEach(p => {
      if (counts[p.city] !== undefined) {
        counts[p.city]++;
      } else {
        counts['Otros']++;
      }
    });
    return counts;
  };
  const cityStats = getCityBreakdown();

  // Desglose por Gravedad
  const getSeverityStats = () => {
    const counts = { amarillo: 0, naranja: 0, rojo: 0 };
    potholes.forEach(p => {
      if (counts[p.severity] !== undefined) {
        counts[p.severity]++;
      }
    });
    return counts;
  };
  const severityStats = getSeverityStats();

  // Agrupamiento por semanas en los últimos 30 días (Línea de tiempo)
  const getTimelineData = () => {
    const now = new Date();
    const weeks = [
      { name: 'Semana 1', start: 30, end: 23, count: 0 },
      { name: 'Semana 2', start: 22, end: 15, count: 0 },
      { name: 'Semana 3', start: 14, end: 8, count: 0 },
      { name: 'Semana 4', start: 7, end: 0, count: 0 }
    ];

    potholes.forEach(p => {
      const date = parseSafeDate(p.created_at);
      if (isNaN(date.getTime())) return;
      const diffTime = Math.abs(now - date);
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      
      weeks.forEach(w => {
        if (diffDays >= w.end && diffDays <= w.start) {
          w.count++;
        }
      });
    });
    return weeks;
  };
  const timelineStats = getTimelineData();
  const maxTimelineVal = Math.max(...timelineStats.map(w => w.count), 1);

  // --- Filtrado y Ordenación de la Tabla ---
  const getFilteredTableData = () => {
    return potholes
      .filter(p => {
        // Filtro de búsqueda por ID
        if (searchQuery.trim() !== '') {
          return p.id.toLowerCase().includes(searchQuery.toLowerCase()) || 
                 (p.reporter_device_id && p.reporter_device_id.toLowerCase().includes(searchQuery.toLowerCase()));
        }
        return true;
      })
      .filter(p => filterCity === 'Todas' || p.city === filterCity)
      .filter(p => filterSeverity === 'Todas' || p.severity === filterSeverity)
      .filter(p => {
        if (filterStatus === 'Todos') return true;
        if (filterStatus === 'reparado') return p.status === 'reparado_total' || p.downvotes >= 3;
        if (filterStatus === 'aniversario') return p.status === 'aniversario';
        if (filterStatus === 'activo') return p.status === 'activo' && p.downvotes < 3;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'recent' || sortBy === 'oldest') {
          const dateA = parseSafeDate(a.created_at);
          const dateB = parseSafeDate(b.created_at);
          const valA = isNaN(dateA.getTime()) ? 0 : dateA.getTime();
          const valB = isNaN(dateB.getTime()) ? 0 : dateB.getTime();
          return sortBy === 'recent' ? valB - valA : valA - valB;
        }
        if (sortBy === 'votes') return (b.upvotes || 0) - (a.upvotes || 0);
        return 0;
      });
  };

  const tablePotholes = getFilteredTableData();

  return (
    <div className="min-h-screen bg-brand-dark text-white flex flex-col relative overflow-x-hidden font-sans">
      {/* Background Orbits */}
      <div className="absolute top-[-20%] left-[-10%] w-[500px] h-[500px] rounded-full bg-brand-amber/5 blur-[120px] pointer-events-none select-none z-0"></div>
      <div className="absolute bottom-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-brand-success/5 blur-[120px] pointer-events-none select-none z-0"></div>

      {/* Unified Navbar */}
      <header className="w-full z-[100] p-4 bg-brand-dark/75 backdrop-blur-lg shadow-lg border-b border-white/10 flex justify-between items-center transition-all duration-300 relative select-none">
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-black text-white tracking-wider flex items-center gap-1">
            Bache<span className="text-brand-amber">Radar</span>
            <span className="text-[9px] uppercase font-bold tracking-widest px-2 py-0.5 rounded-md bg-brand-amber/10 text-brand-amber border border-brand-amber/20 ml-2">PY</span>
          </h1>

          {/* Navigation links */}
          <nav className="hidden md:flex gap-1.5 ml-6 border-l border-white/10 pl-6">
            <a 
              href="/index.html"
              className="px-3.5 py-1.5 text-xs font-bold rounded-lg text-white/50 hover:text-white/80 transition-all cursor-pointer"
            >
              🗺️ Mapa de Reportes
            </a>
            <a 
              href="/dashboard.html"
              className="px-3.5 py-1.5 text-xs font-bold rounded-lg bg-white/10 text-white shadow-sm transition-all cursor-pointer"
            >
              📊 Panel de Análisis
            </a>
          </nav>
        </div>
        
        <div className="flex items-center gap-3">
          {/* Mobile navigation buttons */}
          <nav className="flex md:hidden gap-1">
            <a 
              href="/index.html"
              className="px-2 py-1 text-[10px] font-bold rounded-lg text-white/50"
            >
              🗺️ Mapa
            </a>
          </nav>

          {/* Karma Counter */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 shadow-inner text-xs font-semibold text-brand-amber">
            <span>✨</span>
            <span className="text-white font-mono">{karma}</span>
            <span className="text-[10px] text-white/50 font-light">Karma</span>
          </div>

          {/* Connection Status Badge */}
          {isOnline ? (
            <div className="text-[10px] px-3 py-1.5 bg-brand-success/15 border border-brand-success/30 rounded-full text-brand-success font-semibold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-brand-success animate-ping"></span>
              <span>Online</span>
            </div>
          ) : (
            <div className="text-[10px] px-3 py-1.5 bg-red-500/15 border border-red-500/30 rounded-full text-red-400 font-bold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-red-400"></span>
              <span>Offline</span>
            </div>
          )}
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 space-y-6 z-10">
        
        {/* Banner de Bienvenida */}
        <section className="p-6 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4 select-none">
          <div className="space-y-1">
            <h2 className="text-lg font-black text-white flex items-center gap-1.5">
              📊 Panel Estadístico Vial
            </h2>
            <p className="text-xs text-white/60">
              Análisis completo en tiempo real de los baches reportados en el territorio de Gran Asunción.
            </p>
          </div>
          <a 
            href="/index.html"
            className="self-start md:self-auto px-5 py-2.5 bg-brand-amber hover:bg-yellow-500 text-brand-dark font-extrabold text-xs rounded-xl shadow-lg transition-all active:scale-95 flex items-center gap-1 cursor-pointer"
          >
            <span>🗺️ Ir al Mapa de Reportes</span>
          </a>
        </section>

        {/* 1. KPIs de Alto Impacto */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 select-none">
          <div className="p-5 rounded-2xl bg-white/5 border border-white/5 shadow-xl flex flex-col justify-between">
            <span className="text-[10px] text-white/40 font-bold uppercase tracking-wider">Total de Baches</span>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-3xl font-black font-mono text-white">{totalCount}</span>
              <span className="text-[10px] text-white/50">acumulados</span>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white/5 border border-white/5 shadow-xl flex flex-col justify-between">
            <span className="text-[10px] text-white/40 font-bold uppercase tracking-wider">Baches Activos</span>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-3xl font-black font-mono text-brand-amber">{activeCount}</span>
              <span className="text-[10px] text-white/50">en la calle</span>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white/5 border border-white/5 shadow-xl flex flex-col justify-between">
            <span className="text-[10px] text-white/40 font-bold uppercase tracking-wider">Baches Rompe Llantas 🔴</span>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-3xl font-black font-mono text-red-500 animate-pulse">{criticalCount}</span>
              <span className="text-[10px] text-white/50">peligro crítico</span>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white/5 border border-white/5 shadow-xl flex flex-col justify-between">
            <span className="text-[10px] text-white/40 font-bold uppercase tracking-wider">Tasa de Solución</span>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-3xl font-black font-mono text-brand-success">{resolvedPercent}%</span>
              <span className="text-[10px] text-white/50">reparados ({resolvedCount})</span>
            </div>
          </div>
        </section>

        {/* 2. Sección de Gráficos */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Distribución por Gravedad (Dashboard) */}
          <div className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md shadow-xl space-y-4 flex flex-col justify-between">
            <h3 className="text-xs font-black text-white/50 uppercase tracking-wider">Gravedad de Reportes</h3>
            
            {totalCount === 0 ? (
              <p className="text-xs text-white/30 text-center py-10">Sin datos de baches</p>
            ) : (
              <div className="space-y-4">
                {[
                  { id: 'rojo', color: 'bg-red-600', label: 'Rojo (Rompe Llantas)', count: severityStats.rojo },
                  { id: 'naranja', color: 'bg-orange-500', label: 'Naranja (Crítico)', count: severityStats.naranja },
                  { id: 'amarillo', color: 'bg-yellow-500', label: 'Amarillo (Desgaste)', count: severityStats.amarillo }
                ].map(item => {
                  const pct = totalCount > 0 ? Math.round((item.count / totalCount) * 100) : 0;
                  return (
                    <div key={item.id} className="space-y-1.5 select-none">
                      <div className="flex justify-between text-xs font-bold">
                        <span>{item.label}</span>
                        <span>{item.count} baches ({pct}%)</span>
                      </div>
                      <div className="h-2 w-full bg-white/5 rounded-full overflow-hidden">
                        <div style={{ width: `${pct}%` }} className={`h-full ${item.color} rounded-full transition-all duration-500`} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="text-[10px] text-white/40 italic">
              *Los baches de gravedad Roja necesitan atención prioritaria de la municipalidad.
            </div>
          </div>

          {/* Gráfico de Baches por Ciudad */}
          <div className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md shadow-xl space-y-4">
            <h3 className="text-xs font-black text-white/50 uppercase tracking-wider">Baches por Ciudad</h3>
            
            {totalCount === 0 ? (
              <p className="text-xs text-white/30 text-center py-10">Sin datos de baches</p>
            ) : (
              <div className="space-y-3">
                {Object.entries(cityStats).map(([city, count]) => {
                  const maxCount = Math.max(...Object.values(cityStats), 1);
                  const pct = Math.round((count / maxCount) * 100);
                  return (
                    <div key={city} className="flex items-center gap-3 select-none">
                      <span className="w-28 text-xs font-semibold text-white/80 truncate">{city}</span>
                      <div className="flex-1 h-3 bg-white/5 rounded-md overflow-hidden relative">
                        <div style={{ width: `${pct}%` }} className="h-full bg-brand-amber/80 hover:bg-brand-amber rounded-md transition-all duration-500" />
                      </div>
                      <span className="w-8 text-right font-mono text-xs font-black">{count}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Histórico/Línea de tiempo de los últimos 30 días */}
          <div className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md shadow-xl space-y-4 flex flex-col justify-between">
            <h3 className="text-xs font-black text-white/50 uppercase tracking-wider">Histórico de Reportes (Últimos 30 días)</h3>
            
            <div className="h-44 flex items-end justify-between gap-3 px-2 select-none">
              {timelineStats.map(w => {
                const heightPct = Math.round((w.count / maxTimelineVal) * 100);
                return (
                  <div key={w.name} className="flex-1 flex flex-col items-center gap-2 group cursor-help" title={`${w.count} baches reportados`}>
                    <span className="text-[10px] font-mono font-bold text-brand-amber opacity-0 group-hover:opacity-100 transition-opacity">
                      {w.count}
                    </span>
                    <div style={{ height: `${Math.max(heightPct, 5)}%` }} className="w-full bg-brand-amber/25 group-hover:bg-brand-amber/40 border border-brand-amber/35 rounded-t-lg transition-all duration-500" />
                    <span className="text-[9px] text-white/40 font-bold whitespace-nowrap">{w.name}</span>
                  </div>
                );
              })}
            </div>
            
            <div className="text-[10px] text-white/40 text-center">
              📅 Fecha de reporte más antiguo registrado: <strong className="text-white">{getOldestPotholeDate()}</strong>
            </div>
          </div>
        </section>

        {/* 3. Tabla Interactiva Completa */}
        <section className="p-5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md shadow-xl space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/10 pb-4 select-none">
            <h3 className="text-sm font-black text-white uppercase tracking-wider flex items-center gap-1.5">
              📋 Listado Completo y Auditoría Vial
            </h3>
            <span className="text-xs text-white/50 font-mono">Mostrando {tablePotholes.length} de {totalCount} registros</span>
          </div>

          {/* Barra de Filtros */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {/* Buscador */}
            <input
              type="text"
              placeholder="Buscar por ID de bache..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-brand-dark border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder-white/30 focus:outline-none focus:border-brand-amber"
            />

            {/* Filtrar Ciudad */}
            <select
              value={filterCity}
              onChange={(e) => setFilterCity(e.target.value)}
              className="bg-brand-dark border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-brand-amber cursor-pointer"
            >
              <option value="Todas">📍 Todas las Ciudades</option>
              {['Asunción', 'Luque', 'San Lorenzo', 'Lambaré', 'Fernando de la Mora', 'Otros'].map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            {/* Filtrar Gravedad */}
            <select
              value={filterSeverity}
              onChange={(e) => setFilterSeverity(e.target.value)}
              className="bg-brand-dark border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-brand-amber cursor-pointer"
            >
              <option value="Todas">⚠️ Todas las Gravedades</option>
              <option value="amarillo">🟢 Amarillo (Desgaste)</option>
              <option value="naranja">🟡 Naranja (Crítico)</option>
              <option value="rojo">🔴 Rojo (Rompe Llantas)</option>
            </select>

            {/* Filtrar Estado */}
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="bg-brand-dark border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-brand-amber cursor-pointer"
            >
              <option value="Todos">🔧 Todos los Estados</option>
              <option value="activo">Activos</option>
              <option value="aniversario">🎂 Aniversarios</option>
              <option value="reparado">🛠️ Reparados</option>
            </select>

            {/* Ordenar */}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="bg-brand-dark border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-brand-amber cursor-pointer"
            >
              <option value="recent">📅 Más Recientes</option>
              <option value="oldest">📅 Más Antiguos</option>
              <option value="votes">⚠️ Peores (Votos)</option>
            </select>
          </div>

          {/* Tabla Responsive */}
          <div className="overflow-x-auto w-full rounded-xl border border-white/5 bg-brand-dark/40">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/10 bg-white/5 text-white/50 font-bold uppercase select-none">
                  <th className="p-3">ID Bache</th>
                  <th className="p-3">Ciudad</th>
                  <th className="p-3 text-center">Gravedad</th>
                  <th className="p-3 text-center">Estado</th>
                  <th className="p-3 text-center">Confirmado</th>
                  <th className="p-3 text-center">Reparación</th>
                  <th className="p-3">Fecha Reporte</th>
                  <th className="p-3 text-center">Acción</th>
                </tr>
              </thead>
              <tbody>
                {tablePotholes.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="p-8 text-center text-white/30 italic select-none">
                      Ningún bache coincide con los filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  tablePotholes.map(p => {
                    const isReparado = p.status === 'reparado_total' || p.downvotes >= 3;
                    return (
                      <tr key={p.id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                        <td className="p-3 font-mono text-[10px] text-white/60" title={p.id}>
                          {p.id.substring(0, 8)}...
                        </td>
                        <td className="p-3 font-semibold">{p.city}</td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                            p.severity === 'rojo' ? 'bg-red-500/25 text-red-400' :
                            p.severity === 'naranja' ? 'bg-orange-500/25 text-orange-400' :
                            'bg-yellow-500/25 text-yellow-400'
                          }`}>
                            {p.severity === 'rojo' ? 'Rojo 🔴' : p.severity === 'naranja' ? 'Naranja 🟡' : 'Amarillo 🟢'}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                            isReparado ? 'bg-brand-success/25 text-brand-success' :
                            p.status === 'aniversario' ? 'bg-fuchsia-500/25 text-fuchsia-400' :
                            'bg-red-500/10 text-red-400'
                          }`}>
                            {isReparado ? '🛠️ Reparado' : p.status === 'aniversario' ? '🎂 Aniv.' : 'Activo'}
                          </span>
                        </td>
                        <td className="p-3 text-center font-mono font-bold text-white/80">{p.upvotes || 0}</td>
                        <td className="p-3 text-center font-mono font-bold text-white/80">{p.downvotes || 0}</td>
                        <td className="p-3 text-white/50">
                          {formatSafeDate(p.created_at)}
                        </td>
                        <td className="p-3 text-center">
                          <a 
                            href={`/index.html#lat=${p.latitude}&lng=${p.longitude}&id=${p.id}`}
                            className="inline-block px-2.5 py-1 bg-white/5 hover:bg-brand-amber hover:text-brand-dark rounded-lg border border-white/10 hover:border-brand-amber font-bold text-[10px] transition-all"
                          >
                            🔎 Mapa
                          </a>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
      
      <footer className="w-full p-4 border-t border-white/10 text-center text-xs text-white/30 select-none mt-6">
        BacheRadar PY &copy; 2026 - Conectando Ciudadanos y Mejorando las Calles.
      </footer>
    </div>
  );
}
