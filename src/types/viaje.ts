import type { Timestamp } from 'firebase/firestore';

export type EstadoViaje = 'Pendiente' | 'En camino' | 'Finalizado' | 'Cancelado';

export const ESTADOS_VIAJE: EstadoViaje[] = ['Pendiente', 'En camino', 'Finalizado', 'Cancelado'];

export type MetodoPago = 'Efectivo' | 'Mercado Pago';

export const METODOS_PAGO: readonly MetodoPago[] = ['Efectivo', 'Mercado Pago'];

export interface Coords {
  lat: number;
  lng: number;
}

export type AdicionalMonto = 0 | 1000 | 2000 | 3000;

export const ADICIONALES_OPCIONES: readonly (1000 | 2000 | 3000)[] = [1000, 2000, 3000];

export type TipoViaje = 'especial' | 'boleto_unico';
export type BoletoUnicoSentido = 'sj_a_sm' | 'sm_a_sj';
export type ZonaChofer = 'san_jose' | 'santa_maria';

export const BOLETO_UNICO_PRECIO_BASE = 2500;
export const COMISION_POR_KM_DUENO = 70;
export const PAGO_CHOFER_POR_KM = 900;

export function normalizeZonaChofer(val: unknown): ZonaChofer {
  return val === 'santa_maria' ? 'santa_maria' : 'san_jose';
}

export function normalizeTipoViaje(val: unknown): TipoViaje {
  return val === 'boleto_unico' ? 'boleto_unico' : 'especial';
}

export function normalizePasajeros(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.min(6, Math.round(num));
}

export interface Viaje {
  id: string;
  clienteUid: string;
  choferUid: string;
  nombre: string;
  telefono: string;
  origen: string;
  destino: string;
  origenCoords?: Coords | null;
  destinoCoords?: Coords | null;
  choferCoords?: Coords | null;
  choferHeading?: number;
  choferTelefono?: string;
  choferAuto?: string;
  choferFoto?: string;
  notas: string;
  estado: EstadoViaje;
  movil: string;
  valor: number;
  monto_base: number;
  adicional_monto: AdicionalMonto;
  monto_total: number;
  distanciaKm: number;
  kilometros_recorridos: number;
  metodo_pago: MetodoPago;
  radio_busqueda_km: number;
  tipoViaje?: TipoViaje;
  pasajeros?: number;
  boletoUnicoSentido?: BoletoUnicoSentido;
  dePasada?: boolean;
  creadoEn: Timestamp | null;
  actualizadoEn: Timestamp | null;
}

export function normalizeMetodoPago(val: unknown): MetodoPago {
  return val === 'Mercado Pago' ? 'Mercado Pago' : 'Efectivo';
}

export function resolveViajeKilometros(data: Record<string, unknown>): number {
  const raw = Number(data.kilometros_recorridos ?? data.distanciaKm ?? 0);
  if (!Number.isFinite(raw) || raw < 0) return 0;
  return Number(raw.toFixed(2));
}

export function normalizeAdicionalMonto(val: unknown): AdicionalMonto {
  const num = Number(val);
  if (num === 1000 || num === 2000 || num === 3000) return num;
  return 0;
}

export function resolveViajeMontos(data: Record<string, unknown>): {
  valor: number;
  monto_base: number;
  adicional_monto: AdicionalMonto;
  monto_total: number;
} {
  const adicional_monto = normalizeAdicionalMonto(data.adicional_monto);
  const rawTotal = Number(data.monto_total ?? data.valor ?? 0);
  const monto_total = Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : 0;
  const rawBase =
    data.monto_base !== undefined && data.monto_base !== null
      ? Number(data.monto_base)
      : Math.max(0, monto_total - adicional_monto);
  const monto_base = Number.isFinite(rawBase) && rawBase >= 0 ? rawBase : 0;
  return {
    valor: monto_total,
    monto_base,
    adicional_monto,
    monto_total,
  };
}

