import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Calculator,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eraser,
  Lock,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  commitWithLowSignalGrace,
  db,
  handleFirestoreError,
  isOperatorUser,
  OperationType,
  signInWithGoogle,
} from '../firebase';
import { buildChoferApprovalWhatsAppUrl } from '../lib/whatsapp';
import {
  COMISION_POR_KM_DUENO,
  DEFAULT_TARIFAS,
  ESTADOS_VIAJE,
  formatFechaHora,
  formatPrecioARS,
  normalizeZonaChofer,
  PAGO_CHOFER_POR_KM,
  resolveViajeKilometros,
  resolveViajeMontos,
  resolveViajeTracking,
  TARIFAS_CONSTRAINTS,
  VIAJE_CONSTRAINTS,
  type Chofer,
  type Coords,
  type EstadoChofer,
  type EstadoViaje,
  type TarifasConfig,
  type Viaje,
} from '../types/viaje';
import { EstadoBadge } from './EstadoBadge';
import { ResumenMensualPanel } from './ResumenMensualPanel';

interface PanelCentralTabProps {
  user: User | null;
  authReady: boolean;
}

type CentralMainTab = 'hoy' | 'resumen';
type FiltroHoy = 'Todos' | 'Pendiente' | 'En camino' | 'Cancelado';

interface DraftEdits {
  movil: string;
  choferUid: string;
  distanciaKm: string;
  valor: string;
}

const MOVIL_PRESETS = ['Móvil 01', 'Móvil 04', 'Móvil 08', 'Móvil 12'];
const HIDDEN_CANCELADOS_STORAGE_KEY = 'remis_san_roque_hidden_cancelados_v1';

const FILTROS_HOY: Array<{ value: FiltroHoy; label: string }> = [
  { value: 'Todos', label: 'Todos' },
  { value: 'Pendiente', label: 'Pendientes' },
  { value: 'En camino', label: 'En Camino' },
  { value: 'Cancelado', label: 'Cancelados' },
];

