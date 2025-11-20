// Configuración de Supabase
const SUPABASE_URL = 'https://ywyhayrmypcvjwyxcwfl.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl3eWhheXJteXBjdmp3eXhjd2ZsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjMzMjc4NjcsImV4cCI6MjA3ODkwMzg2N30.bWa96ljnLPUSE91AQSzpmyP08ZL_pg3OkdfvwZK2aeY';

// Variables globales
let map;
let capasActivas = {};
let todosBarrios = [];
let barrioSeleccionadoLayer = null;
let markerDistancia = null;
let lineasDistancia = [];
let modoMedicion = false;
let etiquetasBarrios = [];
let mostrarEtiquetas = true;
let modoReporte = false;
let markerReporte = null;
let coordenadasReporte = null;

// Definición de capas
const capas = [
  { nombre: 'agua_potable', tipo: 'polygon', color: '#0ea5e9', emoji: '💧', nombreMostrar: 'Agua Potable' },
  { nombre: 'alcantarillado', tipo: 'line', color: '#8b5cf6', emoji: '🚰', nombreMostrar: 'Alcantarillado' },
  { nombre: 'barrios', tipo: 'polygon', color: '#f59e0b', emoji: '🏘️', nombreMostrar: 'Barrios' },
  { nombre: 'bomberos_wgs84', tipo: 'point', color: '#ef4444', emoji: '🚒', nombreMostrar: 'Bomberos' },
  { nombre: 'policia_wgs84', tipo: 'point', color: '#3b82f6', emoji: '👮', nombreMostrar: 'Policía' },
  { nombre: 'salud_wgs84', tipo: 'point', color: '#10b981', emoji: '🏥', nombreMostrar: 'Salud' }
];

// Inicialización al cargar la página
document.addEventListener('DOMContentLoaded', function() {
  inicializarMapa();
  inicializarUI();
  inicializar();
});

// ===== INICIALIZACIÓN =====

function inicializarMapa() {
  // Crear mapa centrado en Ecuador
  map = L.map('map', {
    zoomControl: false
  }).setView([-1.8312, -78.1834], 7);

  // Agregar control de zoom
  L.control.zoom({
    position: 'bottomright'
  }).addTo(map);

  // Mapas base
  const mapasBase = {
    'OpenStreetMap': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap'
    }),
    'Satélite (Esri)': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: '© Esri'
    }),
    'Topo (OpenTopoMap)': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenTopoMap'
    }),
    'CartoDB Positron': L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      attribution: '© CartoDB'
    }),
    'CartoDB Dark': L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '© CartoDB'
    })
  };

  // Agregar mapa base por defecto
  mapasBase['OpenStreetMap'].addTo(map);

  // Control de capas base
  L.control.layers(mapasBase, null, {
    position: 'bottomright'
  }).addTo(map);

  // Agregar control de escala
  L.control.scale({
    position: 'bottomright',
    imperial: false,
    metric: true
  }).addTo(map);

  // Crear control personalizado para medición de distancias
  L.Control.Medicion = L.Control.extend({
    onAdd: function(map) {
      const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control leaflet-control-medicion');
      container.innerHTML = '📍';
      container.title = 'Medir distancia a servicios';
      
      L.DomEvent.on(container, 'click', function(e) {
        L.DomEvent.stopPropagation(e);
        toggleModoMedicion(container);
      });
      
      return container;
    }
  });

  new L.Control.Medicion({ position: 'bottomright' }).addTo(map);

  // Click en el mapa para medir distancias o seleccionar ubicación de reporte
  map.on('click', function(e) {
    if (modoMedicion) {
      medirDistancias(e.latlng);
    } else if (modoReporte) {
      seleccionarUbicacionReporte(e.latlng);
    }
  });
}

function inicializarUI() {
  // Enter en búsqueda
  document.getElementById('buscarBarrio').addEventListener('keypress', function(e) {
    if (e.key === 'Enter') {
      buscarBarrioPorNombre();
    }
  });

  // Autocompletar mientras escribe
  document.getElementById('buscarBarrio').addEventListener('input', filtrarBarrios);
}

