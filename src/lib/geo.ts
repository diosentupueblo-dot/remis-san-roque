import type { Coords, TarifasConfig } from '../types/viaje';

// San José, Departamento Santa María, Catamarca, Argentina (sobre Ruta Nacional 40)
export const SAN_JOSE_COORDS: Coords = {
  lat: -26.7889,
  lng: -66.0686,
};

// Cabecera Santa María, Catamarca, Argentina
export const SANTA_MARIA_COORDS: Coords = {
  lat: -26.6957,
  lng: -66.0468,
};

// Bounding box del Departamento Santa María ([west, south], [east, north])
export const DEPARTAMENTO_SANTA_MARIA_BOUNDS: [[number, number], [number, number]] = [
  [-66.35, -26.98],
  [-65.85, -26.48],
];

export interface LocalidadSantaMaria {
  id: string;
  nombre: string;
  lat: number;
  lng: number;
  kmReferencia: number;
  destacada: boolean;
  esGrande: boolean;
  variacionKm: string;
}

export const LOCALIDADES_SANTA_MARIA: LocalidadSantaMaria[] = [
  {
    id: 'san-jose',
    nombre: 'San José',
    lat: -26.7889,
    lng: -66.0686,
    kmReferencia: 2,
    destacada: true,
    esGrande: false,
    variacionKm: '1-2 km',
  },
  {
    id: 'san-jose-norte',
    nombre: 'San José Norte',
    lat: -26.7745,
    lng: -66.0635,
    kmReferencia: 2.6,
    destacada: true,
    esGrande: false,
    variacionKm: '1-2 km',
  },
  {
    id: 'santa-maria',
    nombre: 'Santa María',
    lat: -26.6957,
    lng: -66.0468,
    kmReferencia: 15.5,
    destacada: true,
    esGrande: true,
    variacionKm: '2-3 km',
  },
  {
    id: 'casa-de-piedra',
    nombre: 'Casa de Piedra',
    lat: -26.8285,
    lng: -66.085,
    kmReferencia: 5.2,
    destacada: true,
    esGrande: false,
    variacionKm: '1-2 km',
  },
  {
    id: 'famatanca',
    nombre: 'Famatanca',
    lat: -26.6805,
    lng: -66.041,
    kmReferencia: 14.5,
    destacada: true,
    esGrande: true,
    variacionKm: '2-3 km',
  },
  {
    id: 'loro-huasi',
    nombre: 'Loro Huasi',
    lat: -26.7372,
    lng: -66.0592,
    kmReferencia: 6.5,
    destacada: true,
    esGrande: false,
    variacionKm: '1-2 km',
  },
  {
    id: 'la-loma',
    nombre: 'La Loma',
    lat: -26.7607,
    lng: -66.0571,
    kmReferencia: 3.6,
    destacada: true,
    esGrande: false,
    variacionKm: '1-2 km',
  },
  {
    id: 'la-soledad',
    nombre: 'La Soledad',
    lat: -26.7082,
    lng: -66.0574,
    kmReferencia: 10.3,
    destacada: true,
    esGrande: false,
    variacionKm: '1-2 km',
  },
  {
    id: 'entre-rios',
    nombre: 'Entre Ríos',
    lat: -26.8349,
    lng: -66.0333,
    kmReferencia: 7.5,
    destacada: false,
    esGrande: false,
    variacionKm: '1-2 km',
  },
  {
    id: 'san-jose-sur',
    nombre: 'San José Sur',
    lat: -26.8015,
    lng: -66.0725,
    kmReferencia: 2.5,
    destacada: false,
    esGrande: false,
    variacionKm: '1-2 km',
  },
  {
    id: 'chanar-punco',
    nombre: 'Chañar Punco',
    lat: -26.7578,
    lng: -66.0575,
    kmReferencia: 4.5,
    destacada: false,
    esGrande: false,
    variacionKm: '1-2 km',
  },
  {
    id: 'palo-seco',
    nombre: 'Palo Seco',
    lat: -26.7219,
    lng: -66.0511,
    kmReferencia: 8.5,
    destacada: false,
    esGrande: false,
    variacionKm: '1-2 km',
  },
  {
    id: 'andalhuala',
    nombre: 'Andalhuala',
    lat: -26.8669,
    lng: -65.9869,
    kmReferencia: 14.5,
    destacada: false,
    esGrande: true,
    variacionKm: '2-3 km',
  },
  {
    id: 'lampacito',
    nombre: 'Lampacito',
    lat: -26.6625,
    lng: -66.0389,
    kmReferencia: 17,
    destacada: false,
    esGrande: false,
    variacionKm: '2-3 km',
  },
  {
    id: 'las-mojarras',
    nombre: 'Las Mojarras',
    lat: -26.6272,
    lng: -66.0564,
    kmReferencia: 21,
    destacada: false,
    esGrande: false,
    variacionKm: '2-3 km',
  },
  {
    id: 'fuerte-quemado',
    nombre: 'Fuerte Quemado',
    lat: -26.5269,
    lng: -66.0511,
    kmReferencia: 31,
    destacada: false,
    esGrande: true,
    variacionKm: '2-3 km',
  },
  {
    id: 'punta-de-balasto',
    nombre: 'Punta de Balasto',
    lat: -26.9686,
    lng: -66.1536,
    kmReferencia: 23.5,
    destacada: false,
    esGrande: true,
    variacionKm: '2-3 km',
  },
];

