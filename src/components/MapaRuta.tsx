import { useEffect, useRef } from 'react';
import {
  addProtocol,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  setMaxParallelImageRequests,
  setWorkerUrl,
  TerrainControl,
  type GeoJSONSource,
  type GeoJSONSourceSpecification,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  computeBearingDeg,
  DEPARTAMENTO_SANTA_MARIA_BOUNDS,
  fetchRuta40Geometry,
  LOCALIDADES_SANTA_MARIA,
  RUTA_40_FALLBACK_COORDS,
  RUTA_40_SAN_JOSE_TRAMO,
  SAN_JOSE_COORDS,
} from '../lib/geo';
import type { Coords } from '../types/viaje';

setWorkerUrl(maplibreWorkerUrl);
setMaxParallelImageRequests(6);

const TILE_CACHE_NAME = 'remis-san-roque-tiles-v1';
let resilientProtocolRegistered = false;

if (!resilientProtocolRegistered) {
  resilientProtocolRegistered = true;
  try {
    addProtocol('resilient', async (params, abortController) => {
      const targetUrl = params.url.replace(/^resilient:\/\//, 'https://');
      const cacheKey = targetUrl.replace(/\/\/mt[0-3]\.google\.com\//, '//mt0.google.com/');
      const cacheAvailable = typeof caches !== 'undefined';

      if (cacheAvailable) {
        try {
          const cache = await caches.open(TILE_CACHE_NAME);
          const cached = await cache.match(cacheKey);
          if (cached && cached.ok) {
            const buf = await cached.arrayBuffer();
            if (buf.byteLength > 0) {
              return {
                data: buf,
                cacheControl: cached.headers.get('Cache-Control') ?? undefined,
                expires: cached.headers.get('Expires') ?? undefined,
              };
            }
          }
        } catch {
          // CacheStorage no disponible en este contexto
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { data: new ArrayBuffer(0) };
      }

      const localController = new AbortController();
      const onParentAbort = () => localController.abort();
      abortController.signal.addEventListener('abort', onParentAbort, { once: true });
      const timeoutId = window.setTimeout(() => localController.abort(), 7000);

      try {
        const res = await fetch(targetUrl, {
          mode: 'cors',
          signal: localController.signal,
        });
        if (!res.ok) {
          return { data: new ArrayBuffer(0) };
        }
        const buf = await res.arrayBuffer();
        if (cacheAvailable && buf.byteLength > 0) {
          void caches
            .open(TILE_CACHE_NAME)
            .then((cache) =>
              cache.put(
                cacheKey,
                new Response(buf.slice(0), {
                  status: 200,
                  headers: {
                    'Content-Type': res.headers.get('Content-Type') || 'image/jpeg',
                    'Cache-Control': res.headers.get('Cache-Control') || 'max-age=86400',
                  },
                })
              )
            )
            .catch(() => {
              // Ignorar cuota llena
            });
        }
        return {
          data: buf,
          cacheControl: res.headers.get('Cache-Control') ?? undefined,
          expires: res.headers.get('Expires') ?? undefined,
          etag: res.headers.get('ETag') ?? undefined,
        };
      } catch {
        return { data: new ArrayBuffer(0) };
      } finally {
        window.clearTimeout(timeoutId);
        abortController.signal.removeEventListener('abort', onParentAbort);
      }
    });
  } catch {
    // Protocolo ya registrado
  }
}

let prefetchedSanJoseTiles = false;

function latLngToTileXY(lat: number, lng: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n
  );
  return { x, y };
}

/**
 * Guarda en caché local las fotos satelitales HD de San José y Ruta 40 para acelerar con poca señal
 */
async function prefetchSanJoseHdTiles(): Promise<void> {
  if (prefetchedSanJoseTiles) return;
  if (typeof window === 'undefined' || typeof caches === 'undefined') return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const navConn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (navConn?.saveData) return;

  prefetchedSanJoseTiles = true;

  try {
    const cache = await caches.open(TILE_CACHE_NAME);
    const urls: string[] = [];

    // San José Centro y tramo principal de Ruta 40
    const boundsByZoom: Array<{
      z: number;
      minLat: number;
      maxLat: number;
      minLng: number;
      maxLng: number;
    }> = [
      { z: 14, minLat: -26.82, maxLat: -26.75, minLng: -66.09, maxLng: -66.05 },
      { z: 15, minLat: -26.81, maxLat: -26.77, minLng: -66.08, maxLng: -66.055 },
      { z: 16, minLat: -26.80, maxLat: -26.778, minLng: -66.076, maxLng: -66.062 },
      { z: 17, minLat: -26.794, maxLat: -26.783, minLng: -66.073, maxLng: -66.064 },
      { z: 18, minLat: -26.791, maxLat: -26.786, minLng: -66.071, maxLng: -66.066 },
    ];

    for (const b of boundsByZoom) {
      const nw = latLngToTileXY(b.maxLat, b.minLng, b.z);
      const se = latLngToTileXY(b.minLat, b.maxLng, b.z);
      for (let x = nw.x; x <= se.x; x += 1) {
        for (let y = nw.y; y <= se.y; y += 1) {
          const sub = (x + y) % 4;
          urls.push(
            `https://mt${sub}.google.com/vt/lyrs=y&hl=es&scale=2&x=${x}&y=${y}&z=${b.z}`
          );
        }
      }
    }

    let cursor = 0;
    const worker = async () => {
      while (cursor < urls.length) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        const url = urls[cursor++];
        const cacheKey = url.replace(/\/\/mt[0-3]\.google\.com\//, '//mt0.google.com/');
        try {
          const existing = await cache.match(cacheKey);
          if (existing) continue;
          const res = await fetch(url, { mode: 'cors' });
          if (res.ok) {
            await cache.put(cacheKey, res.clone());
          }
        } catch {
          // Ignorar fallos individuales con poca señal
        }
      }
    };

    await Promise.all([worker(), worker()]);
  } catch {
    // Ignorar si CacheStorage no está disponible
  }
}

export type MapViewPreset = 'sanjose' | 'departamento';

interface MapaRutaProps {
  center?: Coords;
  viewPreset?: MapViewPreset;
  viewTrigger?: number;
  origenCoords?: Coords | null;
  destinoCoords?: Coords | null;
  driverCoords?: Coords | null;
  driverHeading?: number;
  showRuta40CarPreview?: boolean;
  focusDriverTrigger?: number;
  routeCoordinates?: [number, number][];
  onMapClick?: (coords: Coords) => void;
  className?: string;
  interactive?: boolean;
}

const LOCALIDADES_GEOJSON: GeoJSONSourceSpecification['data'] = {
  type: 'FeatureCollection',
  features: LOCALIDADES_SANTA_MARIA.map((loc) => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: [loc.lng, loc.lat],
    },
    properties: {
      nombre: loc.nombre,
      principal: loc.nombre === 'San José' || loc.nombre === 'Santa María',
    },
  })),
};