async function inicializar() {
  const capasDiv = document.getElementById('capas');
  
  capas.forEach(capa => {
    const div = document.createElement('div');
    div.className = 'layer-item';
    div.innerHTML = `
      <input type="checkbox" id="capa_${capa.nombre}" onchange="toggleCapa('${capa.nombre}', '${capa.tipo}', '${capa.color}', this.checked)">
      <label for="capa_${capa.nombre}">${capa.emoji} ${capa.nombreMostrar}</label>
      <div class="layer-status"></div>
    `;
    capasDiv.appendChild(div);
  });
  
  mostrarStatus('Cargando lista de barrios...', 'info');
  await cargarListaBarrios();
  mostrarStatus('Listo. Busca un barrio o activa las capas', 'success');
}

// ===== GESTIÓN DE CAPAS =====

async function toggleCapa(nombre, tipo, color, mostrar) {
  const layerItem = document.querySelector(`#capa_${nombre}`).closest('.layer-item');
  
  if (mostrar) {
    await cargarCapa(nombre, tipo, color);
    layerItem.classList.add('active');
  } else {
    if (capasActivas[nombre]) {
      map.removeLayer(capasActivas[nombre]);
      delete capasActivas[nombre];
    }
    layerItem.classList.remove('active');
  }
  
  actualizarContadorCapas();
}

async function cargarCapa(nombre, tipo, color) {
  mostrarStatus(`Cargando ${nombre}...`, 'info');
  
  try {
    let offset = 0;
    const limit = 1000;
    let todosDatos = [];
    let hayMasDatos = true;
    
    while (hayMasDatos) {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/${nombre}?select=*&limit=${limit}&offset=${offset}`, {
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`,
          'Prefer': 'count=exact'
        }
      });
      
      if (!response.ok) throw new Error('Error al cargar capa');
      
      const datos = await response.json();
      todosDatos = todosDatos.concat(datos);
      
      if (datos.length < limit) {
        hayMasDatos = false;
      } else {
        offset += limit;
        mostrarStatus(`Cargando ${nombre}... (${todosDatos.length} elementos)`, 'info');
      }
    }
    
    if (todosDatos.length === 0) {
      mostrarStatus(`${nombre} está vacía`, 'info');
      document.getElementById(`capa_${nombre}`).checked = false;
      return;
    }
    
    const geojson = {
      type: 'FeatureCollection',
      features: todosDatos.map(row => ({
        type: 'Feature',
        properties: { ...row },
        geometry: row.geom
      }))
    };
    
    const estilo = {
      point: {
        radius: 6,
        fillColor: color,
        color: '#fff',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.8
      },
      line: {
        color: color,
        weight: 3,
        opacity: 0.7
      },
      polygon: {
        fillColor: color,
        fillOpacity: 0.3,
        color: color,
        weight: 2,
        opacity: 0.8
      }
    };
    
    const layer = L.geoJSON(geojson, {
      pointToLayer: (feature, latlng) => {
        return L.circleMarker(latlng, estilo.point);
      },
      style: function(feature) {
        if (tipo === 'line') {
          return estilo.line;
        } else if (tipo === 'polygon') {
          if (nombre === 'barrios') {
            return {
              fillColor: color,
              fillOpacity: 0,
              color: '#8b5cf6',
              weight: 2,
              opacity: 1
            };
          } else {
            return estilo.polygon;
          }
        }
        return {};
      },
      onEachFeature: (feature, layer) => {
        const props = feature.properties;
        let popup = `<strong>${nombre}</strong><br>`;
        
        // Para reportes, mostrar información específica
        if (nombre === 'reportes') {
          popup = `
            <div style="min-width: 200px;">
              <strong>📢 REPORTE</strong><br>
              <strong>Nombre:</strong> ${props.nombre || 'Anónimo'}<br>
              <strong>Tipo:</strong> ${props.tipo_requerimiento}<br>
              <strong>Comentarios:</strong> ${props.comentarios || 'Sin comentarios'}<br>
              <strong>Fecha:</strong> ${props.fecha_reporte ? new Date(props.fecha_reporte).toLocaleString() : 'N/A'}<br>
              <strong>Estado:</strong> ${props.estado || 'Pendiente'}
            </div>
          `;
        } else {
          Object.keys(props).forEach(key => {
            if (key !== 'geom' && props[key] !== null) {
              popup += `${key}: ${props[key]}<br>`;
            }
          });
        }
        
        layer.bindPopup(popup);
        
        // Hacer que los polígonos no intercepten clics cuando está el modo medición o reporte
        if (tipo === 'polygon') {
          layer.on('click', function(e) {
            if (modoMedicion) {
              L.DomEvent.stopPropagation(e);
              medirDistancias(e.latlng);
            } else if (modoReporte) {
              L.DomEvent.stopPropagation(e);
              seleccionarUbicacionReporte(e.latlng);
            }
          });
        }
        
        // Hacer que los puntos no intercepten clics en modo reporte
        if (tipo === 'point') {
          layer.on('click', function(e) {
            if (modoReporte) {
              L.DomEvent.stopPropagation(e);
              seleccionarUbicacionReporte(e.latlng);
            }
          });
        }
        
        // Hacer que las líneas no intercepten clics en modo reporte
        if (tipo === 'line') {
          layer.on('click', function(e) {
            if (modoReporte) {
              L.DomEvent.stopPropagation(e);
              seleccionarUbicacionReporte(e.latlng);
            }
          });
        }
        
        // Agregar etiquetas para barrios
        if (nombre === 'barrios' && props.barrio && mostrarEtiquetas) {
          const center = layer.getBounds().getCenter();
          const etiqueta = L.marker(center, {
            icon: L.divIcon({
              className: 'etiqueta-barrio',
              html: `<div style="background: rgba(255,255,255,0.8); padding: 2px 6px; border-radius: 3px; font-size: 11px; font-weight: bold; border: 1px solid #333; white-space: nowrap;">${props.barrio}</div>`,
              iconSize: null
            }),
            interactive: false  // Las etiquetas no interceptan eventos
          }).addTo(map);
          etiquetasBarrios.push(etiqueta);
        }
      }
    }).addTo(map);
    
    capasActivas[nombre] = layer;
    
    // Ajustar vista al contenido de la capa
    map.fitBounds(layer.getBounds(), { padding: [50, 50] });
    
    mostrarStatus(`${nombre} cargada (${todosDatos.length} elementos)`, 'success');
    
  } catch (error) {
    mostrarStatus(`Error al cargar ${nombre}: ${error.message}`, 'error');
    document.getElementById(`capa_${nombre}`).checked = false;
  }
}