export interface BarrioSantaMaria {
  id: string;
  nombre: string;
  lat: number;
  lng: number;
  kmDesdeSanJose: number;
  esCentro?: boolean;
}

export const BARRIOS_SANTA_MARIA: BarrioSantaMaria[] = [
  { id: 'centro-casco-centrico', nombre: 'Centro / Casco Céntrico', lat: -26.6957, lng: -66.0468, kmDesdeSanJose: 15.5, esCentro: true },
  { id: 'barrio-9-de-julio', nombre: 'Barrio 9 de Julio', lat: -26.6928, lng: -66.0432, kmDesdeSanJose: 16.0 },
  { id: 'barrio-17-de-agosto', nombre: 'Barrio 17 de Agosto', lat: -26.6994, lng: -66.0508, kmDesdeSanJose: 15.0 },
  { id: 'barrio-20-de-junio', nombre: 'Barrio 20 de Junio', lat: -26.6915, lng: -66.0496, kmDesdeSanJose: 16.2 },
  { id: 'barrio-25-de-agosto', nombre: 'Barrio 25 de Agosto', lat: -26.7012, lng: -66.0445, kmDesdeSanJose: 15.2 },
  { id: 'barrio-100-viviendas', nombre: 'Barrio 100 Viviendas', lat: -26.6885, lng: -66.0522, kmDesdeSanJose: 16.8 },
  { id: 'barrio-chacarita', nombre: 'Barrio Chacarita', lat: -26.7008, lng: -66.0524, kmDesdeSanJose: 15.0 },
  { id: 'barrio-doctor-fernandez', nombre: 'Barrio Doctor Fernández', lat: -26.6936, lng: -66.0525, kmDesdeSanJose: 16.0 },
  { id: 'barrio-el-mirador', nombre: 'Barrio El Mirador', lat: -26.6878, lng: -66.0412, kmDesdeSanJose: 16.8 },
  { id: 'barrio-el-recreo', nombre: 'Barrio El Recreo', lat: -26.6896, lng: -66.0458, kmDesdeSanJose: 16.4 },
  { id: 'barrio-jardin', nombre: 'Barrio Jardín', lat: -26.6982, lng: -66.0418, kmDesdeSanJose: 15.8 },
  { id: 'barrio-la-ribera', nombre: 'Barrio La Ribera', lat: -26.6974, lng: -66.0562, kmDesdeSanJose: 15.8 },
  { id: 'barrio-la-soledad', nombre: 'Barrio La Soledad', lat: -26.7082, lng: -66.0574, kmDesdeSanJose: 13.8 },
  { id: 'barrio-las-rosas', nombre: 'Barrio Las Rosas', lat: -26.6902, lng: -66.0402, kmDesdeSanJose: 16.6 },
  { id: 'barrio-los-algarrobos', nombre: 'Barrio Los Algarrobos', lat: -26.6865, lng: -66.0484, kmDesdeSanJose: 17.0 },
  { id: 'barrio-los-sauces', nombre: 'Barrio Los Sauces', lat: -26.7024, lng: -66.0548, kmDesdeSanJose: 14.8 },
  { id: 'barrio-san-agustin', nombre: 'Barrio San Agustín', lat: -26.6945, lng: -66.0405, kmDesdeSanJose: 16.1 },
  { id: 'barrio-san-expedito', nombre: 'Barrio San Expedito', lat: -26.6872, lng: -66.0538, kmDesdeSanJose: 17.1 },
  { id: 'barrio-san-francisco', nombre: 'Barrio San Francisco (ex 30 Viviendas)', lat: -26.6998, lng: -66.0482, kmDesdeSanJose: 15.3 },
  { id: 'barrio-santa-rosa', nombre: 'Barrio Santa Rosa', lat: -26.6922, lng: -66.0472, kmDesdeSanJose: 16.0 },
  { id: 'barrio-vicente-saadi', nombre: 'Barrio Vicente Saadi', lat: -26.6968, lng: -66.0432, kmDesdeSanJose: 15.7 },
  { id: 'barrio-virgen-de-guadalupe', nombre: 'Barrio Virgen de Guadalupe', lat: -26.7038, lng: -66.0492, kmDesdeSanJose: 14.9 },
];