const RUTA_40_INITIAL_GEOJSON: GeoJSONSourceSpecification['data'] = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: RUTA_40_FALLBACK_COORDS.map(([lat, lng]) => [lng, lat]),
      },
      properties: {},
    },
  ],
};

const EMPTY_ROUTE_GEOJSON: GeoJSONSourceSpecification['data'] = {
  type: 'FeatureCollection',
  features: [],
};

const SATELLITE_3D_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'esri-satellite': {
      type: 'raster',
      tiles: [
        'resilient://mt0.google.com/vt/lyrs=y&hl=es&scale=2&x={x}&y={y}&z={z}',
        'resilient://mt1.google.com/vt/lyrs=y&hl=es&scale=2&x={x}&y={y}&z={z}',
        'resilient://mt2.google.com/vt/lyrs=y&hl=es&scale=2&x={x}&y={y}&z={z}',
        'resilient://mt3.google.com/vt/lyrs=y&hl=es&scale=2&x={x}&y={y}&z={z}',
      ],
      tileSize: 256,
      maxzoom: 21,
      attribution: 'Satélite HD © Google',
    },
    'terrain-dem': {
      type: 'raster-dem',
      tiles: [
        'resilient://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{y}/{x}.png',
      ],
      encoding: 'terrarium',
      tileSize: 256,
      maxzoom: 15,
      attribution: 'Elevación 3D © Mapzen / AWS Terrain',
    },
    'ruta40-source': {
      type: 'geojson',
      data: RUTA_40_INITIAL_GEOJSON,
    },
    'route-source': {
      type: 'geojson',
      data: EMPTY_ROUTE_GEOJSON,
    },
    'localidades-source': {
      type: 'geojson',
      data: LOCALIDADES_GEOJSON,
    },
  },
  terrain: {
    source: 'terrain-dem',
    exaggeration: 1.5,
  },
  sky: {
    'sky-color': '#0f172a',
    'sky-horizon-blend': 0.55,
    'horizon-color': '#cbd5e1',
    'horizon-fog-blend': 0.7,
    'fog-color': '#e2e8f0',
    'fog-ground-blend': 0.4,
    'atmosphere-blend': 0.85,
  },
  layers: [
    {
      id: 'satellite-layer',
      type: 'raster',
      source: 'esri-satellite',
      paint: {
        'raster-resampling': 'linear',
        'raster-fade-duration': 120,
        'raster-saturation': 0.06,
        'raster-contrast': 0.06,
      },
    },
    {
      id: 'terrain-hillshade',
      type: 'hillshade',
      source: 'terrain-dem',
      paint: {
        'hillshade-exaggeration': 0.2,
        'hillshade-shadow-color': '#020617',
        'hillshade-highlight-color': '#ffffff',
      },
    },
    {
      id: 'ruta40-casing',
      type: 'line',
      source: 'ruta40-source',
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
      },
      paint: {
        'line-color': '#0f172a',
        'line-width': 6.5,
        'line-opacity': 0.72,
      },
    },
    {
      id: 'ruta40-line',
      type: 'line',
      source: 'ruta40-source',
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
      },
      paint: {
        'line-color': '#38bdf8',
        'line-width': 3.2,
        'line-opacity': 0.9,
      },
    },
    {
      id: 'route-casing',
      type: 'line',
      source: 'route-source',
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
      },
      paint: {
        'line-color': '#ffffff',
        'line-width': 8,
        'line-opacity': 0.92,
      },
    },
    {
      id: 'route-line',
      type: 'line',
      source: 'route-source',
      layout: {
        'line-join': 'round',
        'line-cap': 'round',
      },
      paint: {
        'line-color': '#10b981',
        'line-width': 4.5,
        'line-opacity': 0.98,
      },
    },
    {
      id: 'localidades-puntos',
      type: 'circle',
      source: 'localidades-source',
      paint: {
        'circle-radius': ['case', ['get', 'principal'], 5, 3.5],
        'circle-color': ['case', ['get', 'principal'], '#10b981', '#f8fafc'],
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#0f172a',
      },
    },
  ],
};