function actualizarContadorCapas() {
  const capasActivasCount = Object.keys(capasActivas).length;
  document.getElementById('capasActivasCount').textContent = capasActivasCount;
}

function mostrarStatus(mensaje, tipo) {
  const status = document.getElementById('status');
  status.textContent = mensaje;
  status.className = `status ${tipo}`;
}

// ===== BÚSQUEDA DE BARRIOS =====

async function cargarListaBarrios() {
  try {
    let offset = 0;
    const limit = 1000;
    let todosLosDatos = [];
    let hayMasDatos = true;
    
    while (hayMasDatos) {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/barrios?select=barrio&limit=${limit}&offset=${offset}`, {
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`
        }
      });
      
      if (!response.ok) throw new Error('Error al cargar barrios');
      
      const datos = await response.json();
      todosLosDatos = todosLosDatos.concat(datos);
      
      if (datos.length < limit) {
        hayMasDatos = false;
      } else {
        offset += limit;
      }
    }
    
    todosBarrios = [...new Set(todosLosDatos.map(d => d.barrio).filter(b => b && b.trim() !== ''))].sort();
    console.log(`Cargados ${todosBarrios.length} barrios`);
    
  } catch (error) {
    console.error('Error cargando lista de barrios:', error);
    mostrarStatus('Error al cargar lista de barrios', 'error');
  }
}