// Traza base de la Ruta Nacional 40 por San José y el Valle de Santa María ([lat, lng])
export const RUTA_40_FALLBACK_COORDS: [number, number][] = [
  [-26.9686, -66.1536], // Punta de Balasto
  [-26.885, -66.1105],
  [-26.8285, -66.085], // Casa de Piedra
  [-26.809, -66.0762],
  [-26.8015, -66.0725], // San José Sur (RN 40)
  [-26.7889, -66.0686], // San José Centro (RN 40)
  [-26.7745, -66.0635], // San José Norte (RN 40)
  [-26.7578, -66.0575], // Chañar Punco
  [-26.7372, -66.0592], // Loro Huasi
  [-26.7219, -66.0511], // Palo Seco
  [-26.6957, -66.0468], // Santa María
  [-26.6805, -66.041], // Famatanca
  [-26.6625, -66.0389], // Lampacito
  [-26.6272, -66.0564], // Las Mojarras
  [-26.5269, -66.0511], // Fuerte Quemado
];

// Tramo local de Ruta 40 en San José para patrullaje/vista previa en vivo ([lat, lng])
export const RUTA_40_SAN_JOSE_TRAMO: [number, number][] = [
  [-26.8145, -66.0785],
  [-26.8045, -66.0742],
  [-26.7965, -66.071],
  [-26.7889, -66.0686],
  [-26.7815, -66.0662],
  [-26.7725, -66.0631],
  [-26.762, -66.0592],
];

export interface NominatimSuggestion {
  displayName: string;
  shortLabel: string;
  lat: number;
  lng: number;
}

// Directorio local disponible incluso sin conexión / con poca señal
const LOCAL_LUGARES_DIRECTORIO: NominatimSuggestion[] = [
  {
    shortLabel: 'Ruta Nacional 40, San José',
    displayName: 'Ruta Nacional 40, San José, Departamento Santa María, Catamarca',
    lat: -26.7889,
    lng: -66.0686,
  },
  {
    shortLabel: 'Plaza Principal de San José',
    displayName: 'Plaza San José, San José, Santa María, Catamarca',
    lat: -26.7896,
    lng: -66.0694,
  },
  {
    shortLabel: 'San José Norte (RN 40)',
    displayName: 'San José Norte, Ruta 40, San José, Catamarca',
    lat: -26.7745,
    lng: -66.0635,
  },
  {
    shortLabel: 'San José Sur (RN 40)',
    displayName: 'San José Sur, Ruta 40, San José, Catamarca',
    lat: -26.8015,
    lng: -66.0725,
  },
  {
    shortLabel: 'Entre Ríos',
    displayName: 'Entre Ríos, San José, Departamento Santa María, Catamarca',
    lat: -26.8349,
    lng: -66.0333,
  },
  {
    shortLabel: 'Casa de Piedra (RN 40)',
    displayName: 'Casa de Piedra, San José, Catamarca',
    lat: -26.8285,
    lng: -66.085,
  },
  {
    shortLabel: 'Famatanca',
    displayName: 'Famatanca, Departamento Santa María, Catamarca',
    lat: -26.6805,
    lng: -66.041,
  },
  {
    shortLabel: 'La Loma',
    displayName: 'La Loma, San José, Departamento Santa María, Catamarca',
    lat: -26.7607,
    lng: -66.0571,
  },
  {
    shortLabel: 'La Soledad',
    displayName: 'La Soledad, Departamento Santa María, Catamarca',
    lat: -26.7082,
    lng: -66.0574,
  },
  {
    shortLabel: 'Chañar Punco (RN 40)',
    displayName: 'Chañar Punco, Departamento Santa María, Catamarca',
    lat: -26.7578,
    lng: -66.0575,
  },
  {
    shortLabel: 'Loro Huasi (RN 40)',
    displayName: 'Loro Huasi, Departamento Santa María, Catamarca',
    lat: -26.7372,
    lng: -66.0592,
  },
  {
    shortLabel: 'Palo Seco',
    displayName: 'Palo Seco, Departamento Santa María, Catamarca',
    lat: -26.7219,
    lng: -66.0511,
  },
  {
    shortLabel: 'Santa María Centro',
    displayName: 'Plaza Manuel Belgrano, Santa María, Catamarca',
    lat: -26.6957,
    lng: -66.0468,
  },
  {
    shortLabel: 'Terminal de Santa María',
    displayName: 'Terminal de Ómnibus, Santa María, Catamarca',
    lat: -26.6986,
    lng: -66.0498,
  },
  {
    shortLabel: 'Andalhuala',
    displayName: 'Andalhuala, San José, Departamento Santa María, Catamarca',
    lat: -26.8669,
    lng: -65.9869,
  },
  {
    shortLabel: 'Fuerte Quemado (RN 40)',
    displayName: 'Fuerte Quemado, Departamento Santa María, Catamarca',
    lat: -26.5269,
    lng: -66.0511,
  },
  {
    shortLabel: 'Punta de Balasto (RN 40)',
    displayName: 'Punta de Balasto, Departamento Santa María, Catamarca',
    lat: -26.9686,
    lng: -66.1536,
  },
];