export function resolveViajeTracking(data: Record<string, unknown>): {
  metodo_pago: MetodoPago;
  radio_busqueda_km: number;
  choferCoords: Coords | null;
  choferHeading: number;
  choferTelefono: string;
  choferAuto: string;
  choferFoto: string;
} {
  const rawRadio = Number(data.radio_busqueda_km ?? 2);
  const radio_busqueda_km =
    Number.isFinite(rawRadio) && rawRadio >= 1 ? rawRadio : 2;
  const rawCoords = data.choferCoords as Coords | null | undefined;
  const choferCoords =
    rawCoords &&
    typeof rawCoords.lat === 'number' &&
    typeof rawCoords.lng === 'number'
      ? { lat: rawCoords.lat, lng: rawCoords.lng }
      : null;
  const rawHeading = Number(data.choferHeading ?? 0);
  const choferHeading =
    Number.isFinite(rawHeading) && rawHeading >= 0 && rawHeading <= 360
      ? rawHeading
      : 0;
  return {
    metodo_pago: normalizeMetodoPago(data.metodo_pago),
    radio_busqueda_km,
    choferCoords,
    choferHeading,
    choferTelefono: String(data.choferTelefono ?? ''),
    choferAuto: String(data.choferAuto ?? ''),
    choferFoto: String(data.choferFoto ?? ''),
  };
}

export const VIAJE_CONSTRAINTS = {
  nombre: { minLength: 2, maxLength: 80 },
  telefono: { minLength: 0, maxLength: 30, pattern: /^$|^[0-9+\-\s()]{6,30}$/ },
  origen: { minLength: 3, maxLength: 160 },
  destino: { minLength: 3, maxLength: 160 },
  notas: { maxLength: 300 },
  movil: { maxLength: 80 },
  valor: { min: 0, max: 10000000 },
  distanciaKm: { min: 0, max: 5000 },
} as const;

export type EstadoChofer = 'pendiente' | 'aprobado' | 'pausado' | 'rechazado';

export interface Chofer {
  id: string;
  uid: string;
  email: string;
  nombreCompleto: string;
  telefono: string;
  whatsapp: string;
  dni: string;
  licencia: string;
  modeloVehiculo: string;
  patente: string;
  fotoData: string;
  disponible: boolean;
  zona?: ZonaChofer;
  rol: 'chofer';
  estado: EstadoChofer;
  creadoEn: Timestamp | null;
  actualizadoEn: Timestamp | null;
}

export const CHOFER_CONSTRAINTS = {
  nombreCompleto: { minLength: 2, maxLength: 80 },
  telefono: { minLength: 6, maxLength: 30, pattern: /^[0-9+\-\s()]{6,30}$/ },
  whatsapp: { minLength: 6, maxLength: 30, pattern: /^[0-9+\-\s()]{6,30}$/ },
  dni: { minLength: 6, maxLength: 15, pattern: /^[0-9.\-\s]{6,15}$/ },
  licencia: { minLength: 4, maxLength: 40 },
  modeloVehiculo: { minLength: 2, maxLength: 60 },
  patente: { minLength: 5, maxLength: 15, pattern: /^[a-zA-Z0-9\-\s]{5,15}$/ },
  fotoData: { maxLength: 90000, pattern: /^$|^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/ },
} as const;

export interface MensajeChat {
  id: string;
  viajeId: string;
  clienteUid: string;
  choferUid: string;
  remitenteUid: string;
  remitenteRol: 'cliente' | 'chofer';
  remitenteNombre: string;
  texto: string;
  creadoEn: Timestamp | null;
}

export const CHAT_CONSTRAINTS = {
  remitenteNombre: { minLength: 1, maxLength: 80 },
  texto: { minLength: 1, maxLength: 500 },
} as const;

export interface TarifasConfig {
  bajadaBandera: number;
  precioPorKm: number;
  comisionPorcentaje: number;
}

export const DEFAULT_TARIFAS: TarifasConfig = {
  bajadaBandera: 0,
  precioPorKm: 970,
  comisionPorcentaje: 15,
};

export const TARIFAS_CONSTRAINTS = {
  min: 0,
  max: 1000000,
  comisionMin: 0,
  comisionMax: 100,
} as const;

export function formatPrecioARS(valor: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(valor);
}

export function formatFechaHora(timestamp: Timestamp | null): string {
  if (!timestamp) return 'Recién';
  const date = timestamp.toDate();
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