function filtrarBarrios() {
  const busqueda = document.getElementById('buscarBarrio').value.trim().toLowerCase();
  const resultadosDiv = document.getElementById('resultadosBarrios');
  
  if (busqueda.length < 2) {
    resultadosDiv.innerHTML = '';
    resultadosDiv.style.display = 'none';
    return;
  }
  
  const coincidencias = todosBarrios.filter(b => 
    b.toLowerCase().includes(busqueda)
  ).slice(0, 15);
  
  if (coincidencias.length === 0) {
    resultadosDiv.innerHTML = '<div class="resultado-item" style="color: #666; font-style: italic;">No se encontraron barrios</div>';
    resultadosDiv.style.display = 'block';
    return;
  }
  
  resultadosDiv.innerHTML = coincidencias.map(barrio => 
    `<div class="resultado-item" onclick="seleccionarBarrio('${barrio.replace(/'/g, "\\'")}')">${barrio}</div>`
  ).join('');
  
  resultadosDiv.style.display = 'block';
}

function buscarBarrioPorNombre() {
  const nombreBarrio = document.getElementById('buscarBarrio').value.trim();
  
  if (nombreBarrio === '') {
    mostrarStatus('Por favor ingresa un nombre de barrio', 'error');
    return;
  }
  
  // Buscar coincidencia exacta o similar
  const coincidencia = todosBarrios.find(b => 
    b.toLowerCase() === nombreBarrio.toLowerCase()
  );
  
  if (coincidencia) {
    seleccionarBarrio(coincidencia);
  } else {
    // Buscar similar
    const similares = todosBarrios.filter(b => 
      b.toLowerCase().includes(nombreBarrio.toLowerCase())
    );
    
    if (similares.length === 1) {
      seleccionarBarrio(similares[0]);
    } else if (similares.length > 1) {
      mostrarStatus(`Se encontraron ${similares.length} barrios similares. Selecciona uno de la lista.`, 'info');
      document.getElementById('buscarBarrio').value = nombreBarrio;
      filtrarBarrios();
    } else {
      mostrarStatus('No se encontró el barrio. Verifica el nombre.', 'error');
    }
  }
}

async function seleccionarBarrio(nombreBarrio) {
  document.getElementById('buscarBarrio').value = nombreBarrio;
  document.getElementById('resultadosBarrios').innerHTML = '';
  document.getElementById('resultadosBarrios').style.display = 'none';
  
  mostrarStatus(`Analizando barrio "${nombreBarrio}"...`, 'info');
  
  try {
    // Llamar a la función de PostgreSQL
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/buscar_info_barrio`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ nombre_barrio: nombreBarrio })
    });
    
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Error ${response.status}: ${errorText}`);
    }
    
    const datos = await response.json();
    
    if (!datos || datos.length === 0) {
      mostrarStatus('No se encontró información del barrio', 'error');
      return;
    }
    
    const info = datos[0];
    
    // Mostrar información
    const infoDiv = document.getElementById('infoBarrio');
    const detallesDiv = document.getElementById('detallesBarrio');
    
    const longitudKm = (parseFloat(info.longitud_alcantarillado) / 1000).toFixed(2);
    
    detallesDiv.innerHTML = `
      <p><strong>Barrio:</strong> ${info.barrio}</p>
      <p><strong>🚰 Alcantarillado:</strong> ${longitudKm} km</p>
      <p><strong>🚒 Bomberos:</strong> ${info.tiene_bomberos ? '✅ Sí (' + info.cantidad_bomberos + ')' : '❌ No disponible'}</p>
      <p><strong>👮 Policía:</strong> ${info.tiene_policia ? '✅ Sí (' + info.cantidad_policia + ')' : '❌ No disponible'}</p>
      <p><strong>🏥 Salud:</strong> ${info.tiene_salud ? '✅ Sí (' + info.cantidad_salud + ')' : '❌ No disponible'}</p>
    `;
    
    infoDiv.style.display = 'block';
    
    // Zoom al barrio en el mapa
    await zoomABarrio(nombreBarrio);
    
    mostrarStatus(`Información de "${nombreBarrio}" cargada correctamente`, 'success');
    
  } catch (error) {
    mostrarStatus(`Error: ${error.message}`, 'error');
    console.error('Error completo:', error);
  }
}