function readHiddenCancelados(): string[] {
  try {
    const raw = window.localStorage.getItem(HIDDEN_CANCELADOS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

function isSameLocalDay(
  timestamp: Viaje['creadoEn'],
  reference: Date
): boolean {
  if (!timestamp) return true;
  const d = timestamp.toDate();
  return (
    d.getFullYear() === reference.getFullYear() &&
    d.getMonth() === reference.getMonth() &&
    d.getDate() === reference.getDate()
  );
}

function formatHoraCorta(timestamp: Viaje['creadoEn']): string {
  if (!timestamp) return 'Recién';
  return new Intl.DateTimeFormat('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(timestamp.toDate());
}

export function PanelCentralTab({ user, authReady }: PanelCentralTabProps) {
  const [mainTab, setMainTab] = useState<CentralMainTab>('hoy');
  const [showChoferesDrawer, setShowChoferesDrawer] = useState(false);
  const [showTarifasStrip, setShowTarifasStrip] = useState(false);

  const [viajes, setViajes] = useState<Viaje[]>([]);
  const [choferes, setChoferes] = useState<Chofer[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingChoferes, setLoadingChoferes] = useState(false);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);

  const [filtroHoy, setFiltroHoy] = useState<FiltroHoy>('Todos');
  const [busqueda, setBusqueda] = useState('');
  const [expandedViajeId, setExpandedViajeId] = useState<string | null>(null);
  const [hiddenCanceladosIds, setHiddenCanceladosIds] = useState<string[]>(
    readHiddenCancelados
  );
  const [cleanFeedback, setCleanFeedback] = useState<string | null>(null);

  // Configuración de tarifas y comisión desde Firestore (configuracion/tarifas)
  const [tarifasVigentes, setTarifasVigentes] =
    useState<TarifasConfig>(DEFAULT_TARIFAS);
  const [bajadaBandera, setBajadaBandera] = useState<number>(
    DEFAULT_TARIFAS.bajadaBandera
  );
  const [precioPorKm, setPrecioPorKm] = useState<number>(
    DEFAULT_TARIFAS.precioPorKm
  );
  const [comisionPorcentaje, setComisionPorcentaje] = useState<number>(
    DEFAULT_TARIFAS.comisionPorcentaje
  );
  const [savingTarifas, setSavingTarifas] = useState(false);
  const [tarifasGuardadasFeedback, setTarifasGuardadasFeedback] =
    useState(false);

  // Borradores locales por viajeId para móvil y valor
  const [drafts, setDrafts] = useState<Record<string, DraftEdits>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedFeedbackId, setSavedFeedbackId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [updatingChoferId, setUpdatingChoferId] = useState<string | null>(null);
  const [choferStatusFeedback, setChoferStatusFeedback] = useState<
    string | null
  >(null);
  const [authSwitchError, setAuthSwitchError] = useState<string | null>(null);

  if (firestoreError) {
    throw firestoreError;
  }

  const isOperator = isOperatorUser(user);

  // Escuchar todos los viajes en tiempo real
  useEffect(() => {
    if (!authReady || !isOperator) {
      setViajes([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const viajesQuery = query(
      collection(db, 'viajes'),
      orderBy('creadoEn', 'desc')
    );

    const unsubscribe = onSnapshot(
      viajesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        const list: Viaje[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          const montos = resolveViajeMontos(data);
          const km = resolveViajeKilometros(data);
          const tracking = resolveViajeTracking(data);
          return {
            id: docSnap.id,
            clienteUid: String(data.clienteUid ?? ''),
            choferUid: String(data.choferUid ?? ''),
            nombre: String(data.nombre ?? ''),
            telefono: String(data.telefono ?? ''),
            origen: String(data.origen ?? ''),
            destino: String(data.destino ?? ''),
            origenCoords: (data.origenCoords as Coords | null) ?? null,
            destinoCoords: (data.destinoCoords as Coords | null) ?? null,
            choferCoords: tracking.choferCoords,
            choferHeading: tracking.choferHeading,
            choferTelefono: tracking.choferTelefono,
            choferAuto: tracking.choferAuto,
            choferFoto: tracking.choferFoto,
            notas: String(data.notas ?? ''),
            estado: (data.estado as EstadoViaje) || 'Pendiente',
            movil: String(data.movil ?? ''),
            valor: montos.valor,
            monto_base: montos.monto_base,
            adicional_monto: montos.adicional_monto,
            monto_total: montos.monto_total,
            distanciaKm: km,
            kilometros_recorridos: km,
            metodo_pago: tracking.metodo_pago,
            radio_busqueda_km: tracking.radio_busqueda_km,
            creadoEn: data.creadoEn ?? null,
            actualizadoEn: data.actualizadoEn ?? null,
          };
        });
        setViajes(list);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        try {
          handleFirestoreError(error, OperationType.LIST, 'viajes');
        } catch (wrapped) {
          setFirestoreError(wrapped as Error);
        }
      }
    );

    return () => unsubscribe();
  }, [authReady, isOperator]);

  // Escuchar postulantes y choferes en tiempo real
  useEffect(() => {
    if (!authReady || !isOperator) {
      setChoferes([]);
      setLoadingChoferes(false);
      return;
    }

    setLoadingChoferes(true);
    const choferesQuery = query(
      collection(db, 'choferes'),
      orderBy('creadoEn', 'desc')
    );

    const unsubscribe = onSnapshot(
      choferesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        const list: Chofer[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            uid: String(data.uid ?? ''),
            email: String(data.email ?? ''),
            nombreCompleto: String(data.nombreCompleto ?? ''),
            telefono: String(data.telefono ?? ''),
            whatsapp: String(data.whatsapp ?? ''),
            dni: String(data.dni ?? ''),
            licencia: String(data.licencia ?? ''),
            modeloVehiculo: String(data.modeloVehiculo ?? ''),
            patente: String(data.patente ?? ''),
            fotoData: String(data.fotoData ?? ''),
            disponible: data.disponible !== false,
            zona: normalizeZonaChofer(data.zona),
            rol: 'chofer',
            estado: (data.estado as EstadoChofer) || 'pendiente',
            creadoEn: data.creadoEn ?? null,
            actualizadoEn: data.actualizadoEn ?? null,
          };
        });
        setChoferes(list);
        setLoadingChoferes(false);
      },
      (error) => {
        setLoadingChoferes(false);
        try {
          handleFirestoreError(error, OperationType.LIST, 'choferes');
        } catch (wrapped) {
          setFirestoreError(wrapped as Error);
        }
      }
    );

    return () => unsubscribe();
  }, [authReady, isOperator]);

  // Escuchar documento único configuracion/tarifas en tiempo real
  useEffect(() => {
    if (!authReady || !isOperator) return;

    const tarifasRef = doc(db, 'configuracion', 'tarifas');
    const unsubscribe = onSnapshot(
      tarifasRef,
      { includeMetadataChanges: true },
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          const bajada = Math.max(
            TARIFAS_CONSTRAINTS.min,
            Math.min(
              TARIFAS_CONSTRAINTS.max,
              Number(data.bajadaBandera ?? DEFAULT_TARIFAS.bajadaBandera)
            )
          );
          const kmRate = Math.max(
            TARIFAS_CONSTRAINTS.min,
            Math.min(
              TARIFAS_CONSTRAINTS.max,
              Number(data.precioPorKm ?? DEFAULT_TARIFAS.precioPorKm)
            )
          );
          const comision = Math.max(
            TARIFAS_CONSTRAINTS.comisionMin,
            Math.min(
              TARIFAS_CONSTRAINTS.comisionMax,
              Number(
                data.comisionPorcentaje ?? DEFAULT_TARIFAS.comisionPorcentaje
              )
            )
          );
          setTarifasVigentes({
            bajadaBandera: bajada,
            precioPorKm: kmRate,
            comisionPorcentaje: comision,
          });
          setBajadaBandera(bajada);
          setPrecioPorKm(kmRate);
          setComisionPorcentaje(comision);
        } else {
          setTarifasVigentes(DEFAULT_TARIFAS);
          setComisionPorcentaje(DEFAULT_TARIFAS.comisionPorcentaje);
        }
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, 'configuracion/tarifas');
        } catch (wrapped) {
          setFirestoreError(wrapped as Error);
        }
      }
    );

    return () => unsubscribe();
  }, [authReady, isOperator]);

  const choferesAprobados = useMemo(
    () => choferes.filter((c) => c.estado === 'aprobado'),
    [choferes]
  );

  const choferesPendientesCount = useMemo(
    () => choferes.filter((c) => c.estado === 'pendiente').length,
    [choferes]
  );

  const choferesPausadosCount = useMemo(
    () =>
      choferes.filter((c) => c.estado === 'pausado' || c.estado === 'rechazado')
        .length,
    [choferes]
  );

  const choferesOrdenados = useMemo(() => {
    const orderRank: Record<EstadoChofer, number> = {
      pendiente: 0,
      aprobado: 1,
      pausado: 2,
      rechazado: 3,
    };
    return [...choferes].sort((a, b) => {
      const rankDiff = (orderRank[a.estado] ?? 9) - (orderRank[b.estado] ?? 9);
      if (rankDiff !== 0) return rankDiff;
      const tA = a.creadoEn ? a.creadoEn.toMillis() : 0;
      const tB = b.creadoEn ? b.creadoEn.toMillis() : 0;
      return tB - tA;
    });
  }, [choferes]);

  const resumenMesActualPorChofer = useMemo(() => {
    const now = new Date();
    const mesActual = now.getMonth();
    const anioActual = now.getFullYear();
    const map = new Map<
      string,
      { finalizados: number; totalFinalizado: number; totalKm: number }
    >();

    for (const v of viajes) {
      if (!v.creadoEn || v.estado !== 'Finalizado' || !v.choferUid) continue;
      const fecha = v.creadoEn.toDate();
      if (fecha.getMonth() !== mesActual || fecha.getFullYear() !== anioActual)
        continue;
      const prev = map.get(v.choferUid) ?? {
        finalizados: 0,
        totalFinalizado: 0,
        totalKm: 0,
      };
      prev.finalizados += 1;
      prev.totalFinalizado += v.monto_total || 0;
      prev.totalKm += v.kilometros_recorridos || 0;
      map.set(v.choferUid, prev);
    }

    return map;
  }, [viajes]);

  const hiddenSet = useMemo(
    () => new Set(hiddenCanceladosIds),
    [hiddenCanceladosIds]
  );

  // Pedidos SOLO de hoy (sin mostrar cancelados ya limpiados de la vista de hoy)
  const viajesDeHoy = useMemo(() => {
    const hoy = new Date();
    return viajes.filter((v) => {
      if (!isSameLocalDay(v.creadoEn, hoy)) return false;
      if (v.estado === 'Cancelado' && hiddenSet.has(v.id)) return false;
      return true;
    });
  }, [viajes, hiddenSet]);

  const metricasHoy = useMemo(() => {
    let pendientes = 0;
    let enCamino = 0;
    let cancelados = 0;
    let finalizados = 0;
    let recaudacion = 0;

    for (const v of viajesDeHoy) {
      if (v.estado === 'Pendiente') pendientes += 1;
      else if (v.estado === 'En camino') enCamino += 1;
      else if (v.estado === 'Cancelado') cancelados += 1;
      else if (v.estado === 'Finalizado') {
        finalizados += 1;
        recaudacion += v.monto_total;
      }
    }

    return {
      total: viajesDeHoy.length,
      pendientes,
      enCamino,
      cancelados,
      finalizados,
      recaudacion,
    };
  }, [viajesDeHoy]);

  const viajesHoyFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return viajesDeHoy.filter((v) => {
      if (filtroHoy !== 'Todos' && v.estado !== filtroHoy) return false;
      if (!q) return true;
      return (
        v.nombre.toLowerCase().includes(q) ||
        v.telefono.toLowerCase().includes(q) ||
        v.origen.toLowerCase().includes(q) ||
        v.destino.toLowerCase().includes(q) ||
        v.movil.toLowerCase().includes(q)
      );
    });
  }, [viajesDeHoy, filtroHoy, busqueda]);

  function handleLimpiarCanceladosHoy() {
    const canceladosVisibles = viajesDeHoy
      .filter((v) => v.estado === 'Cancelado')
      .map((v) => v.id);

    if (canceladosVisibles.length === 0) {
      setCleanFeedback('No hay viajes cancelados visibles en la vista de hoy.');
      window.setTimeout(() => setCleanFeedback(null), 3000);
      return;
    }

    const merged = Array.from(
      new Set([...hiddenCanceladosIds, ...canceladosVisibles])
    ).slice(-300);

    setHiddenCanceladosIds(merged);
    try {
      window.localStorage.setItem(
        HIDDEN_CANCELADOS_STORAGE_KEY,
        JSON.stringify(merged)
      );
    } catch {
      // Ignorar si almacenamiento lleno
    }

    if (expandedViajeId && canceladosVisibles.includes(expandedViajeId)) {
      setExpandedViajeId(null);
    }

    setCleanFeedback(
      `Se limpiaron ${canceladosVisibles.length} ${
        canceladosVisibles.length === 1 ? 'cancelado' : 'cancelados'
      } de la vista de hoy (siguen guardados en Resumen Mes).`
    );
    window.setTimeout(() => setCleanFeedback(null), 4000);
  }

  function getDraft(viaje: Viaje): DraftEdits {
    return (
      drafts[viaje.id] ?? {
        movil: viaje.movil,
        choferUid: viaje.choferUid,
        distanciaKm:
          viaje.kilometros_recorridos > 0
            ? String(viaje.kilometros_recorridos)
            : '',
        valor: viaje.monto_total > 0 ? String(viaje.monto_total) : '',
      }
    );
  }

  function updateDraft(viaje: Viaje, patch: Partial<DraftEdits>) {
    const current = getDraft(viaje);
    setDrafts((prev) => ({
      ...prev,
      [viaje.id]: { ...current, ...patch },
    }));
  }

  async function handleGuardarTarifas() {
    if (!user || !isOperator) return;
    const bajada = Math.max(
      TARIFAS_CONSTRAINTS.min,
      Math.min(TARIFAS_CONSTRAINTS.max, Number(bajadaBandera) || 0)
    );
    const kmRate = Math.max(
      TARIFAS_CONSTRAINTS.min,
      Math.min(TARIFAS_CONSTRAINTS.max, Number(precioPorKm) || 0)
    );
    const comision = Math.max(
      TARIFAS_CONSTRAINTS.comisionMin,
      Math.min(
        TARIFAS_CONSTRAINTS.comisionMax,
        Number.isFinite(Number(comisionPorcentaje))
          ? Number(comisionPorcentaje)
          : DEFAULT_TARIFAS.comisionPorcentaje
      )
    );

    setSavingTarifas(true);
    try {
      await commitWithLowSignalGrace(
        setDoc(doc(db, 'configuracion', 'tarifas'), {
          bajadaBandera: bajada,
          precioPorKm: kmRate,
          comisionPorcentaje: comision,
          actualizadoEn: serverTimestamp(),
          actualizadoPor: (user.email || user.uid).slice(0, 120),
        }),
        OperationType.WRITE,
        'configuracion/tarifas'
      );
      setTarifasGuardadasFeedback(true);
      setTimeout(() => setTarifasGuardadasFeedback(false), 2500);
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setSavingTarifas(false);
    }
  }

  function calcularTarifaViaje(viaje: Viaje) {
    const current = getDraft(viaje);
    const km = Math.max(
      0,
      Math.min(
        VIAJE_CONSTRAINTS.distanciaKm.max,
        Number(current.distanciaKm) || 0
      )
    );
    const base = Math.round(
      Math.max(
        0,
        Math.min(
          VIAJE_CONSTRAINTS.valor.max,
          tarifasVigentes.bajadaBandera + km * tarifasVigentes.precioPorKm
        )
      )
    );
    const total = Math.min(
      VIAJE_CONSTRAINTS.valor.max,
      base + (viaje.adicional_monto || 0)
    );
    updateDraft(viaje, {
      distanciaKm: km > 0 ? String(km) : '0',
      valor: String(total),
    });
  }

  async function handleGuardarDespacho(viaje: Viaje) {
    const draft = getDraft(viaje);
    const movilLimpio = draft.movil
      .trim()
      .slice(0, VIAJE_CONSTRAINTS.movil.maxLength);
    const distanciaNum = Math.max(
      0,
      Math.min(
        VIAJE_CONSTRAINTS.distanciaKm.max,
        Number(draft.distanciaKm) || 0
      )
    );
    const valorNum = Math.max(
      0,
      Math.min(VIAJE_CONSTRAINTS.valor.max, Number(draft.valor) || 0)
    );
    const adicional = viaje.adicional_monto || 0;
    const montoBaseNum = Math.max(0, valorNum - adicional);

    setSavingId(viaje.id);
    try {
      await commitWithLowSignalGrace(
        updateDoc(doc(db, 'viajes', viaje.id), {
          choferUid: draft.choferUid || '',
          movil: movilLimpio,
          distanciaKm: distanciaNum,
          kilometros_recorridos: distanciaNum,
          valor: valorNum,
          monto_base: montoBaseNum,
          adicional_monto: adicional,
          monto_total: valorNum,
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `viajes/${viaje.id}`
      );
      setSavedFeedbackId(viaje.id);
      setTimeout(() => {
        setSavedFeedbackId((current) =>
          current === viaje.id ? null : current
        );
      }, 2000);
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setSavingId(null);
    }
  }

  async function handleCambiarEstado(viaje: Viaje, nuevoEstado: EstadoViaje) {
    if (viaje.estado === nuevoEstado) return;
    setSavingId(viaje.id);
    try {
      await commitWithLowSignalGrace(
        updateDoc(doc(db, 'viajes', viaje.id), {
          choferUid: viaje.choferUid || '',
          estado: nuevoEstado,
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `viajes/${viaje.id}`
      );
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setSavingId(null);
    }
  }

  async function handleEliminarViaje(viajeId: string) {
    setSavingId(viajeId);
    try {
      await commitWithLowSignalGrace(
        deleteDoc(doc(db, 'viajes', viajeId)),
        OperationType.DELETE,
        `viajes/${viajeId}`
      );
      setConfirmDeleteId(null);
      if (expandedViajeId === viajeId) setExpandedViajeId(null);
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setSavingId(null);
    }
  }

  async function handleCambiarEstadoChofer(
    chofer: Chofer,
    nuevoEstado: EstadoChofer
  ) {
    if (chofer.estado === nuevoEstado) return;
    setUpdatingChoferId(chofer.id);
    setChoferStatusFeedback(null);
    try {
      await commitWithLowSignalGrace(
        updateDoc(doc(db, 'choferes', chofer.id), {
          estado: nuevoEstado,
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `choferes/${chofer.id}`
      );
      setChoferStatusFeedback(
        nuevoEstado === 'aprobado'
          ? `Aprobaste a ${chofer.nombreCompleto}. Ya puede recibir viajes en la app.`
          : `Pausaste a ${chofer.nombreCompleto}. No recibirá viajes nuevos y su historial sigue guardado.`
      );
      window.setTimeout(() => setChoferStatusFeedback(null), 4500);
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setUpdatingChoferId(null);
    }
  }

  async function handleOperatorLogin() {
    setAuthSwitchError(null);
    try {
      await signInWithGoogle(true);
    } catch {
      setAuthSwitchError('No se pudo completar el inicio de sesión con Google.');
    }
  }

  if (!authReady) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8">
        <div className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!isOperator) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12">
        <div className="max-w-lg mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center">
          <div className="w-11 h-11 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Acceso al Panel del Dueño
          </h1>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            {user
              ? 'Tu cuenta actual está habilitada como cliente/chofer. Para operar el panel del dueño inicia sesión con la cuenta autorizada.'
              : 'Inicia sesión con la cuenta autorizada para ver los viajes de hoy, aprobar choferes y consultar el resumen mensual.'}
          </p>
          {authSwitchError && (
            <p className="text-xs text-red-700 mt-3">{authSwitchError}</p>
          )}
          <button
            type="button"
            onClick={handleOperatorLogin}
            className="mt-6 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>Ingresar como dueño con Google</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-4">
      {/* Encabezado limpio con las 2 pestañas principales: HOY y RESUMEN MES */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Panel del Dueño
            </h1>
            <p className="text-xs text-slate-500">
              Remis San Roque · Jesus
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Vistas del Panel del Dueño"
            className="inline-flex items-center p-1 bg-slate-200/80 rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mainTab === 'hoy' && !showChoferesDrawer}
              onClick={() => {
                setMainTab('hoy');
                setShowChoferesDrawer(false);
              }}
              className={`min-h-[38px] px-4 py-1.5 text-xs sm:text-sm font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mainTab === 'hoy' && !showChoferesDrawer
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              HOY ({viajesDeHoy.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainTab === 'resumen' && !showChoferesDrawer}
              onClick={() => {
                setMainTab('resumen');
                setShowChoferesDrawer(false);
              }}
              className={`min-h-[38px] px-4 py-1.5 text-xs sm:text-sm font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mainTab === 'resumen' && !showChoferesDrawer
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              RESUMEN MES
            </button>
          </div>
        </div>

        {/* Accesos compactos de Choferes (aprobar/pausar) y Tarifas */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowChoferesDrawer((prev) => !prev)}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showChoferesDrawer
                ? 'bg-slate-900 text-white border-slate-900'
                : choferesPendientesCount > 0
                  ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              Choferes ({choferes.length})
              {choferesPendientesCount > 0
                ? ` · ${choferesPendientesCount} pend.`
                : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowTarifasStrip((prev) => !prev)}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showTarifasStrip
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal
              className="w-3.5 h-3.5 shrink-0"
              aria-hidden="true"
            />
            <span className="font-mono tabular-nums">
              Tarifas ({formatPrecioARS(tarifasVigentes.precioPorKm)}/km ·{' '}
              Comisión {formatPrecioARS(COMISION_POR_KM_DUENO)}/km · Chofer{' '}
              {formatPrecioARS(PAGO_CHOFER_POR_KM)}/km)
            </span>
          </button>
        </div>
      </div>

      {/* Aviso si hay chofer pendiente por aprobar */}
      {choferesPendientesCount > 0 && !showChoferesDrawer && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-xs text-amber-950 font-medium">
            <Clock
              className="w-4 h-4 text-amber-700 shrink-0"
              aria-hidden="true"
            />
            <span>
              <strong>
                {choferesPendientesCount}{' '}
                {choferesPendientesCount === 1
                  ? 'chofer pendiente por aprobar'
                  : 'choferes pendientes por aprobar'}
              </strong>{' '}
              (no reciben viajes hasta que los apruebes).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowChoferesDrawer(true)}
            className="min-h-[34px] px-3 py-1 text-xs font-bold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer whitespace-nowrap"
          >
            Revisar choferes
          </button>
        </div>
      )}

      {/* Panel plegable de Tarifas y Comisión */}
      {showTarifasStrip && (
        <section
          aria-label="Configuración rápida de tarifas y comisión"
          className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs text-slate-600">
              <Calculator
                className="w-3.5 h-3.5 text-slate-400 shrink-0"
                aria-hidden="true"
              />
              <label htmlFor="cfg-bajada" className="whitespace-nowrap">
                Bajada $:
              </label>
              <input
                id="cfg-bajada"
                type="number"
                min={TARIFAS_CONSTRAINTS.min}
                max={TARIFAS_CONSTRAINTS.max}
                step={100}
                value={bajadaBandera}
                onChange={(e) =>
                  setBajadaBandera(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-emerald-700"
              />
            </div>

            <div className="flex items-center gap-1.5 text-xs text-slate-600">
              <label htmlFor="cfg-km" className="whitespace-nowrap">
                Valor/km $:
              </label>
              <input
                id="cfg-km"
                type="number"
                min={TARIFAS_CONSTRAINTS.min}
                max={TARIFAS_CONSTRAINTS.max}
                step={50}
                value={precioPorKm}
                onChange={(e) =>
                  setPrecioPorKm(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-emerald-700"
              />
            </div>

            <div className="flex items-center gap-1.5 text-xs text-slate-700 bg-emerald-50/80 border border-emerald-200 rounded-lg px-2.5 py-1.5 font-mono tabular-nums">
              <span>
                Chofer:{' '}
                <strong className="text-slate-900">
                  {formatPrecioARS(PAGO_CHOFER_POR_KM)}/km
                </strong>{' '}
                · Tu comisión:{' '}
                <strong className="text-emerald-800">
                  {formatPrecioARS(COMISION_POR_KM_DUENO)}/km
                </strong>{' '}
                (descontada de adentro, nunca se suma al pasajero)
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={savingTarifas}
            onClick={handleGuardarTarifas}
            className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tarifasGuardadasFeedback
                ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                : 'bg-slate-900 hover:bg-slate-800 text-white'
            }`}
          >
            {tarifasGuardadasFeedback && (
              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {savingTarifas
                ? 'Guardando...'
                : tarifasGuardadasFeedback
                  ? 'Tarifas guardadas'
                  : 'Guardar tarifas'}
            </span>
          </button>
        </section>
      )}

      {/* Vista Choferes (cuando Jesus toca el botón Choferes) */}
      {showChoferesDrawer ? (
        <section aria-label="Gestión de choferes del dueño" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Choferes registrados ({choferes.length})
            </h2>
            <button
              type="button"
              onClick={() => setShowChoferesDrawer(false)}
              className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Volver a {mainTab === 'hoy' ? 'HOY' : 'RESUMEN MES'}
            </button>
          </div>

          <div className="grid grid-cols-3 bg-white border border-slate-200 rounded-xl divide-x divide-slate-200">
            <div className="p-4">
              <p className="text-xs font-medium text-slate-500">Activos</p>
              <p className="mt-0.5 text-xl font-bold text-emerald-700 font-mono tabular-nums">
                {choferesAprobados.length}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs font-medium text-slate-500">Pausados</p>
              <p className="mt-0.5 text-xl font-bold text-amber-700 font-mono tabular-nums">
                {choferesPausadosCount}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs font-medium text-slate-500">Pendientes</p>
              <p className="mt-0.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
                {choferesPendientesCount}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 px-4 py-2.5 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs text-emerald-900">
            <ShieldCheck
              className="w-4 h-4 text-emerald-700 shrink-0"
              aria-hidden="true"
            />
            <p>
              Al tocar <strong>PAUSAR</strong>, el chofer no recibe viajes nuevos pero su historial y viajes nunca se eliminan.
            </p>
          </div>

          {choferStatusFeedback && (
            <div
              role="status"
              className="flex items-center gap-2 px-4 py-3 bg-slate-900 text-white rounded-xl text-xs sm:text-sm font-medium"
            >
              <CheckCircle2
                className="w-4 h-4 text-emerald-400 shrink-0"
                aria-hidden="true"
              />
              <span>{choferStatusFeedback}</span>
            </div>
          )}

          {loadingChoferes ? (
            <div className="space-y-3" aria-busy="true">
              <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : choferes.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <Car
                className="w-8 h-8 text-slate-300 mx-auto mb-2.5"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-slate-800">
                Todavía no hay choferes registrados
              </p>
            </div>
          ) : (
            <div className="space-y-6 max-h-[65vh] overflow-y-auto overscroll-contain pr-0.5">
              {(
                [
                  {
                    id: 'san_jose' as const,
                    titulo: 'Grupo 1: Remiseros de San José',
                    items: choferesOrdenados.filter(
                      (c) => normalizeZonaChofer(c.zona) === 'san_jose'
                    ),
                  },
                  {
                    id: 'santa_maria' as const,
                    titulo: 'Grupo 2: Remiseros de Santa María',
                    items: choferesOrdenados.filter(
                      (c) => normalizeZonaChofer(c.zona) === 'santa_maria'
                    ),
                  },
                ] as const
              ).map((grupo) => (
                <div key={grupo.id} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
                    <h3 className="font-display text-sm sm:text-base font-bold text-slate-900">
                      {grupo.titulo} ({grupo.items.length})
                    </h3>
                  </div>

                  {grupo.items.length === 0 ? (
                    <p className="text-xs text-slate-500 px-3 py-4 bg-white border border-dashed border-slate-200 rounded-xl">
                      No hay choferes registrados en este grupo todavía.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {grupo.items.map((chofer) => {
                        const isUpdating = updatingChoferId === chofer.id;
                        const isPending = chofer.estado === 'pendiente';
                        const isPaused =
                          chofer.estado === 'pausado' ||
                          chofer.estado === 'rechazado';
                        const whatsappUrl =
                          buildChoferApprovalWhatsAppUrl(chofer);
                        const statsMes = resumenMesActualPorChofer.get(
                          chofer.uid
                        ) ?? {
                          finalizados: 0,
                          totalFinalizado: 0,
                          totalKm: 0,
                        };
                        const comisionMes = Math.round(
                          statsMes.totalKm * COMISION_POR_KM_DUENO
                        );
                        const netoChoferMes = Math.max(
                          0,
                          statsMes.totalFinalizado - comisionMes
                        );

                        return (
                          <article
                            key={chofer.id}
                            className={`bg-white border rounded-xl p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 ${
                              isPending
                                ? 'border-amber-400 bg-amber-50/30'
                                : isPaused
                                  ? 'border-amber-300 bg-amber-50/15'
                                  : 'border-slate-200'
                            }`}
                          >
                            <div className="flex items-start gap-3.5 min-w-0">
                              <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                                {chofer.fotoData ? (
                                  <img
                                    src={chofer.fotoData}
                                    alt={`Foto del auto de ${chofer.nombreCompleto}`}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Car
                                    className="w-6 h-6 text-slate-400"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>

                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <h4 className="font-display text-sm sm:text-base font-bold text-slate-900">
                                    {chofer.nombreCompleto}
                                  </h4>
                                  <span
                                    className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                                      chofer.estado === 'aprobado'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : isPending
                                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                                          : 'bg-rose-50 text-rose-700 border-rose-200'
                                    }`}
                                  >
                                    {chofer.estado === 'aprobado'
                                      ? 'Aprobado'
                                      : isPending
                                        ? 'Pendiente por aprobar'
                                        : 'Pausado'}
                                  </span>
                                  {chofer.estado === 'aprobado' && (
                                    <span
                                      className={`text-xs font-medium ${
                                        chofer.disponible
                                          ? 'text-sky-700'
                                          : 'text-slate-500'
                                      }`}
                                    >
                                      ·{' '}
                                      {chofer.disponible
                                        ? 'Disponible'
                                        : 'No disponible'}
                                    </span>
                                  )}
                                </div>

                                <p className="text-xs text-slate-600 font-mono tabular-nums">
                                  DNI: {chofer.dni || '—'} · Cel:{' '}
                                  {chofer.telefono} · {chofer.modeloVehiculo} (
                                  {chofer.patente})
                                  {chofer.licencia
                                    ? ` · Carnet: ${chofer.licencia}`
                                    : ''}
                                </p>

                                <p className="text-xs text-slate-600 font-mono tabular-nums">
                                  Mes actual:{' '}
                                  <strong>{statsMes.finalizados} viajes</strong>{' '}
                                  · {Number(statsMes.totalKm.toFixed(1))} km ·{' '}
                                  {formatPrecioARS(statsMes.totalFinalizado)} ·
                                  Chofer ({formatPrecioARS(PAGO_CHOFER_POR_KM)}
                                  /km):{' '}
                                  <strong className="text-slate-900">
                                    {formatPrecioARS(netoChoferMes)}
                                  </strong>{' '}
                                  · Comisión ({formatPrecioARS(COMISION_POR_KM_DUENO)}
                                  /km):{' '}
                                  <strong className="text-emerald-700">
                                    {formatPrecioARS(comisionMes)}
                                  </strong>
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {whatsappUrl && (
                                <a
                                  href={whatsappUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                                    isPending
                                      ? 'bg-green-600 hover:bg-green-700 text-white'
                                      : 'bg-green-50 hover:bg-green-100 text-green-800 border border-green-200'
                                  }`}
                                >
                                  <MessageCircle
                                    className="w-4 h-4 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {isPending
                                      ? 'Aprobar por WhatsApp'
                                      : 'WhatsApp'}
                                  </span>
                                </a>
                              )}

                              {chofer.estado === 'aprobado' ? (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() =>
                                    handleCambiarEstadoChofer(chofer, 'pausado')
                                  }
                                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-bold rounded-lg bg-amber-600 hover:bg-amber-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <PauseCircle
                                    className="w-4 h-4 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>PAUSAR</span>
                                </button>
                              ) : isPending ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isUpdating}
                                    onClick={() =>
                                      handleCambiarEstadoChofer(
                                        chofer,
                                        'aprobado'
                                      )
                                    }
                                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-bold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    <UserCheck
                                      className="w-4 h-4 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>Aprobar</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isUpdating}
                                    onClick={() =>
                                      handleCambiarEstadoChofer(
                                        chofer,
                                        'pausado'
                                      )
                                    }
                                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-bold rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    <PauseCircle
                                      className="w-4 h-4 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>Pausar</span>
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isUpdating}
                                  onClick={() =>
                                    handleCambiarEstadoChofer(
                                      chofer,
                                      'aprobado'
                                    )
                                  }
                                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 py-2 text-xs font-bold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  <PlayCircle
                                    className="w-4 h-4 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>Reanudar</span>
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : mainTab === 'resumen' ? (
        <ResumenMensualPanel
          viajes={viajes}
          choferes={choferes}
          loading={loading || loadingChoferes}
          comisionPorcentaje={tarifasVigentes.comisionPorcentaje}
        />
      ) : (
        /* VISTA HOY LIMPIA */
        <div className="space-y-3.5">
          {/* Métricas compactas de hoy */}
          <section
            aria-label="Resumen de hoy"
            className="grid grid-cols-2 sm:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
          >
            <div className="px-4 py-3">
              <p className="text-[11px] font-medium text-slate-500">
                Pendientes hoy
              </p>
              <p className="text-lg font-bold text-amber-700 font-mono tabular-nums">
                {metricasHoy.pendientes}
              </p>
            </div>
            <div className="px-4 py-3">
              <p className="text-[11px] font-medium text-slate-500">En camino</p>
              <p className="text-lg font-bold text-sky-700 font-mono tabular-nums">
                {metricasHoy.enCamino}
              </p>
            </div>
            <div className="px-4 py-3">
              <p className="text-[11px] font-medium text-slate-500">
                Finalizados hoy
              </p>
              <p className="text-lg font-bold text-emerald-700 font-mono tabular-nums">
                {metricasHoy.finalizados}
              </p>
            </div>
            <div className="px-4 py-3">
              <p className="text-[11px] font-medium text-slate-500">
                Facturado hoy
              </p>
              <p className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                {formatPrecioARS(metricasHoy.recaudacion)}
              </p>
            </div>
          </section>

          {/* Barra compacta: 4 filtros chiquitos + buscador + Borrar cancelados de hoy */}
          <section
            aria-label="Filtros de pedidos de hoy"
            className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filtrar pedidos de hoy"
                className="inline-flex items-center p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full"
              >
                {FILTROS_HOY.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setFiltroHoy(item.value)}
                    className={`min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filtroHoy === item.value
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleLimpiarCanceladosHoy}
                disabled={metricasHoy.cancelados === 0}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 disabled:opacity-45 disabled:hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Borrar cancelados de hoy
                  {metricasHoy.cancelados > 0
                    ? ` (${metricasHoy.cancelados})`
                    : ''}
                </span>
              </button>
            </div>

            <div className="relative w-full lg:w-64">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar pasajero, destino o móvil..."
                aria-label="Buscar en pedidos de hoy"
                className="w-full min-h-[36px] pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-700"
              />
            </div>
          </section>

          {cleanFeedback && (
            <p
              role="status"
              className="px-3.5 py-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl"
            >
              {cleanFeedback}
            </p>
          )}

          {/* Lista compacta scrolleable de tarjetas de 2 líneas */}
          {loading ? (
            <div className="space-y-2" aria-busy="true">
              {[1, 2, 3, 4].map((item) => (
                <div
                  key={item}
                  className="h-16 bg-white border border-slate-200 rounded-xl animate-pulse"
                />
              ))}
            </div>
          ) : viajesHoyFiltrados.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <Car
                className="w-8 h-8 text-slate-300 mx-auto mb-2.5"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-slate-800">
                {viajesDeHoy.length === 0
                  ? 'Todavía no hay pedidos hoy'
                  : 'No hay pedidos de hoy con ese filtro'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {viajesDeHoy.length === 0
                  ? 'Los nuevos pedidos aparecerán acá en tarjetas compactas de 2 líneas.'
                  : 'Probá tocando "Todos" o limpiando la búsqueda.'}
              </p>
            </div>
          ) : (
            <div className="max-h-[64vh] overflow-y-auto overscroll-contain space-y-2 pr-0.5">
              {viajesHoyFiltrados.map((viaje) => {
                const isExpanded = expandedViajeId === viaje.id;
                const draft = getDraft(viaje);
                const isSaving = savingId === viaje.id;
                const isSaved = savedFeedbackId === viaje.id;
                const isConfirmingDelete = confirmDeleteId === viaje.id;

                return (
                  <article
                    key={viaje.id}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  >
                    {/* Tarjeta chica de 2 líneas (tocar para abrir detalles y despacho) */}
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() =>
                        setExpandedViajeId(isExpanded ? null : viaje.id)
                      }
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50/90 transition-colors cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        {/* Línea 1: Nombre + hora */}
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-bold text-slate-900 truncate">
                            {viaje.nombre || 'Pasajero'}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono tabular-nums shrink-0">
                            {formatHoraCorta(viaje.creadoEn)}
                          </span>
                          {viaje.movil && (
                            <span className="text-[11px] text-emerald-700 font-medium truncate hidden sm:inline">
                              · {viaje.movil}
                            </span>
                          )}
                        </div>
                        {/* Línea 2: De dónde a dónde */}
                        <p className="text-xs text-slate-600 truncate">
                          {viaje.origen} → {viaje.destino}
                        </p>
                      </div>

                      {/* Derecha: Monto + Estado + Chevron */}
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 font-mono tabular-nums">
                          {viaje.monto_total > 0
                            ? formatPrecioARS(viaje.monto_total)
                            : '—'}
                        </span>
                        <EstadoBadge estado={viaje.estado} />
                        {isExpanded ? (
                          <ChevronUp
                            className="w-4 h-4 text-slate-400 shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronDown
                            className="w-4 h-4 text-slate-400 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </button>

                    {/* Detalle desplegable SOLO cuando se toca la tarjeta */}
                    {isExpanded && (
                      <div className="px-4 pb-4 pt-3 border-t border-slate-100 bg-slate-50/60 space-y-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                            {viaje.telefono && <span>Tel: {viaje.telefono}</span>}
                            <span>Pago: {viaje.metodo_pago}</span>
                            <span>
                              {viaje.kilometros_recorridos > 0
                                ? `${viaje.kilometros_recorridos} km`
                                : 'Km pendientes'}
                            </span>
                            {viaje.adicional_monto > 0 && (
                              <span className="font-semibold text-amber-700">
                                +{formatPrecioARS(viaje.adicional_monto)} adic.
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <div
                              role="group"
                              aria-label={`Cambiar estado del viaje de ${viaje.nombre}`}
                              className="inline-flex items-center p-1 bg-white border border-slate-200 rounded-lg"
                            >
                              {ESTADOS_VIAJE.map((estadoItem) => (
                                <button
                                  key={estadoItem}
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() =>
                                    handleCambiarEstado(viaje, estadoItem)
                                  }
                                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                    viaje.estado === estadoItem
                                      ? 'bg-slate-900 text-white'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  {estadoItem}
                                </button>
                              ))}
                            </div>

                            {isConfirmingDelete ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isSaving}
                                  onClick={() => handleEliminarViaje(viaje.id)}
                                  className="px-2.5 py-1 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer whitespace-nowrap"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(viaje.id)}
                                title="Eliminar viaje"
                                aria-label={`Eliminar viaje de ${viaje.nombre}`}
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        {viaje.notas && (
                          <p className="text-xs text-slate-600">
                            <span className="font-medium">Notas:</span>{' '}
                            {viaje.notas}
                          </p>
                        )}

                        {/* Asignación rápida de móviles / choferes */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs text-slate-500 mr-1">
                            Asignación rápida:
                          </span>
                          {MOVIL_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                updateDraft(viaje, {
                                  movil: preset,
                                  choferUid: '',
                                })
                              }
                              className={`px-2 py-1 text-xs font-mono rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                draft.movil === preset && !draft.choferUid
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-600 hover:text-emerald-800'
                              }`}
                            >
                              {preset.replace('Móvil ', '#')}
                            </button>
                          ))}

                          {choferesAprobados.map((ch) => {
                            const label =
                              `${ch.nombreCompleto} (${ch.patente})`.slice(
                                0,
                                VIAJE_CONSTRAINTS.movil.maxLength
                              );
                            const active = draft.choferUid === ch.uid;
                            return (
                              <button
                                key={ch.id}
                                type="button"
                                onClick={() =>
                                  updateDraft(viaje, {
                                    movil: label,
                                    choferUid: ch.uid,
                                  })
                                }
                                title={`${ch.modeloVehiculo} · ${ch.patente}`}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                  active
                                    ? 'bg-emerald-700 text-white border-emerald-700'
                                    : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'
                                }`}
                              >
                                <CheckCircle2
                                  className="w-3 h-3 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>
                                  {ch.nombreCompleto.split(' ')[0]} ·{' '}
                                  {ch.patente}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
                          <div className="lg:col-span-5 space-y-1">
                            <label
                              htmlFor={`movil-${viaje.id}`}
                              className="block text-xs font-medium text-slate-600"
                            >
                              Móvil / Chofer
                            </label>
                            <input
                              id={`movil-${viaje.id}`}
                              type="text"
                              maxLength={VIAJE_CONSTRAINTS.movil.maxLength}
                              value={draft.movil}
                              onChange={(e) =>
                                updateDraft(viaje, {
                                  movil: e.target.value,
                                  choferUid: '',
                                })
                              }
                              placeholder="Ej. Luis (AB 123 CD)"
                              className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700"
                            />
                          </div>

                          <div className="lg:col-span-2 space-y-1">
                            <label
                              htmlFor={`km-${viaje.id}`}
                              className="block text-xs font-medium text-slate-600"
                            >
                              Distancia (km)
                            </label>
                            <div className="flex items-center gap-1.5">
                              <input
                                id={`km-${viaje.id}`}
                                type="number"
                                min={0}
                                max={VIAJE_CONSTRAINTS.distanciaKm.max}
                                step="0.5"
                                value={draft.distanciaKm}
                                onChange={(e) =>
                                  updateDraft(viaje, {
                                    distanciaKm: e.target.value,
                                  })
                                }
                                placeholder="0"
                                className="w-full px-2.5 py-2 text-xs sm:text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-700"
                              />
                              <button
                                type="button"
                                onClick={() => calcularTarifaViaje(viaje)}
                                className="px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-200/80 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                Calc.
                              </button>
                            </div>
                          </div>

                          <div className="lg:col-span-3 space-y-1">
                            <label
                              htmlFor={`valor-${viaje.id}`}
                              className="block text-xs font-medium text-slate-600"
                            >
                              Monto total ($)
                            </label>
                            <input
                              id={`valor-${viaje.id}`}
                              type="number"
                              min={0}
                              max={VIAJE_CONSTRAINTS.valor.max}
                              step={50}
                              value={draft.valor}
                              onChange={(e) =>
                                updateDraft(viaje, { valor: e.target.value })
                              }
                              placeholder="0"
                              className="w-full px-3 py-2 text-xs sm:text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-700"
                            />
                          </div>

                          <div className="lg:col-span-2 flex justify-end">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleGuardarDespacho(viaje)}
                              className={`w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                isSaved
                                  ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                                  : 'bg-emerald-700 hover:bg-emerald-800 text-white'
                              }`}
                            >
                              {isSaved && (
                                <Check
                                  className="w-4 h-4 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>{isSaved ? 'Guardado' : 'Guardar'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