function createPinElement(label: string, bgColor: string, title: string): HTMLDivElement {
  const el = document.createElement('div');
  el.title = title;
  el.style.width = '30px';
  el.style.height = '30px';
  el.style.borderRadius = '9999px';
  el.style.background = bgColor;
  el.style.border = '2.5px solid #ffffff';
  el.style.color = '#ffffff';
  el.style.fontFamily = "'Plus Jakarta Sans', sans-serif";
  el.style.fontWeight = '700';
  el.style.fontSize = '12px';
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.boxShadow = '0 4px 12px rgba(15, 23, 42, 0.45)';
  el.style.cursor = 'pointer';
  el.textContent = label;
  return el;
}

/**
 * Autito con flecha azul de navegación apuntando hacia adelante (0° = Norte)
 */
function createCarWithBlueArrowElement(): HTMLDivElement {
  const el = document.createElement('div');
  el.title = 'Remís en vivo sobre Ruta 40';
  el.style.width = '54px';
  el.style.height = '62px';
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.pointerEvents = 'none';

  el.innerHTML = `
    <svg width="54" height="62" viewBox="0 0 54 62" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0 4px 8px rgba(15,23,42,0.65));">
      <!-- Halo azul GPS -->
      <circle cx="27" cy="36" r="19" fill="rgba(37, 99, 235, 0.25)" stroke="#38bdf8" stroke-width="1.5"/>
      <!-- Flecha azul direccional adelante -->
      <path d="M27 2L38 19H31.5V26H22.5V19H16L27 2Z" fill="#2563EB" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
      <!-- Autito visto desde arriba -->
      <rect x="17" y="23" width="20" height="31" rx="6" fill="#FFFFFF" stroke="#0F172A" stroke-width="2"/>
      <!-- Parabrisas y luneta -->
      <path d="M19.5 31C19.5 29.3 20.8 28 22.5 28H31.5C33.2 28 34.5 29.3 34.5 31L33.5 35.5H20.5L19.5 31Z" fill="#0F172A"/>
      <path d="M20.5 44.5H33.5L34.2 48.5C34.2 49.8 33.1 50.8 31.8 50.8H22.2C20.9 50.8 19.8 49.8 19.8 48.5L20.5 44.5Z" fill="#1E293B"/>
      <!-- Techo del remis con detalle azul -->
      <rect x="20.5" y="36" width="13" height="8" rx="2.5" fill="#E2E8F0"/>
      <rect x="23" y="38.2" width="8" height="3.2" rx="1.2" fill="#2563EB"/>
      <!-- Faros delanteros -->
      <rect x="19" y="23.5" width="4" height="2" rx="1" fill="#FEF08A"/>
      <rect x="31" y="23.5" width="4" height="2" rx="1" fill="#FEF08A"/>
    </svg>
  `;
  return el;
}