async function zoomABarrio(nombreBarrio) {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/barrios?select=geom&barrio=eq.${encodeURIComponent(nombreBarrio)}`, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`
      }
    });
    
    if (!response.ok) throw new Error('Error al cargar geometría del barrio');
    
    const datos = await response.json();
    
    if (datos.length > 0 && datos[0].geom) {
      // Limpiar barrio anterior
      if (barrioSeleccionadoLayer) {
        map.removeLayer(barrioSeleccionadoLayer);
      }
      
      // Crear capa del barrio seleccionado
      const geojson = {
        type: 'Feature',
        geometry: datos[0].geom
      };
      
      barrioSeleccionadoLayer = L.geoJSON(geojson, {
        style: {
          fillColor: '#ffff00',
          fillOpacity: 0.2,
          color: '#ff0000',
          weight: 3,
          opacity: 1
        }
      }).addTo(map);
      
      // Zoom al barrio
      map.fitBounds(barrioSeleccionadoLayer.getBounds(), { padding: [50, 50] });
    }
    
  } catch (error) {
    console.error('Error al hacer zoom al barrio:', error);
  }
}

// ===== CONTROL DE ETIQUETAS DE BARRIOS =====

function toggleEtiquetasBarrios(mostrar) {
  mostrarEtiquetas = mostrar;
  
  if (mostrar) {
    // Si la capa de barrios está activa, recargarla para mostrar etiquetas
    if (capasActivas['barrios']) {
      const checkbox = document.getElementById('capa_barrios');
      checkbox.checked = false;
      toggleCapa('barrios', 'polygon', '#8b5cf6', false);
      setTimeout(() => {
        checkbox.checked = true;
        toggleCapa('barrios', 'polygon', '#8b5cf6', true);
      }, 100);
    }
  } else {
    // Ocultar todas las etiquetas existentes
    etiquetasBarrios.forEach(etiqueta => map.removeLayer(etiqueta));
    etiquetasBarrios = [];
  }
}

// ===== MEDICIÓN DE DISTANCIAS =====

function toggleModoMedicion(boton) {
  modoMedicion = !modoMedicion;
  
  if (modoMedicion) {
    boton.classList.add('activo');
    mostrarStatus('🎯 Haz clic en el mapa para medir distancias a servicios', 'info');
    map.getContainer().style.cursor = 'crosshair';
  } else {
    boton.classList.remove('activo');
    mostrarStatus('Modo de medición desactivado', 'success');
    map.getContainer().style.cursor = '';
    
    // Limpiar marcadores y líneas
    if (markerDistancia) {
      map.removeLayer(markerDistancia);
      markerDistancia = null;
    }
    lineasDistancia.forEach(linea => map.removeLayer(linea));
    lineasDistancia = [];
  }
}