export interface OsrmRouteResult {
  distanceKm: number;
  durationMin: number;
  coordinates: [number, number][]; // [lat, lng]
  isFallback: boolean;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 4500
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export function computeBearingDeg(from: Coords, to: Coords): number {
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const dLng = ((to.lng - from.lng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function calcularPrecioViaje(
  distanciaKm: number,
  tarifas: TarifasConfig
): number {
  const kmValido = Math.max(0, Number(distanciaKm) || 0);
  if (kmValido <= 0) return 0;
  return Math.round(tarifas.bajadaBandera + kmValido * tarifas.precioPorKm);
}

export interface EstimativoLocalidadResult {
  kmEstimados: number;
  estimadoPesos: number;
  titulo: string;
  detalle: string;
}

function formatPesosSimple(valor: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(valor);
}

export function calcularEstimativoLocalidad(
  localidad: LocalidadSantaMaria,
  origenCoords: Coords | null,
  routeKm: number,
  tarifas: TarifasConfig
): EstimativoLocalidadResult {
  const origenCercaDeSanJose =
    !origenCoords || haversineDistanceKm(origenCoords, SAN_JOSE_COORDS) <= 2.8;

  const kmEstimados = origenCercaDeSanJose
    ? Math.max(localidad.kmReferencia, routeKm > 0 ? routeKm : 0)
    : routeKm > 0
      ? routeKm
      : localidad.kmReferencia;

  const kmFinal = Number(Math.max(1.5, kmEstimados).toFixed(1));
  const rawTotal = tarifas.bajadaBandera + kmFinal * tarifas.precioPorKm;
  // Redondeo limpio a múltiplos de $500 para estimativo claro al pasajero
  const estimadoPesos = Math.max(
    tarifas.precioPorKm,
    Math.round(rawTotal / 500) * 500
  );

  const titulo = `Viaje a ${localidad.nombre} - Estimativo ${formatPesosSimple(estimadoPesos)} aprox.`;
  const detalle = localidad.esGrande
    ? `El precio final es según km reales a ${formatPesosSimple(tarifas.precioPorKm)} por km, porque ${localidad.nombre} es grande y puede variar ${localidad.variacionKm}.`
    : `El precio final es según km reales a ${formatPesosSimple(tarifas.precioPorKm)} por km, según punto exacto de subida y bajada (puede variar ${localidad.variacionKm}).`;

  return {
    kmEstimados: kmFinal,
    estimadoPesos,
    titulo,
    detalle,
  };
}

export function haversineDistanceKm(a: Coords, b: Coords): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function formatShortNominatimLabel(item: {
  display_name?: string;
  address?: Record<string, string>;
}): string {
  const addr = item.address;
  if (addr) {
    const road = addr.road || addr.pedestrian || addr.residential || addr.footway || '';
    const house = addr.house_number ? ` ${addr.house_number}` : '';
    const town = addr.city || addr.town || addr.village || addr.municipality || addr.suburb || '';
    if (road && town) {
      return `${road}${house}, ${town}`;
    }
    if (road) {
      return `${road}${house}`;
    }
  }
  const raw = item.display_name || '';
  return raw.split(',').slice(0, 3).join(', ').trim();
}

function searchLocalDirectory(query: string): NominatimSuggestion[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  return LOCAL_LUGARES_DIRECTORIO.filter(
    (item) =>
      item.shortLabel.toLowerCase().includes(q) ||
      item.displayName.toLowerCase().includes(q)
  ).slice(0, 4);
}

export async function searchAddressNominatim(
  query: string,
  biasCoords: Coords = SAN_JOSE_COORDS
): Promise<NominatimSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  const localMatches = searchLocalDirectory(trimmed);
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return localMatches;
  }

  try {
    const viewbox = `${biasCoords.lng - 0.6},${biasCoords.lat + 0.6},${biasCoords.lng + 0.6},${biasCoords.lat - 0.6}`;
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&countrycodes=ar&viewbox=${encodeURIComponent(
      viewbox
    )}&q=${encodeURIComponent(trimmed)}`;

    const response = await fetchWithTimeout(
      url,
      { headers: { Accept: 'application/json' } },
      4000
    );

    if (!response.ok) {
      return localMatches;
    }

    const data = (await response.json()) as Array<{
      display_name?: string;
      lat: string;
      lon: string;
      address?: Record<string, string>;
    }>;

    const remoteMatches = data.map((item) => ({
      displayName: item.display_name || '',
      shortLabel: formatShortNominatimLabel(item) || item.display_name || '',
      lat: Number(item.lat),
      lng: Number(item.lon),
    }));

    const seen = new Set(remoteMatches.map((r) => r.shortLabel.toLowerCase()));
    return [
      ...localMatches.filter((l) => !seen.has(l.shortLabel.toLowerCase())),
      ...remoteMatches,
    ].slice(0, 6);
  } catch {
    return localMatches;
  }
}

export async function geocodeCentroEntreCalles(
  calle1: string,
  calle2: string,
  zona: 'santa_maria' | 'san_jose' = 'santa_maria'
): Promise<Coords> {
  const fallback =
    zona === 'san_jose' ? SAN_JOSE_COORDS : SANTA_MARIA_COORDS;
  const ciudadTexto =
    zona === 'san_jose'
      ? 'San José, Santa María, Catamarca'
      : 'Santa María, Catamarca';

  const c1 = calle1.trim();
  const c2 = calle2.trim();
  if (!c1 && !c2) return fallback;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return fallback;
  }

  const queries = [
    c1 && c2 ? `${c1} y ${c2}, ${ciudadTexto}` : '',
    c1 ? `${c1}, ${ciudadTexto}` : '',
    c2 ? `${c2}, ${ciudadTexto}` : '',
  ].filter(Boolean);

  for (const q of queries) {
    try {
      const results = await searchAddressNominatim(q, fallback);
      const hit = results.find(
        (r) =>
          Number.isFinite(r.lat) &&
          Number.isFinite(r.lng) &&
          haversineDistanceKm(fallback, { lat: r.lat, lng: r.lng }) <= 6
      );
      if (hit) {
        return { lat: hit.lat, lng: hit.lng };
      }
    } catch {
      // Continuar con siguiente consulta o fallback del centro
    }
  }

  return fallback;
}

export async function reverseGeocodeNominatim(coords: Coords): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;
  }
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=${coords.lat}&lon=${coords.lng}`;
    const response = await fetchWithTimeout(
      url,
      { headers: { Accept: 'application/json' } },
      3500
    );
    if (!response.ok) {
      return `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;
    }
    const data = (await response.json()) as {
      display_name?: string;
      address?: Record<string, string>;
    };
    const label = formatShortNominatimLabel(data);
    return label || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;
  } catch {
    return `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;
  }
}

export async function fetchOsrmRoute(
  origin: Coords,
  dest: Coords
): Promise<OsrmRouteResult> {
  if (typeof navigator === 'undefined' || navigator.onLine) {
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${dest.lng},${dest.lat}?overview=full&geometries=geojson`;
      const response = await fetchWithTimeout(url, {}, 4500);
      if (!response.ok) {
        throw new Error('OSRM error');
      }
      const data = (await response.json()) as {
        code?: string;
        routes?: Array<{
          distance: number;
          duration: number;
          geometry?: { coordinates: [number, number][] };
        }>;
      };

      const route = data.routes?.[0];
      if (!route || data.code !== 'Ok') {
        throw new Error('No route found');
      }

      const distanceKm = Math.max(0.1, Number((route.distance / 1000).toFixed(2)));
      const durationMin = Math.max(1, Math.round(route.duration / 60));
      const coordinates: [number, number][] = (
        route.geometry?.coordinates || []
      ).map(([lng, lat]) => [lat, lng]);

      return {
        distanceKm,
        durationMin,
        coordinates:
          coordinates.length > 1
            ? coordinates
            : [
                [origin.lat, origin.lng],
                [dest.lat, dest.lng],
              ],
        isFallback: false,
      };
    } catch {
      // Fallback directo por baja señal o error de red
    }
  }

  const straightKm = haversineDistanceKm(origin, dest);
  const estimatedKm = Math.max(0.2, Number((straightKm * 1.25).toFixed(2)));
  return {
    distanceKm: estimatedKm,
    durationMin: Math.max(1, Math.round((estimatedKm / 30) * 60)),
    coordinates: [
      [origin.lat, origin.lng],
      [dest.lat, dest.lng],
    ],
    isFallback: true,
  };
}

let cachedRuta40: [number, number][] | null = null;

export async function fetchRuta40Geometry(): Promise<{
  full: [number, number][];
  sanJoseSegment: [number, number][];
}> {
  if (cachedRuta40 && cachedRuta40.length > 2) {
    const sanJoseSeg = cachedRuta40.filter(
      ([lat]) => lat <= -26.75 && lat >= -26.82
    );
    return {
      full: cachedRuta40,
      sanJoseSegment:
        sanJoseSeg.length >= 2 ? sanJoseSeg : RUTA_40_SAN_JOSE_TRAMO,
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      full: RUTA_40_FALLBACK_COORDS,
      sanJoseSegment: RUTA_40_SAN_JOSE_TRAMO,
    };
  }

  try {
    // Punta de Balasto -> San José -> Chañar Punco -> Loro Huasi -> Santa María -> Fuerte Quemado
    const waypoints = [
      [-66.1536, -26.9686],
      [-66.0686, -26.7889],
      [-66.0575, -26.7578],
      [-66.0468, -26.6957],
      [-66.0511, -26.5269],
    ]
      .map(([lng, lat]) => `${lng},${lat}`)
      .join(';');

    const url = `https://router.project-osrm.org/route/v1/driving/${waypoints}?overview=full&geometries=geojson`;
    const response = await fetchWithTimeout(url, {}, 4500);
    if (!response.ok) throw new Error('OSRM RN40 error');
    const data = (await response.json()) as {
      code?: string;
      routes?: Array<{ geometry?: { coordinates: [number, number][] } }>;
    };
    const coords = data.routes?.[0]?.geometry?.coordinates;
    if (!coords || coords.length < 4 || data.code !== 'Ok') {
      throw new Error('No RN40 route');
    }
    const latLngCoords: [number, number][] = coords.map(([lng, lat]) => [lat, lng]);
    cachedRuta40 = latLngCoords;
    const sanJoseSeg = latLngCoords.filter(
      ([lat]) => lat <= -26.755 && lat >= -26.82
    );
    return {
      full: latLngCoords,
      sanJoseSegment:
        sanJoseSeg.length >= 2 ? sanJoseSeg : RUTA_40_SAN_JOSE_TRAMO,
    };
  } catch {
    return {
      full: RUTA_40_FALLBACK_COORDS,
      sanJoseSegment: RUTA_40_SAN_JOSE_TRAMO,
    };
  }
}

export function buildGoogleMapsDirectionsUrl(
  origin: Coords | null | undefined,
  dest: Coords | null | undefined,
  originText: string,
  destText: string
): string {
  const destParam = dest
    ? `${dest.lat},${dest.lng}`
    : encodeURIComponent(destText);
  const originParam = origin
    ? `&origin=${origin.lat},${origin.lng}`
    : originText
      ? `&origin=${encodeURIComponent(originText)}`
      : '';
  return `https://www.google.com/maps/dir/?api=1&destination=${destParam}${originParam}&travelmode=driving`;
}

export function buildWazeDirectionsUrl(
  dest: Coords | null | undefined,
  destText: string
): string {
  if (dest) {
    return `https://waze.com/ul?ll=${dest.lat},${dest.lng}&navigate=yes`;
  }
  return `https://waze.com/ul?q=${encodeURIComponent(destText)}&navigate=yes`;
}