function createLocalidadLabelElement(nombre: string, principal: boolean): HTMLDivElement {
  const el = document.createElement('div');
  el.style.pointerEvents = 'none';
  el.style.padding = principal ? '2px 7px' : '1px 5px';
  el.style.borderRadius = '6px';
  el.style.background = principal ? 'rgba(6, 78, 59, 0.85)' : 'rgba(15, 23, 42, 0.72)';
  el.style.border = principal
    ? '1px solid rgba(52, 211, 153, 0.65)'
    : '1px solid rgba(255, 255, 255, 0.22)';
  el.style.color = '#ffffff';
  el.style.fontFamily = "'Plus Jakarta Sans', sans-serif";
  el.style.fontWeight = principal ? '700' : '600';
  el.style.fontSize = principal ? '11px' : '10px';
  el.style.lineHeight = '1.2';
  el.style.whiteSpace = 'nowrap';
  el.style.textShadow = '0 1px 2px rgba(0, 0, 0, 0.8)';
  el.textContent = nombre;
  return el;
}

function lerpAngleDeg(from: number, to: number, t: number): number {
  const diff = ((((to - from) % 360) + 540) % 360) - 180;
  return (from + diff * t + 360) % 360;
}

export function MapaRuta({
  center = SAN_JOSE_COORDS,
  viewPreset = 'sanjose',
  viewTrigger = 0,
  origenCoords = null,
  destinoCoords = null,
  driverCoords = null,
  driverHeading = 0,
  showRuta40CarPreview = false,
  focusDriverTrigger = 0,
  routeCoordinates = [],
  onMapClick,
  className = 'h-72 w-full',
  interactive = true,
}: MapaRutaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const styleLoadedRef = useRef(false);
  const origenMarkerRef = useRef<Marker | null>(null);
  const destinoMarkerRef = useRef<Marker | null>(null);
  const driverMarkerRef = useRef<Marker | null>(null);
  const currentCarPosRef = useRef<Coords | null>(null);
  const currentCarHeadingRef = useRef<number>(0);
  const ruta40SanJoseRef = useRef<[number, number][]>(RUTA_40_SAN_JOSE_TRAMO);
  const localidadMarkersRef = useRef<Marker[]>([]);
  const onMapClickRef = useRef(onMapClick);
  const lastCenterRef = useRef<Coords>(center);
  const lastViewTriggerRef = useRef<number>(viewTrigger);
  const lastFocusDriverRef = useRef<number>(focusDriverTrigger);
  const pendingRouteRef = useRef<[number, number][]>(routeCoordinates);
  const carAnimFrameRef = useRef<number | null>(null);

  onMapClickRef.current = onMapClick;
  pendingRouteRef.current = routeCoordinates;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let autoTerrainDisabled = false;

    const map = new MapLibreMap({
      container: containerRef.current,
      style: SATELLITE_3D_STYLE,
      center: [center.lng, center.lat],
      zoom: 13.4,
      maxZoom: 21,
      pitch: 60,
      bearing: 16,
      maxPitch: 85,
      pixelRatio:
        typeof window !== 'undefined'
          ? Math.min(Math.max(window.devicePixelRatio || 1, 2), 3)
          : 2,
      interactive,
      attributionControl: { compact: true },
    });

    map.setAnisotropicFilterPitch(0);

    map.addControl(
      new NavigationControl({
        visualizePitch: true,
        showCompass: true,
        showZoom: true,
      }),
      'top-right'
    );

    map.addControl(
      new TerrainControl({
        source: 'terrain-dem',
        exaggeration: 1.5,
      }),
      'top-right'
    );

    localidadMarkersRef.current = LOCALIDADES_SANTA_MARIA.map((loc) => {
      const principal = loc.nombre === 'San José' || loc.nombre === 'Santa María';
      return new Marker({
        element: createLocalidadLabelElement(loc.nombre, principal),
        anchor: 'bottom',
        offset: [0, -8],
      })
        .setLngLat([loc.lng, loc.lat])
        .addTo(map);
    });

    map.on('error', () => {
      // Errores transitorios de teselas por baja señal manejados sin interrumpir el mapa
    });

    // Al acercar a nivel de casas/calles (>=16.5), liberar el FBO del terreno para mostrar fotos 512px HD nítidas
    map.on('zoom', () => {
      const z = map.getZoom();
      if (z >= 16.5 && map.getTerrain() && !autoTerrainDisabled) {
        autoTerrainDisabled = true;
        map.setTerrain(null);
      } else if (z < 16.2 && autoTerrainDisabled) {
        autoTerrainDisabled = false;
        map.setTerrain({ source: 'terrain-dem', exaggeration: 1.5 });
      }
    });

    map.on('load', () => {
      styleLoadedRef.current = true;
      const source = map.getSource('route-source') as GeoJSONSource | undefined;
      if (source && pendingRouteRef.current.length > 1) {
        source.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: pendingRouteRef.current.map(([lat, lng]) => [lng, lat]),
              },
              properties: {},
            },
          ],
        });
      }

      // Enriquecer traza de Ruta Nacional 40 si hay señal (mantiene fallback offline si no hay red)
      void fetchRuta40Geometry().then(({ full, sanJoseSegment }) => {
        ruta40SanJoseRef.current = sanJoseSegment;
        const rn40Source = map.getSource('ruta40-source') as GeoJSONSource | undefined;
        if (rn40Source && full.length > 1) {
          rn40Source.setData({
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                geometry: {
                  type: 'LineString',
                  coordinates: full.map(([lat, lng]) => [lng, lat]),
                },
                properties: {},
              },
            ],
          });
        }
      });

      // Guardar en caché local las teselas HD de San José y Ruta 40 para carga rápida con poca señal
      void prefetchSanJoseHdTiles();
    });

    map.on('click', (event: MapMouseEvent) => {
      if (onMapClickRef.current) {
        onMapClickRef.current({
          lat: Number(event.lngLat.lat.toFixed(6)),
          lng: Number(event.lngLat.lng.toFixed(6)),
        });
      }
    });

    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      if (carAnimFrameRef.current !== null) {
        cancelAnimationFrame(carAnimFrameRef.current);
      }
      resizeObserver.disconnect();
      styleLoadedRef.current = false;
      for (const m of localidadMarkersRef.current) {
        m.remove();
      }
      localidadMarkersRef.current = [];
      origenMarkerRef.current?.remove();
      destinoMarkerRef.current?.remove();
      driverMarkerRef.current?.remove();
      origenMarkerRef.current = null;
      destinoMarkerRef.current = null;
      driverMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [interactive]);

  // Botones de vista rápida ("San José 3D" o "Dpto. Santa María")
  useEffect(() => {
    const map = mapRef.current;
    if (!map || viewTrigger === lastViewTriggerRef.current) return;
    lastViewTriggerRef.current = viewTrigger;

    if (viewPreset === 'departamento') {
      map.fitBounds(DEPARTAMENTO_SANTA_MARIA_BOUNDS, {
        padding: 36,
        pitch: 60,
        bearing: 16,
        duration: 900,
      });
    } else {
      map.flyTo({
        center: [SAN_JOSE_COORDS.lng, SAN_JOSE_COORDS.lat],
        zoom: 13.5,
        pitch: 60,
        bearing: 16,
        duration: 900,
      });
    }
  }, [viewTrigger, viewPreset]);

  // Centrar cámara en el autito cuando el pasajero presiona "Ver chofer"
  useEffect(() => {
    const map = mapRef.current;
    if (!map || focusDriverTrigger === lastFocusDriverRef.current) return;
    lastFocusDriverRef.current = focusDriverTrigger;

    const target = driverCoords || currentCarPosRef.current || SAN_JOSE_COORDS;
    map.flyTo({
      center: [target.lng, target.lat],
      zoom: 15.6,
      pitch: 60,
      bearing: currentCarHeadingRef.current || 16,
      duration: 850,
    });
  }, [focusDriverTrigger, driverCoords]);

  // Volar al centro si cambia explícitamente (ej. "Usar mi GPS")
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (
      lastCenterRef.current.lat === center.lat &&
      lastCenterRef.current.lng === center.lng
    ) {
      return;
    }
    lastCenterRef.current = center;
    if (!origenCoords && !destinoCoords && !driverCoords) {
      map.flyTo({
        center: [center.lng, center.lat],
        zoom: 13.8,
        pitch: 60,
        bearing: 16,
        duration: 800,
      });
    }
  }, [center.lat, center.lng, origenCoords, destinoCoords, driverCoords]);

  // Animación en vivo del autito con flecha azul (GPS real del chofer o recorrido sobre RN 40 San José)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (carAnimFrameRef.current !== null) {
      cancelAnimationFrame(carAnimFrameRef.current);
      carAnimFrameRef.current = null;
    }

    const ensureCarMarker = (initialPos: Coords, initialHeading: number) => {
      if (!driverMarkerRef.current) {
        driverMarkerRef.current = new Marker({
          element: createCarWithBlueArrowElement(),
          anchor: 'center',
          rotationAlignment: 'map',
          pitchAlignment: 'map',
          rotation: initialHeading,
        })
          .setLngLat([initialPos.lng, initialPos.lat])
          .addTo(map);
        currentCarPosRef.current = initialPos;
        currentCarHeadingRef.current = initialHeading;
      }
      return driverMarkerRef.current;
    };

    if (driverCoords) {
      const prevPos = currentCarPosRef.current || driverCoords;
      const prevHeading = currentCarHeadingRef.current || 0;
      const computedHeading =
        Math.abs(driverCoords.lat - prevPos.lat) > 0.00002 ||
        Math.abs(driverCoords.lng - prevPos.lng) > 0.00002
          ? computeBearingDeg(prevPos, driverCoords)
          : prevHeading;
      const targetHeading = driverHeading > 0 ? driverHeading : computedHeading;

      const marker = ensureCarMarker(prevPos, targetHeading);
      let startTime: number | null = null;
      const duration = 650;

      const step = (now: number) => {
        if (startTime === null) startTime = now;
        const t = Math.max(0, Math.min(1, (now - startTime) / duration));
        const eased = 1 - Math.pow(1 - t, 3);
        const lat = prevPos.lat + (driverCoords.lat - prevPos.lat) * eased;
        const lng = prevPos.lng + (driverCoords.lng - prevPos.lng) * eased;
        const heading = lerpAngleDeg(prevHeading, targetHeading, eased);

        marker.setLngLat([lng, lat]);
        marker.setRotation(heading);
        currentCarPosRef.current = { lat, lng };
        currentCarHeadingRef.current = heading;

        if (t < 1) {
          carAnimFrameRef.current = requestAnimationFrame(step);
        }
      };

      carAnimFrameRef.current = requestAnimationFrame(step);
      return;
    }

    if (showRuta40CarPreview) {
      const initialPts =
        ruta40SanJoseRef.current.length >= 2
          ? ruta40SanJoseRef.current
          : RUTA_40_SAN_JOSE_TRAMO;
      const startPt: Coords = {
        lat: initialPts[0][0],
        lng: initialPts[0][1],
      };
      const marker = ensureCarMarker(startPt, 18);
      const cycleDurationMs = 26000;
      let originTime: number | null = null;

      const animateRuta40 = (now: number) => {
        if (originTime === null) originTime = now;
        const pts =
          ruta40SanJoseRef.current.length >= 2
            ? ruta40SanJoseRef.current
            : RUTA_40_SAN_JOSE_TRAMO;

        if (pts.length >= 2) {
          const elapsed = Math.max(0, now - originTime);
          const phase = (elapsed % cycleDurationMs) / cycleDurationMs;
          // Ida y vuelta suave sobre Ruta Nacional 40 por San José
          const progress = Math.max(
            0,
            Math.min(1, phase < 0.5 ? phase * 2 : (1 - phase) * 2)
          );
          const maxIdx = pts.length - 1;
          const exactIdx = progress * maxIdx;
          const idx = Math.max(0, Math.min(maxIdx - 1, Math.floor(exactIdx)));
          const localT = Math.max(0, Math.min(1, exactIdx - idx));

          const rawA = pts[idx];
          const rawB = pts[idx + 1];
          if (rawA && rawB) {
            const pA: Coords = { lat: rawA[0], lng: rawA[1] };
            const pB: Coords = { lat: rawB[0], lng: rawB[1] };

            const lat = pA.lat + (pB.lat - pA.lat) * localT;
            const lng = pA.lng + (pB.lng - pA.lng) * localT;
            const heading =
              phase < 0.5 ? computeBearingDeg(pA, pB) : computeBearingDeg(pB, pA);

            marker.setLngLat([lng, lat]);
            marker.setRotation(heading);
            currentCarPosRef.current = { lat, lng };
            currentCarHeadingRef.current = heading;
          }
        }

        carAnimFrameRef.current = requestAnimationFrame(animateRuta40);
      };

      carAnimFrameRef.current = requestAnimationFrame(animateRuta40);
      return () => {
        if (carAnimFrameRef.current !== null) {
          cancelAnimationFrame(carAnimFrameRef.current);
          carAnimFrameRef.current = null;
        }
      };
    }

    if (driverMarkerRef.current) {
      driverMarkerRef.current.remove();
      driverMarkerRef.current = null;
      currentCarPosRef.current = null;
    }
  }, [driverCoords, driverHeading, showRuta40CarPreview]);

  // Actualizar marcadores O/D, ruta OSRM y encuadre manteniendo pitch 60
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (origenCoords) {
      if (!origenMarkerRef.current) {
        origenMarkerRef.current = new Marker({
          element: createPinElement('O', '#047857', 'Origen'),
          anchor: 'center',
        })
          .setLngLat([origenCoords.lng, origenCoords.lat])
          .addTo(map);
      } else {
        origenMarkerRef.current.setLngLat([origenCoords.lng, origenCoords.lat]);
      }
    } else if (origenMarkerRef.current) {
      origenMarkerRef.current.remove();
      origenMarkerRef.current = null;
    }

    if (destinoCoords) {
      if (!destinoMarkerRef.current) {
        destinoMarkerRef.current = new Marker({
          element: createPinElement('D', '#0f172a', 'Destino'),
          anchor: 'center',
        })
          .setLngLat([destinoCoords.lng, destinoCoords.lat])
          .addTo(map);
      } else {
        destinoMarkerRef.current.setLngLat([destinoCoords.lng, destinoCoords.lat]);
      }
    } else if (destinoMarkerRef.current) {
      destinoMarkerRef.current.remove();
      destinoMarkerRef.current = null;
    }

    if (styleLoadedRef.current) {
      const source = map.getSource('route-source') as GeoJSONSource | undefined;
      if (source) {
        source.setData(
          routeCoordinates.length > 1
            ? {
                type: 'FeatureCollection',
                features: [
                  {
                    type: 'Feature',
                    geometry: {
                      type: 'LineString',
                      coordinates: routeCoordinates.map(([lat, lng]) => [lng, lat]),
                    },
                    properties: {},
                  },
                ],
              }
            : EMPTY_ROUTE_GEOJSON
        );
      }
    }

    const lngLatPoints: [number, number][] = [];
    if (origenCoords) lngLatPoints.push([origenCoords.lng, origenCoords.lat]);
    if (destinoCoords) lngLatPoints.push([destinoCoords.lng, destinoCoords.lat]);
    if (driverCoords) lngLatPoints.push([driverCoords.lng, driverCoords.lat]);

    if (routeCoordinates.length > 1) {
      const bounds = new LngLatBounds();
      for (const [lat, lng] of routeCoordinates) {
        bounds.extend([lng, lat]);
      }
      if (driverCoords) {
        bounds.extend([driverCoords.lng, driverCoords.lat]);
      }
      map.fitBounds(bounds, {
        padding: 48,
        maxZoom: 15.5,
        pitch: 60,
        duration: 700,
      });
    } else if (lngLatPoints.length >= 2) {
      const bounds = new LngLatBounds();
      for (const pt of lngLatPoints) {
        bounds.extend(pt);
      }
      map.fitBounds(bounds, {
        padding: 48,
        maxZoom: 15.5,
        pitch: 60,
        duration: 700,
      });
    } else if (lngLatPoints.length === 1) {
      map.easeTo({
        center: lngLatPoints[0],
        pitch: 60,
        duration: 500,
      });
    }
  }, [origenCoords, destinoCoords, driverCoords, routeCoordinates]);

  return (
    <div
      ref={containerRef}
      className={`${className} rounded-lg overflow-hidden border border-slate-200 bg-slate-900 relative z-0`}
    />
  );
}