async function medirDistancias(latlng) {
  // Limpiar marcadores y líneas anteriores
  if (markerDistancia) {
    map.removeLayer(markerDistancia);
  }
  lineasDistancia.forEach(linea => map.removeLayer(linea));
  lineasDistancia = [];
  
  // Colocar marcador en el punto clickeado
  markerDistancia = L.marker(latlng, {
    icon: L.icon({
      iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
      shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
      iconSize: [25, 41],
      iconAnchor: [12, 41],
      popupAnchor: [1, -34],
      shadowSize: [41, 41]
    })
  }).addTo(map);
  
  mostrarStatus('Calculando distancias...', 'info');
  
  try {
    // Obtener todos los puntos de servicios
    const servicios = [
      { nombre: 'bomberos_wgs84', emoji: '🚒', color: '#ef4444' },
      { nombre: 'policia_wgs84', emoji: '👮', color: '#3b82f6' },
      { nombre: 'salud_wgs84', emoji: '🏥', color: '#10b981' }
    ];
    
    let resultados = [];
    
    for (const servicio of servicios) {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/${servicio.nombre}?select=geom`, {
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`
        }
      });
      
      if (!response.ok) continue;
      
      const datos = await response.json();
      
      if (datos.length === 0) continue;
      
      // Calcular distancia al punto más cercano
      let minDistancia = Infinity;
      let puntoMasCercano = null;
      
      datos.forEach(punto => {
        if (punto.geom && punto.geom.coordinates) {
          const [lng, lat] = punto.geom.coordinates;
          const distancia = map.distance(latlng, L.latLng(lat, lng));
          
          if (distancia < minDistancia) {
            minDistancia = distancia;
            puntoMasCercano = L.latLng(lat, lng);
          }
        }
      });
      
      if (puntoMasCercano) {
        resultados.push({
          nombre: servicio.nombre.replace('_wgs84', ''),
          emoji: servicio.emoji,
          distancia: minDistancia,
          punto: puntoMasCercano,
          color: servicio.color
        });
        
        // Dibujar línea al punto más cercano
        const linea = L.polyline([latlng, puntoMasCercano], {
          color: servicio.color,
          weight: 2,
          opacity: 0.7,
          dashArray: '5, 10'
        }).addTo(map);
        
        lineasDistancia.push(linea);
      }
    }
    
    // Crear popup con las distancias
    if (resultados.length > 0) {
      let popupHTML = '<div style="font-size: 13px;"><strong>📏 Distancias desde este punto:</strong><br><br>';
      
      resultados.forEach(r => {
        const distanciaKm = (r.distancia / 1000).toFixed(2);
        const distanciaM = r.distancia.toFixed(0);
        const texto = r.distancia >= 1000 ? `${distanciaKm} km` : `${distanciaM} m`;
        popupHTML += `${r.emoji} <strong>${r.nombre}:</strong> ${texto}<br>`;
      });
      
      popupHTML += '</div>';
      
      markerDistancia.bindPopup(popupHTML).openPopup();
      mostrarStatus('Distancias calculadas', 'success');
    } else {
      mostrarStatus('No se encontraron servicios para calcular distancias', 'error');
    }
    
  } catch (error) {
    mostrarStatus(`Error al calcular distancias: ${error.message}`, 'error');
    console.error(error);
  }
}

// ===== SISTEMA DE REPORTES =====

function obtenerUbicacion() {
  if (!navigator.geolocation) {
    mostrarStatus('Tu navegador no soporta geolocalización', 'error');
    return;
  }
  
  mostrarStatus('Obteniendo tu ubicación...', 'info');
  
  navigator.geolocation.getCurrentPosition(
    function(position) {
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      coordenadasReporte = { lat, lng };
      
      // Colocar marcador en el mapa
      if (markerReporte) {
        map.removeLayer(markerReporte);
      }
      
      markerReporte = L.marker([lat, lng], {
        icon: L.icon({
          iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-orange.png',
          shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
          iconSize: [25, 41],
          iconAnchor: [12, 41],
          popupAnchor: [1, -34],
          shadowSize: [41, 41]
        })
      }).addTo(map).bindPopup('📍 Ubicación del reporte').openPopup();
      
      map.setView([lat, lng], 16);
      
      document.getElementById('coordenadasReporte').innerHTML = 
        `📍 Lat: ${lat.toFixed(6)}, Lng: ${lng.toFixed(6)}`;
      
      mostrarStatus('Ubicación obtenida correctamente', 'success');
    },
    function(error) {
      mostrarStatus('Error al obtener ubicación: ' + error.message, 'error');
    }
  );
}

function activarModoReporte() {
  modoReporte = !modoReporte;
  
  if (modoReporte) {
    // Desactivar modo medición si está activo
    if (modoMedicion) {
      const botonMedicion = document.querySelector('.leaflet-control-medicion');
      if (botonMedicion) {
        modoMedicion = false;
        botonMedicion.classList.remove('activo');
      }
    }
    
    mostrarStatus('🗺️ Haz clic en el mapa para seleccionar la ubicación del reporte', 'info');
    map.getContainer().style.cursor = 'crosshair';
    
    // Cambiar el texto del botón
    const boton = document.getElementById('btnSeleccionarMapa');
    boton.textContent = '❌ Cancelar selección';
    boton.style.background = '#f44336';
  } else {
    mostrarStatus('Modo de selección desactivado', 'success');
    map.getContainer().style.cursor = '';
    
    // Restaurar el texto del botón
    const boton = document.getElementById('btnSeleccionarMapa');
    boton.textContent = '🗺️ Seleccionar en mapa';
    boton.style.background = '';
  }
}

function seleccionarUbicacionReporte(latlng) {
  if (!modoReporte) {
    return; // Solo funciona si el modo está activo
  }
  
  coordenadasReporte = { lat: latlng.lat, lng: latlng.lng };
  
  console.log('Coordenadas capturadas:', coordenadasReporte); // Debug
  
  // Colocar marcador
  if (markerReporte) {
    map.removeLayer(markerReporte);
  }
  
  markerReporte = L.marker(latlng, {
    icon: L.icon({
      iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-orange.png',
      shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
      iconSize: [25, 41],
      iconAnchor: [12, 41],
      popupAnchor: [1, -34],
      shadowSize: [41, 41]
    })
  }).addTo(map).bindPopup('📍 Ubicación del reporte').openPopup();
  
  document.getElementById('coordenadasReporte').innerHTML = 
    `📍 Lat: ${latlng.lat.toFixed(6)}, Lng: ${latlng.lng.toFixed(6)}`;
  
  mostrarStatus('✅ Ubicación seleccionada. Completa el formulario y envía el reporte.', 'success');
  
  // Desactivar modo reporte automáticamente
  modoReporte = false;
  map.getContainer().style.cursor = '';
  
  // Restaurar el botón
  const boton = document.getElementById('btnSeleccionarMapa');
  boton.textContent = '🗺️ Seleccionar en mapa';
  boton.style.background = '';
}

async function enviarReporte() {
  const nombre = document.getElementById('nombreReporte').value.trim();
  const tipo = document.getElementById('tipoRequerimiento').value;
  const comentarios = document.getElementById('comentariosReporte').value.trim();
  
  console.log('Intentando enviar reporte. Coordenadas:', coordenadasReporte); // Debug
  
  // Validaciones
  if (!nombre) {
    mostrarStatus('⚠️ Por favor ingresa tu nombre', 'error');
    return;
  }
  
  if (!tipo) {
    mostrarStatus('⚠️ Por favor selecciona el tipo de requerimiento', 'error');
    return;
  }
  
  if (!coordenadasReporte || !coordenadasReporte.lat || !coordenadasReporte.lng) {
    mostrarStatus('⚠️ Por favor selecciona una ubicación (usa tu ubicación o selecciona en el mapa)', 'error');
    console.log('coordenadasReporte está:', coordenadasReporte); // Debug
    return;
  }
  
  mostrarStatus('📤 Enviando reporte...', 'info');
  
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/reportes`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=representation'
      },
      body: JSON.stringify({
        nombre: nombre,
        tipo_requerimiento: tipo,
        comentarios: comentarios,
        lat: coordenadasReporte.lat,
        lng: coordenadasReporte.lng
      })
    });
    
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Error ${response.status}: ${errorText}`);
    }
    
    mostrarStatus('✅ Reporte enviado exitosamente', 'success');
    
    // Limpiar formulario
    document.getElementById('nombreReporte').value = '';
    document.getElementById('tipoRequerimiento').value = '';
    document.getElementById('comentariosReporte').value = '';
    document.getElementById('coordenadasReporte').innerHTML = '';
    coordenadasReporte = null;
    
    // Remover marcador
    if (markerReporte) {
      map.removeLayer(markerReporte);
      markerReporte = null;
    }
    
    // Recargar capa de reportes si está activa
    if (capasActivas['reportes']) {
      const checkbox = document.getElementById('capa_reportes');
      if (checkbox) {
        checkbox.checked = false;
        await toggleCapa('reportes', 'point', '#ff9800', false);
        checkbox.checked = true;
        await toggleCapa('reportes', 'point', '#ff9800', true);
      }
    }
    
  } catch (error) {
    mostrarStatus(`❌ Error al enviar reporte: ${error.message}`, 'error');
    console.error('Error completo:', error);
  }
}