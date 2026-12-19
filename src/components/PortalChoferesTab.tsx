import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  Banknote,
  BellRing,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  ExternalLink,
  FileBadge2,
  LocateFixed,
  LogIn,
  MapPin,
  Maximize2,
  MessageCircle,
  Minimize2,
  Navigation,
  PauseCircle,
  Phone,
  Play,
  Power,
  Send,
  ShieldAlert,
  User as UserIcon,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import {
  commitWithLowSignalGrace,
  db,
  handleFirestoreError,
  isOperatorUser,
  OperationType,
  signInWithGoogle,
} from '../firebase';
import {
  isDriverAudioUnlocked,
  onDriverAudioUnlockChange,
  playTestDriverAlert,
  startLoudDriverAlert,
  stopLoudDriverAlert,
  unlockDriverAudio,
} from '../lib/alertaChofer';
import { compressImageFileToDataUrl } from '../lib/fotoUtils';
import {
  buildGoogleMapsDirectionsUrl,
  buildWazeDirectionsUrl,
  calcularPrecioViaje,
  computeBearingDeg,
  fetchOsrmRoute,
  haversineDistanceKm,
  SAN_JOSE_COORDS,
  searchAddressNominatim,
} from '../lib/geo';
import {
  CHOFER_CONSTRAINTS,
  DEFAULT_TARIFAS,
  formatFechaHora,
  formatPrecioARS,
  normalizeZonaChofer,
  resolveViajeKilometros,
  resolveViajeMontos,
  resolveViajeTracking,
  TARIFAS_CONSTRAINTS,
  VIAJE_CONSTRAINTS,
  type Chofer,
  type Coords,
  type EstadoViaje,
  type TarifasConfig,
  type Viaje,
  type ZonaChofer,
} from '../types/viaje';
import { EstadoBadge } from './EstadoBadge';
import { MapaRuta } from './MapaRuta';
import { ViajeChatBox } from './ViajeChatBox';

interface PortalChoferesTabProps {
  user: User | null;
  authReady: boolean;
}

function mapViajeDoc(id: string, data: Record<string, unknown>): Viaje {
  const montos = resolveViajeMontos(data);
  const km = resolveViajeKilometros(data);
  const tracking = resolveViajeTracking(data);
  return {
    id,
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
    creadoEn: (data.creadoEn as Viaje['creadoEn']) ?? null,
    actualizadoEn: (data.actualizadoEn as Viaje['actualizadoEn']) ?? null,
  };
}

export function PortalChoferesTab({ user, authReady }: PortalChoferesTabProps) {
  const [chofer, setChofer] = useState<Chofer | null>(null);
  const [loadingPerfil, setLoadingPerfil] = useState(false);

  // Formulario de registro y edición del chofer
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [telefono, setTelefono] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [dni, setDni] = useState('');
  const [licencia, setLicencia] = useState('');
  const [modeloVehiculo, setModeloVehiculo] = useState('');
  const [patente, setPatente] = useState('');
  const [zona, setZona] = useState<ZonaChofer>('san_jose');
  const [fotoData, setFotoData] = useState('');
  const [procesandoFoto, setProcesandoFoto] = useState(false);
  const [fotoError, setFotoError] = useState<string | null>(null);
  const [editingPerfil, setEditingPerfil] = useState(false);
  const [togglingDisponible, setTogglingDisponible] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  // Viajes, alertas sonoras/vibración y conectividad
  const [tarifasVigentes, setTarifasVigentes] = useState<TarifasConfig>(DEFAULT_TARIFAS);
  const [viajesPendientes, setViajesPendientes] = useState<Viaje[]>([]);
  const [misViajesChofer, setMisViajesChofer] = useState<Viaje[]>([]);
  const [loadingViajes, setLoadingViajes] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [alertaSonoraActiva, setAlertaSonoraActiva] = useState(true);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(() =>
    isDriverAudioUnlocked()
  );
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [silencedAlertKeys, setSilencedAlertKeys] = useState<Record<string, boolean>>({});

  // GPS del chofer en tiempo real + Modo Viaje en Vivo
  const [viajeEnVivoId, setViajeEnVivoId] = useState<string | null>(null);
  const [fullScreenMap, setFullScreenMap] = useState(false);
  const [driverGps, setDriverGps] = useState<Coords | null>(null);
  const [driverHeading, setDriverHeading] = useState<number>(0);
  const [gpsEstado, setGpsEstado] = useState<'buscando' | 'activo' | 'error'>('buscando');
  const prevGpsRef = useRef<Coords | null>(null);
  const driverHeadingRef = useRef<number>(0);
  const lastBroadcastMsRef = useRef<number>(0);
  const [liveOriginCoords, setLiveOriginCoords] = useState<Coords | null>(null);
  const [liveDestCoords, setLiveDestCoords] = useState<Coords | null>(null);
  const [liveRouteCoords, setLiveRouteCoords] = useState<[number, number][]>([]);
  const [liveKmCalculados, setLiveKmCalculados] = useState<number>(0);

  const [confirmarFinViajeId, setConfirmarFinViajeId] = useState<string | null>(null);
  const [kmRecorridosInput, setKmRecorridosInput] = useState<string>('');
  const [kmError, setKmError] = useState<string | null>(null);
  const [ultimoViajeFinalizado, setUltimoViajeFinalizado] = useState<{
    nombre: string;
    km: number;
    base: number;
    adicional: number;
    total: number;
    metodoPago: string;
  } | null>(null);

  const [firestoreError, setFirestoreError] = useState<Error | null>(null);

  if (firestoreError) {
    throw firestoreError;
  }

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Desbloquear AudioContext y <audio> apenas el chofer interactúe en pantalla
  useEffect(() => {
    const unsubUnlock = onDriverAudioUnlockChange((unlocked) => {
      setAudioUnlocked(unlocked);
    });
    if (chofer?.estado !== 'aprobado') {
      return () => unsubUnlock();
    }
    const handleUnlock = () => {
      void unlockDriverAudio().then((ok) => {
        if (ok) setAudioUnlocked(true);
      });
    };
    window.addEventListener('pointerdown', handleUnlock, { passive: true });
    window.addEventListener('touchstart', handleUnlock, { passive: true });
    window.addEventListener('keydown', handleUnlock, { passive: true });
    return () => {
      unsubUnlock();
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('touchstart', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
      stopLoudDriverAlert();
    };
  }, [chofer?.estado]);

  // Escuchar perfil de chofer del usuario autenticado
  useEffect(() => {
    if (!authReady || !user) {
      setChofer(null);
      setLoadingPerfil(false);
      return;
    }

    setLoadingPerfil(true);
    const choferRef = doc(db, 'choferes', user.uid);
    const unsubscribe = onSnapshot(
      choferRef,
      { includeMetadataChanges: true },
      (docSnap) => {
        if (!docSnap.exists()) {
          setChofer(null);
        } else {
          const data = docSnap.data();
          setChofer({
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
            estado: (data.estado as Chofer['estado']) || 'pendiente',
            creadoEn: data.creadoEn ?? null,
            actualizadoEn: data.actualizadoEn ?? null,
          });
        }
        setLoadingPerfil(false);
      },
      (error) => {
        setLoadingPerfil(false);
        try {
          handleFirestoreError(error, OperationType.GET, `choferes/${user.uid}`);
        } catch (wrapped) {
          setFirestoreError(wrapped as Error);
        }
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  // Escuchar viajes pendientes y viajes asignados cuando el chofer está aprobado
  useEffect(() => {
    if (!authReady || !user || chofer?.estado !== 'aprobado') {
      setViajesPendientes([]);
      setMisViajesChofer([]);
      setLoadingViajes(false);
      return;
    }

    setLoadingViajes(true);
    const pendientesQuery = query(
      collection(db, 'viajes'),
      where('estado', '==', 'Pendiente')
    );
    const asignadosQuery = query(
      collection(db, 'viajes'),
      where('choferUid', '==', user.uid)
    );

    let loadedPendientes = false;
    let loadedAsignados = false;

    const unsubPendientes = onSnapshot(
      pendientesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => mapViajeDoc(d.id, d.data()))
          .filter((v) => !v.choferUid);
        list.sort((a, b) => {
          const tA = a.creadoEn ? a.creadoEn.toMillis() : Date.now();
          const tB = b.creadoEn ? b.creadoEn.toMillis() : Date.now();
          return tB - tA;
        });
        setViajesPendientes(list);
        loadedPendientes = true;
        if (loadedPendientes && loadedAsignados) setLoadingViajes(false);
      },
      (error) => {
        setLoadingViajes(false);
        try {
          handleFirestoreError(error, OperationType.LIST, 'viajes');
        } catch (wrapped) {
          setFirestoreError(wrapped as Error);
        }
      }
    );

    const unsubAsignados = onSnapshot(
      asignadosQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        const list = snapshot.docs.map((d) => mapViajeDoc(d.id, d.data()));
        list.sort((a, b) => {
          const tA = a.creadoEn ? a.creadoEn.toMillis() : Date.now();
          const tB = b.creadoEn ? b.creadoEn.toMillis() : Date.now();
          return tB - tA;
        });
        setMisViajesChofer(list);
        loadedAsignados = true;
        if (loadedPendientes && loadedAsignados) setLoadingViajes(false);
      },
      (error) => {
        setLoadingViajes(false);
        try {
          handleFirestoreError(error, OperationType.LIST, 'viajes');
        } catch (wrapped) {
          setFirestoreError(wrapped as Error);
        }
      }
    );

    return () => {
      unsubPendientes();
      unsubAsignados();
    };
  }, [authReady, user, chofer?.estado]);

  // Leer tarifas vigentes desde configuracion/tarifas cuando el chofer está aprobado
  useEffect(() => {
    if (!authReady || !user || chofer?.estado !== 'aprobado') return;

    const tarifasRef = doc(db, 'configuracion', 'tarifas');
    const unsubscribe = onSnapshot(
      tarifasRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          setTarifasVigentes({
            bajadaBandera: Math.max(
              TARIFAS_CONSTRAINTS.min,
              Math.min(
                TARIFAS_CONSTRAINTS.max,
                Number(data.bajadaBandera ?? DEFAULT_TARIFAS.bajadaBandera)
              )
            ),
            precioPorKm: Math.max(
              TARIFAS_CONSTRAINTS.min,
              Math.min(
                TARIFAS_CONSTRAINTS.max,
                Number(data.precioPorKm ?? DEFAULT_TARIFAS.precioPorKm)
              )
            ),
            comisionPorcentaje: Math.max(
              TARIFAS_CONSTRAINTS.comisionMin,
              Math.min(
                TARIFAS_CONSTRAINTS.comisionMax,
                Number(data.comisionPorcentaje ?? DEFAULT_TARIFAS.comisionPorcentaje)
              )
            ),
          });
        } else {
          setTarifasVigentes(DEFAULT_TARIFAS);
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
  }, [authReady, user, chofer?.estado]);

  // Seguir GPS del chofer de forma continua cuando está aprobado (para radio 2km/8km y envío en vivo)
  useEffect(() => {
    if (chofer?.estado !== 'aprobado') {
      setDriverGps(null);
      return;
    }

    if (!navigator.geolocation) {
      setGpsEstado('error');
      return;
    }

    setGpsEstado('buscando');
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsEstado('activo');
        const nextCoords: Coords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };

        let nextHeading = driverHeadingRef.current;
        if (
          typeof pos.coords.heading === 'number' &&
          Number.isFinite(pos.coords.heading) &&
          pos.coords.heading >= 0 &&
          pos.coords.heading <= 360
        ) {
          nextHeading = Math.round(pos.coords.heading);
        } else if (
          prevGpsRef.current &&
          (Math.abs(nextCoords.lat - prevGpsRef.current.lat) > 0.00003 ||
            Math.abs(nextCoords.lng - prevGpsRef.current.lng) > 0.00003)
        ) {
          nextHeading = Math.round(computeBearingDeg(prevGpsRef.current, nextCoords));
        }

        prevGpsRef.current = nextCoords;
        driverHeadingRef.current = nextHeading;
        setDriverGps(nextCoords);
        setDriverHeading(nextHeading);
      },
      () => {
        setGpsEstado('error');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [chofer?.estado]);

  const viajeEnCaminoActual =
    misViajesChofer.find((v) => v.id === viajeEnVivoId && v.estado === 'En camino') ||
    misViajesChofer.find((v) => v.estado === 'En camino') ||
    null;

  const viajeActivoParaTracking =
    viajeEnCaminoActual ||
    misViajesChofer.find((v) => v.estado === 'Pendiente') ||
    null;

  // Transmitir coordenadas en vivo del chofer hacia Firestore para el autito del pasajero
  useEffect(() => {
    if (!viajeActivoParaTracking || !driverGps) return;
    const now = Date.now();
    if (now - lastBroadcastMsRef.current < 4000) return;
    lastBroadcastMsRef.current = now;

    void updateDoc(doc(db, 'viajes', viajeActivoParaTracking.id), {
      choferCoords: driverGps,
      choferHeading: Math.max(0, Math.min(360, driverHeading)),
      actualizadoEn: serverTimestamp(),
    }).catch(() => {
      // Con baja señal se reintentará en la próxima lectura GPS
    });
  }, [viajeActivoParaTracking?.id, driverGps?.lat, driverGps?.lng, driverHeading]);

  // Calcular distancia al pasajero y radio de cobertura (2 km inicial -> 8 km tras 20s)
  const pedidosClasificados = useMemo(() => {
    const driverEnZonaLocal = driverGps
      ? haversineDistanceKm(driverGps, SAN_JOSE_COORDS) <= 25
      : false;

    return viajesPendientes.map((viaje) => {
      const distKm =
        driverGps && viaje.origenCoords
          ? Number(haversineDistanceKm(driverGps, viaje.origenCoords).toFixed(2))
          : null;
      const radioActivo = viaje.radio_busqueda_km >= 8 ? 8 : 2;
      const dentroDelRadio =
        !driverEnZonaLocal || distKm === null
          ? true
          : distKm <= Math.max(radioActivo, 2);
      const dentroDe8Km =
        !driverEnZonaLocal || distKm === null ? true : distKm <= 8;
      const alertKey = `${viaje.id}:${radioActivo}km`;
      return {
        viaje,
        distKm,
        radioActivo,
        dentroDelRadio,
        dentroDe8Km,
        alertKey,
      };
    });
  }, [viajesPendientes, driverGps]);

  const pedidosConAlertaActiva = useMemo(
    () =>
      chofer?.disponible === false
        ? []
        : pedidosClasificados.filter(
            (item) => item.dentroDelRadio && !silencedAlertKeys[item.alertKey]
          ),
    [chofer?.disponible, pedidosClasificados, silencedAlertKeys]
  );

  // Disparar sonido fuerte y vibración cuando hay pedido entrante sin silenciar y chofer disponible
  useEffect(() => {
    if (
      chofer?.estado !== 'aprobado' ||
      chofer?.disponible === false ||
      !alertaSonoraActiva ||
      pedidosConAlertaActiva.length === 0
    ) {
      stopLoudDriverAlert();
      return;
    }

    startLoudDriverAlert();
    return () => {
      stopLoudDriverAlert();
    };
  }, [
    chofer?.estado,
    chofer?.disponible,
    alertaSonoraActiva,
    pedidosConAlertaActiva.length,
    audioUnlocked,
  ]);

  // Resolver coordenadas y ruta OSRM del viaje "En camino"
  useEffect(() => {
    if (!viajeEnCaminoActual) {
      setLiveOriginCoords(null);
      setLiveDestCoords(null);
      setLiveRouteCoords([]);
      setLiveKmCalculados(0);
      return;
    }

    let cancelled = false;

    async function loadLiveRoute() {
      if (!viajeEnCaminoActual) return;
      let oCoords = viajeEnCaminoActual.origenCoords ?? null;
      let dCoords = viajeEnCaminoActual.destinoCoords ?? null;

      if (!oCoords && viajeEnCaminoActual.origen) {
        const res = await searchAddressNominatim(viajeEnCaminoActual.origen, SAN_JOSE_COORDS);
        if (res[0]) oCoords = { lat: res[0].lat, lng: res[0].lng };
      }
      if (!dCoords && viajeEnCaminoActual.destino) {
        const res = await searchAddressNominatim(viajeEnCaminoActual.destino, SAN_JOSE_COORDS);
        if (res[0]) dCoords = { lat: res[0].lat, lng: res[0].lng };
      }

      if (cancelled) return;
      setLiveOriginCoords(oCoords);
      setLiveDestCoords(dCoords);

      if (oCoords && dCoords) {
        const route = await fetchOsrmRoute(oCoords, dCoords);
        if (cancelled) return;
        setLiveRouteCoords(route.coordinates);
        setLiveKmCalculados(
          viajeEnCaminoActual.distanciaKm > 0
            ? viajeEnCaminoActual.distanciaKm
            : route.distanceKm
        );
      } else {
        setLiveRouteCoords([]);
        setLiveKmCalculados(viajeEnCaminoActual.distanciaKm || 0);
      }
    }

    void loadLiveRoute();

    return () => {
      cancelled = true;
    };
  }, [viajeEnCaminoActual]);

  async function handleFotoSelected(file: File | null) {
    if (!file) return;
    setFotoError(null);
    setProcesandoFoto(true);
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setFotoData(compressed);
    } catch (err) {
      setFotoError(
        err instanceof Error ? err.message : 'No se pudo procesar la foto.'
      );
    } finally {
      setProcesandoFoto(false);
    }
  }

  function abrirEdicionPerfil() {
    if (!chofer) return;
    setNombreCompleto(chofer.nombreCompleto);
    setTelefono(chofer.telefono);
    setWhatsapp(chofer.whatsapp || chofer.telefono);
    setDni(chofer.dni);
    setLicencia(chofer.licencia);
    setModeloVehiculo(chofer.modeloVehiculo);
    setPatente(chofer.patente);
    setZona(normalizeZonaChofer(chofer.zona));
    setFotoData(chofer.fotoData || '');
    setFotoError(null);
    setFormError(null);
    setEditingPerfil(true);
  }

  function validateApplication(): string | null {
    const nc = nombreCompleto.trim();
    const tel = telefono.trim();
    const wa = whatsapp.trim() || tel;
    const d = dni.trim();
    const lic = licencia.trim();
    const mod = modeloVehiculo.trim();
    const pat = patente.trim().toUpperCase();

    if (
      nc.length < CHOFER_CONSTRAINTS.nombreCompleto.minLength ||
      nc.length > CHOFER_CONSTRAINTS.nombreCompleto.maxLength
    ) {
      return `El nombre debe tener entre ${CHOFER_CONSTRAINTS.nombreCompleto.minLength} y ${CHOFER_CONSTRAINTS.nombreCompleto.maxLength} caracteres.`;
    }
    if (!CHOFER_CONSTRAINTS.dni.pattern.test(d)) {
      return 'Ingresá tu DNI válido (entre 6 y 15 dígitos).';
    }
    if (!CHOFER_CONSTRAINTS.telefono.pattern.test(tel)) {
      return 'Ingresá un celular válido (ej. 3838 567812).';
    }
    if (!CHOFER_CONSTRAINTS.whatsapp.pattern.test(wa)) {
      return 'Ingresá un número de WhatsApp válido (ej. 3838 567812).';
    }
    if (
      lic.length < CHOFER_CONSTRAINTS.licencia.minLength ||
      lic.length > CHOFER_CONSTRAINTS.licencia.maxLength
    ) {
      return `Ingresá tu número o categoría de carnet de conducir (entre ${CHOFER_CONSTRAINTS.licencia.minLength} y ${CHOFER_CONSTRAINTS.licencia.maxLength} caracteres).`;
    }
    if (
      mod.length < CHOFER_CONSTRAINTS.modeloVehiculo.minLength ||
      mod.length > CHOFER_CONSTRAINTS.modeloVehiculo.maxLength
    ) {
      return 'Ingresá el modelo del auto (ej. Toyota Corolla 2021).';
    }
    if (!CHOFER_CONSTRAINTS.patente.pattern.test(pat)) {
      return 'Ingresá una patente válida (ej. AB 123 CD o ABC 123).';
    }
    if (!fotoData) {
      return 'Subí o sacá una foto del auto para completar tu registro.';
    }
    if (!CHOFER_CONSTRAINTS.fotoData.pattern.test(fotoData)) {
      return 'La foto seleccionada no tiene un formato válido.';
    }
    return null;
  }

  async function handlePostulacionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const validationError = validateApplication();
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSubmitting(true);
    let activeUser = user;
    if (!activeUser) {
      try {
        activeUser = await signInWithGoogle(true);
      } catch {
        setSubmitting(false);
        setFormError('Debes iniciar sesión con Google para guardar tu perfil de chofer.');
        return;
      }
    }

    if (!activeUser.emailVerified) {
      setSubmitting(false);
      setFormError('Tu cuenta de Google debe tener el correo verificado.');
      return;
    }

    try {
      await commitWithLowSignalGrace(
        setDoc(doc(db, 'choferes', activeUser.uid), {
          uid: activeUser.uid,
          email: (activeUser.email || '').slice(0, 120),
          nombreCompleto: nombreCompleto.trim().slice(0, CHOFER_CONSTRAINTS.nombreCompleto.maxLength),
          telefono: telefono.trim().slice(0, CHOFER_CONSTRAINTS.telefono.maxLength),
          whatsapp: (whatsapp.trim() || telefono.trim()).slice(0, CHOFER_CONSTRAINTS.whatsapp.maxLength),
          dni: dni.trim().slice(0, CHOFER_CONSTRAINTS.dni.maxLength),
          licencia: licencia.trim().slice(0, CHOFER_CONSTRAINTS.licencia.maxLength),
          modeloVehiculo: modeloVehiculo.trim().slice(0, CHOFER_CONSTRAINTS.modeloVehiculo.maxLength),
          patente: patente.trim().toUpperCase().slice(0, CHOFER_CONSTRAINTS.patente.maxLength),
          fotoData: fotoData.slice(0, CHOFER_CONSTRAINTS.fotoData.maxLength),
          disponible: true,
          zona,
          rol: 'chofer',
          estado: 'pendiente',
          creadoEn: serverTimestamp(),
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.CREATE,
        `choferes/${activeUser.uid}`
      );
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGuardarPerfilEditado(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !chofer) return;
    setFormError(null);

    const validationError = validateApplication();
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      await commitWithLowSignalGrace(
        updateDoc(doc(db, 'choferes', user.uid), {
          nombreCompleto: nombreCompleto.trim().slice(0, CHOFER_CONSTRAINTS.nombreCompleto.maxLength),
          telefono: telefono.trim().slice(0, CHOFER_CONSTRAINTS.telefono.maxLength),
          whatsapp: (whatsapp.trim() || telefono.trim()).slice(0, CHOFER_CONSTRAINTS.whatsapp.maxLength),
          dni: dni.trim().slice(0, CHOFER_CONSTRAINTS.dni.maxLength),
          licencia: licencia.trim().slice(0, CHOFER_CONSTRAINTS.licencia.maxLength),
          modeloVehiculo: modeloVehiculo.trim().slice(0, CHOFER_CONSTRAINTS.modeloVehiculo.maxLength),
          patente: patente.trim().toUpperCase().slice(0, CHOFER_CONSTRAINTS.patente.maxLength),
          fotoData: fotoData.slice(0, CHOFER_CONSTRAINTS.fotoData.maxLength),
          disponible: chofer.disponible,
          zona,
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `choferes/${user.uid}`
      );
      setEditingPerfil(false);
      setActionFeedback('Tus datos y foto del auto quedaron guardados.');
      window.setTimeout(() => setActionFeedback(null), 4000);
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleDisponible() {
    if (!user || !chofer || chofer.estado === 'rechazado') return;
    void unlockDriverAudio();
    const nextDisponible = !chofer.disponible;
    if (!nextDisponible) {
      stopLoudDriverAlert();
    }
    setTogglingDisponible(true);
    try {
      await commitWithLowSignalGrace(
        updateDoc(doc(db, 'choferes', user.uid), {
          disponible: nextDisponible,
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `choferes/${user.uid}`
      );
      setActionFeedback(
        nextDisponible
          ? 'Ahora estás DISPONIBLE para recibir viajes.'
          : 'Pasaste a NO DISPONIBLE. Se silenciaron las alertas.'
      );
      window.setTimeout(() => setActionFeedback(null), 3500);
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setTogglingDisponible(false);
    }
  }

  async function handleAceptarViaje(viaje: Viaje, alertKey?: string) {
    if (!user || !chofer) return;
    if (chofer.estado !== 'aprobado') return;
    if (!chofer.disponible) {
      setActionFeedback('Activá primero el botón "Disponible" para poder tomar viajes.');
      window.setTimeout(() => setActionFeedback(null), 3500);
      return;
    }
    stopLoudDriverAlert();
    if (alertKey) {
      setSilencedAlertKeys((prev) => ({ ...prev, [alertKey]: true }));
    }
    setActionBusyId(viaje.id);
    setActionFeedback(null);

    const etiquetaChofer = `${chofer.nombreCompleto} (${chofer.patente})`.slice(
      0,
      VIAJE_CONSTRAINTS.movil.maxLength
    );
    const autoChofer = `${chofer.modeloVehiculo} · ${chofer.patente}`.slice(0, 100);

    try {
      await commitWithLowSignalGrace(
        updateDoc(doc(db, 'viajes', viaje.id), {
          choferUid: user.uid,
          movil: etiquetaChofer,
          choferTelefono: chofer.telefono.slice(0, 30),
          choferAuto: autoChofer,
          choferFoto: (chofer.fotoData || '').slice(0, CHOFER_CONSTRAINTS.fotoData.maxLength),
          choferCoords: driverGps ?? null,
          choferHeading: Math.max(0, Math.min(360, driverHeading)),
          estado: 'Pendiente',
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `viajes/${viaje.id}`
      );
      setActionFeedback(
        `Aceptaste el viaje de ${viaje.nombre} (${viaje.metodo_pago}). Ya podés chatear abajo o tocar "Comenzar viaje".`
      );
      window.setTimeout(() => setActionFeedback(null), 4500);
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setActionBusyId(null);
    }
  }

  function silenciarAlerta(alertKey: string) {
    stopLoudDriverAlert();
    setSilencedAlertKeys((prev) => ({ ...prev, [alertKey]: true }));
  }

  async function handleComenzarViaje(viaje: Viaje) {
    setActionBusyId(viaje.id);
    setActionFeedback(null);
    try {
      await commitWithLowSignalGrace(
        updateDoc(doc(db, 'viajes', viaje.id), {
          estado: 'En camino',
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `viajes/${viaje.id}`
      );
      setViajeEnVivoId(viaje.id);
      setFullScreenMap(true);
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleFinalizarViaje(
    viaje: Viaje,
    kmFinal: number,
    montoBaseFinal: number,
    montoTotalFinal: number
  ) {
    setActionBusyId(viaje.id);
    setActionFeedback(null);
    const kmClamped = Math.max(
      0,
      Math.min(VIAJE_CONSTRAINTS.distanciaKm.max, Number(kmFinal.toFixed(2)))
    );
    const baseClamped = Math.max(0, Math.min(VIAJE_CONSTRAINTS.valor.max, montoBaseFinal));
    const totalClamped = Math.max(
      0,
      Math.min(VIAJE_CONSTRAINTS.valor.max, baseClamped + viaje.adicional_monto)
    );
    try {
      await commitWithLowSignalGrace(
        updateDoc(doc(db, 'viajes', viaje.id), {
          estado: 'Finalizado',
          distanciaKm: kmClamped,
          kilometros_recorridos: kmClamped,
          monto_base: baseClamped,
          adicional_monto: viaje.adicional_monto,
          monto_total: totalClamped,
          valor: totalClamped,
          choferCoords: driverGps ?? null,
          choferHeading: Math.max(0, Math.min(360, driverHeading)),
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `viajes/${viaje.id}`
      );
      setConfirmarFinViajeId(null);
      setKmRecorridosInput('');
      setKmError(null);
      setFullScreenMap(false);
      setViajeEnVivoId(null);
      setUltimoViajeFinalizado({
        nombre: viaje.nombre,
        km: kmClamped,
        base: baseClamped,
        adicional: viaje.adicional_monto,
        total: totalClamped,
        metodoPago: viaje.metodo_pago,
      });
      setActionFeedback(
        `Viaje finalizado (${kmClamped} km · ${viaje.metodo_pago}) · Total final: ${formatPrecioARS(totalClamped)}.`
      );
      window.setTimeout(() => setActionFeedback(null), 6000);
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleSignInClick() {
    setAuthError(null);
    try {
      await signInWithGoogle(true);
    } catch {
      setAuthError('No se pudo completar el inicio de sesión con Google.');
    }
  }

  if (!authReady || loadingPerfil) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-10">
        <div className="max-w-xl mx-auto h-48 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-12">
        <div className="max-w-lg mx-auto bg-white border border-slate-200 rounded-xl p-8 text-center">
          <div className="w-11 h-11 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto mb-4">
            <Car className="w-5 h-5" aria-hidden="true" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Portal Choferes
          </h1>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            Inicia sesión con Google para postularte como chofer de Remis San Roque o recibir pedidos con alerta sonora.
          </p>
          {authError && <p className="text-xs text-red-700 mt-3">{authError}</p>}
          <button
            type="button"
            onClick={handleSignInClick}
            className="mt-6 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Ingresar con Google</span>
          </button>
        </div>
      </div>
    );
  }

  if (!chofer || editingPerfil) {
    const esEdicion = Boolean(chofer && editingPerfil);
    return (
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4 mb-6">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                {esEdicion ? 'Editar ficha de chofer' : 'Registro de Chofer'}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                {esEdicion
                  ? 'Actualizá tus datos, documento, carnet de conducir, auto, patente o foto del auto. Todo queda guardado sin perder tu historial.'
                  : 'Completá tu nombre y apellido, número de documento, carnet de conducir, celular, auto, patente y foto del auto para sumarte a Remis San Roque.'}
              </p>
            </div>
            {esEdicion && (
              <button
                type="button"
                onClick={() => setEditingPerfil(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer shrink-0"
              >
                Cancelar
              </button>
            )}
          </div>

          <form
            onSubmit={esEdicion ? handleGuardarPerfilEditado : handlePostulacionSubmit}
            className="space-y-4"
            noValidate
          >
            {/* Grupo / Zona del chofer */}
            <div className="space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                ¿De dónde sos? *
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  aria-pressed={zona === 'san_jose'}
                  onClick={() => setZona('san_jose')}
                  className={`min-h-[52px] px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
                    zona === 'san_jose'
                      ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                      : 'bg-white text-slate-900 border-slate-200 hover:border-emerald-600'
                  }`}
                >
                  <span className="block text-sm font-bold">
                    Remisero de San José
                  </span>
                  <span
                    className={`block text-[11px] ${
                      zona === 'san_jose' ? 'text-emerald-100' : 'text-slate-500'
                    }`}
                  >
                    Base San José · Ruta 40
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={zona === 'santa_maria'}
                  onClick={() => setZona('santa_maria')}
                  className={`min-h-[52px] px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
                    zona === 'santa_maria'
                      ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                      : 'bg-white text-slate-900 border-slate-200 hover:border-slate-500'
                  }`}
                >
                  <span className="block text-sm font-bold">
                    Chofer de Santa María
                  </span>
                  <span
                    className={`block text-[11px] ${
                      zona === 'santa_maria' ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    Base Ciudad de Santa María
                  </span>
                </button>
              </div>
            </div>

            {/* Foto del auto */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center gap-4">
              {fotoData ? (
                <div className="relative w-24 h-24 shrink-0">
                  <img
                    src={fotoData}
                    alt="Foto del auto"
                    referrerPolicy="no-referrer"
                    className="w-24 h-24 rounded-xl object-cover border border-slate-300"
                  />
                  <button
                    type="button"
                    onClick={() => setFotoData('')}
                    aria-label="Quitar foto del auto"
                    className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center shadow cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="w-24 h-24 rounded-xl bg-slate-200 text-slate-500 flex items-center justify-center shrink-0">
                  <Camera className="w-7 h-7" aria-hidden="true" />
                </div>
              )}

              <div className="flex-1 space-y-1.5">
                <p className="text-sm font-semibold text-slate-900">
                  Foto del auto *
                </p>
                <p className="text-xs text-slate-600">
                  Sacá o elegí una foto clara de tu vehículo. Se comprime automáticamente para cargar rápido incluso con poca señal.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <label className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer transition-colors">
                    <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      {procesandoFoto
                        ? 'Procesando foto...'
                        : fotoData
                          ? 'Cambiar foto del auto'
                          : 'Sacar o elegir foto del auto'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      disabled={procesandoFoto}
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        void handleFotoSelected(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                {fotoError && (
                  <p role="alert" className="text-xs text-red-700 font-medium">
                    {fotoError}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="chofer-nombre"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Nombre y apellido *
                </label>
                <div className="relative">
                  <UserIcon
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="chofer-nombre"
                    type="text"
                    required
                    maxLength={CHOFER_CONSTRAINTS.nombreCompleto.maxLength}
                    value={nombreCompleto}
                    onChange={(e) => setNombreCompleto(e.target.value)}
                    placeholder="Ej. Carlos Mendoza"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="chofer-dni"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Número de documento (DNI) *
                </label>
                <div className="relative">
                  <CreditCard
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="chofer-dni"
                    type="text"
                    required
                    maxLength={CHOFER_CONSTRAINTS.dni.maxLength}
                    value={dni}
                    onChange={(e) => setDni(e.target.value)}
                    placeholder="Ej. 34.567.890"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="chofer-telefono"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Celular *
                </label>
                <div className="relative">
                  <Phone
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="chofer-telefono"
                    type="tel"
                    required
                    maxLength={CHOFER_CONSTRAINTS.telefono.maxLength}
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                    placeholder="Ej. 3838 567812"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="chofer-whatsapp"
                    className="block text-sm font-medium text-slate-700"
                  >
                    WhatsApp <span className="text-xs font-normal text-slate-500">(opcional si es el mismo celular)</span>
                  </label>
                  {telefono.trim().length >= 6 && whatsapp.trim() !== telefono.trim() && (
                    <button
                      type="button"
                      onClick={() => setWhatsapp(telefono.trim())}
                      className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer shrink-0"
                    >
                      Copiar celular
                    </button>
                  )}
                </div>
                <div className="relative">
                  <MessageCircle
                    className="w-4 h-4 text-emerald-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="chofer-whatsapp"
                    type="tel"
                    maxLength={CHOFER_CONSTRAINTS.whatsapp.maxLength}
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="Ej. 3838 567812"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="chofer-vehiculo"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Auto (marca y modelo) *
                </label>
                <div className="relative">
                  <Car
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="chofer-vehiculo"
                    type="text"
                    required
                    maxLength={CHOFER_CONSTRAINTS.modeloVehiculo.maxLength}
                    value={modeloVehiculo}
                    onChange={(e) => setModeloVehiculo(e.target.value)}
                    placeholder="Ej. Chevrolet Prisma 2020 Blanco"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="chofer-patente"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Patente *
                </label>
                <input
                  id="chofer-patente"
                  type="text"
                  required
                  maxLength={CHOFER_CONSTRAINTS.patente.maxLength}
                  value={patente}
                  onChange={(e) => setPatente(e.target.value.toUpperCase())}
                  placeholder="Ej. AE 456 FG"
                  className="w-full px-3.5 py-2.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors"
                />
              </div>
            </div>

            <div className="pt-1 border-t border-slate-100">
              <label
                htmlFor="chofer-licencia"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Carnet de conducir *
              </label>
              <div className="relative">
                <FileBadge2
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="chofer-licencia"
                  type="text"
                  required
                  maxLength={CHOFER_CONSTRAINTS.licencia.maxLength}
                  value={licencia}
                  onChange={(e) => setLicencia(e.target.value)}
                  placeholder="Ej. N° 34567890 - Cat. D1 Profesional"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 transition-colors"
                />
              </div>
            </div>

            {formError && (
              <div
                role="alert"
                className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg"
              >
                {formError}
              </div>
            )}

            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting || procesandoFoto}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-700/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {submitting
                    ? 'Guardando...'
                    : esEdicion
                      ? 'Guardar cambios'
                      : 'Enviar registro de chofer'}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (chofer.estado !== 'aprobado') {
    const esPausado = chofer.estado === 'pausado';
    const esRechazado = chofer.estado === 'rechazado';
    return (
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <div className="max-w-lg mx-auto bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="text-center space-y-2">
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center mx-auto ${
                esPausado
                  ? 'bg-amber-50 text-amber-700'
                  : esRechazado
                    ? 'bg-red-50 text-red-700'
                    : 'bg-amber-50 text-amber-700'
              }`}
            >
              {esPausado ? (
                <PauseCircle className="w-6 h-6" aria-hidden="true" />
              ) : esRechazado ? (
                <ShieldAlert className="w-6 h-6" aria-hidden="true" />
              ) : (
                <Clock className="w-6 h-6" aria-hidden="true" />
              )}
            </div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              {esPausado
                ? 'Cuenta pausada por el dueño'
                : esRechazado
                  ? 'Cuenta de chofer deshabilitada'
                  : 'Pendiente por aprobar'}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {esPausado
                ? 'El dueño pausó temporalmente tu cuenta. Tus datos, auto, foto y todo tu historial de viajes siguen guardados; mientras estés pausado no te llegarán viajes.'
                : esRechazado
                  ? 'Tu perfil quedó en pausa por la administración. Tus datos siguen guardados; comunicate con Jesus para reanudar.'
                  : isOperatorUser(user)
                    ? 'Estás registrado con la cuenta del dueño. Entrá a "Panel del Dueño" arriba para aprobarte con un toque.'
                    : 'Tu registro está pendiente de aprobación. Hasta que te aprueben por WhatsApp, no te van a llegar viajes.'}
            </p>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-start gap-3.5">
            {chofer.fotoData ? (
              <img
                src={chofer.fotoData}
                alt={`Foto del auto de ${chofer.nombreCompleto}`}
                referrerPolicy="no-referrer"
                className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-20 h-20 rounded-xl bg-slate-200 text-slate-500 flex items-center justify-center shrink-0">
                <Car className="w-6 h-6" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0 text-xs space-y-1">
              <p className="font-display text-sm font-bold text-slate-900 truncate">
                {chofer.nombreCompleto}
              </p>
              <p className="text-[11px] font-semibold text-emerald-800">
                {normalizeZonaChofer(chofer.zona) === 'santa_maria'
                  ? 'Chofer de Santa María'
                  : 'Remisero de San José'}
              </p>
              <p className="text-slate-700 font-medium truncate">
                {chofer.modeloVehiculo} · <span className="font-mono font-bold">{chofer.patente}</span>
              </p>
              {chofer.dni && (
                <p className="text-slate-600 font-mono tabular-nums">DNI: {chofer.dni}</p>
              )}
              <p className="text-slate-600 font-mono tabular-nums">Cel: {chofer.telefono}</p>
              <p className="text-emerald-700 font-mono tabular-nums">
                WhatsApp: {chofer.whatsapp || chofer.telefono}
              </p>
            </div>
          </div>

          {!esRechazado && (
            <button
              type="button"
              onClick={abrirEdicionPerfil}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              <Edit3 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Editar datos o foto del auto</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const viajesAceptadosPendientes = misViajesChofer.filter(
    (v) => v.estado === 'Pendiente'
  );
  const viajesEnCamino = misViajesChofer.filter((v) => v.estado === 'En camino');
  const viajesFinalizados = misViajesChofer
    .filter((v) => v.estado === 'Finalizado')
    .slice(0, 5);

  const kmViajeEnVivo = viajeEnCaminoActual
    ? liveKmCalculados > 0
      ? liveKmCalculados
      : viajeEnCaminoActual.distanciaKm
    : 0;
  const montoBaseViajeEnVivo = viajeEnCaminoActual
    ? kmViajeEnVivo > 0
      ? calcularPrecioViaje(kmViajeEnVivo, tarifasVigentes)
      : viajeEnCaminoActual.monto_base
    : 0;
  const adicionalViajeEnVivo = viajeEnCaminoActual?.adicional_monto ?? 0;
  const precioOficialViajeEnVivo = montoBaseViajeEnVivo + adicionalViajeEnVivo;

  const alertaEntrantePrincipal = pedidosConAlertaActiva[0] || null;

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {!isOnline && (
        <div
          role="status"
          className="px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2 text-xs text-amber-900"
        >
          <WifiOff className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
          <span>
            Poca señal / Sin conexión: podés finalizar o actualizar viajes y se sincronizarán apenas vuelva la red.
          </span>
        </div>
      )}

      {alertaSonoraActiva && !audioUnlocked && (
        <button
          type="button"
          onClick={() => void playTestDriverAlert()}
          className="w-full px-4 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
        >
          <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Tocá aquí para activar el timbre fuerte y vibración en este celular</span>
        </button>
      )}

      {/* Alerta urgente entrante con sonido fuerte + vibración */}
      {alertaEntrantePrincipal && (
        <section
          role="alert"
          aria-label="Nuevo pedido entrante"
          className="bg-slate-900 text-white border-2 border-amber-400 rounded-2xl p-5 space-y-4 shadow-lg"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
                <BellRing className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-bold text-amber-300">
                  ¡NUEVO PEDIDO DE REMÍS!
                  {alertaEntrantePrincipal.radioActivo >= 8
                    ? ' · Búsqueda ampliada (8 km)'
                    : ' · Radio cercano (2 km)'}
                </p>
                <p className="font-display text-base font-bold text-white">
                  {alertaEntrantePrincipal.viaje.nombre}
                  {alertaEntrantePrincipal.distKm !== null
                    ? ` · a ${alertaEntrantePrincipal.distKm} km`
                    : ''}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => silenciarAlerta(alertaEntrantePrincipal.alertKey)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
            >
              Silenciar
            </button>
          </div>

          <div className="text-xs space-y-1 text-slate-200">
            <p>
              <span className="text-slate-400">Origen:</span>{' '}
              <span className="font-semibold text-white">
                {alertaEntrantePrincipal.viaje.origen}
              </span>
            </p>
            <p>
              <span className="text-slate-400">Destino:</span>{' '}
              <span className="font-semibold text-white">
                {alertaEntrantePrincipal.viaje.destino}
              </span>
            </p>
            <p className="font-mono tabular-nums text-emerald-300 pt-1">
              Pago: {alertaEntrantePrincipal.viaje.metodo_pago}
              {alertaEntrantePrincipal.viaje.adicional_monto > 0
                ? ` · +${formatPrecioARS(alertaEntrantePrincipal.viaje.adicional_monto)} adicional`
                : ''}
            </p>
          </div>

          <button
            type="button"
            disabled={actionBusyId === alertaEntrantePrincipal.viaje.id}
            onClick={() =>
              handleAceptarViaje(
                alertaEntrantePrincipal.viaje,
                alertaEntrantePrincipal.alertKey
              )
            }
            className="w-full min-h-[48px] px-5 py-3 text-sm font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
          >
            {actionBusyId === alertaEntrantePrincipal.viaje.id
              ? 'Aceptando...'
              : 'Aceptar viaje ahora'}
          </button>
        </section>
      )}

      {/* Vista destacada / pantalla completa de Viaje en Vivo sobre San José 3D */}
      {viajeEnCaminoActual && (
        <section
          aria-label="Navegación de viaje en vivo"
          className={
            fullScreenMap
              ? 'fixed inset-0 z-50 bg-slate-50 flex flex-col overflow-y-auto'
              : 'bg-white border border-slate-200 rounded-xl overflow-hidden'
          }
        >
          <div className="bg-slate-900 text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-emerald-300 font-medium">
                Viaje en curso · {viajeEnCaminoActual.nombre} · {viajeEnCaminoActual.metodo_pago}
              </p>
              <p className="font-display text-sm sm:text-base font-bold truncate">
                {viajeEnCaminoActual.origen} → {viajeEnCaminoActual.destino}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setFullScreenMap(!fullScreenMap)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-white rounded-lg transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              {fullScreenMap ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Minimizar</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Pantalla completa</span>
                </>
              )}
            </button>
          </div>

          <div
            className={
              fullScreenMap
                ? 'flex-1 flex flex-col p-4 sm:p-6 gap-4 max-w-4xl w-full mx-auto'
                : 'p-4 sm:p-5 space-y-4'
            }
          >
            <div className={fullScreenMap ? 'flex-1 min-h-[320px] relative' : 'relative'}>
              <MapaRuta
                center={driverGps || liveOriginCoords || SAN_JOSE_COORDS}
                origenCoords={liveOriginCoords}
                destinoCoords={liveDestCoords}
                driverCoords={driverGps}
                driverHeading={driverHeading}
                showRuta40CarPreview={!driverGps}
                routeCoordinates={liveRouteCoords}
                className={fullScreenMap ? 'h-full min-h-[320px] w-full' : 'h-72 sm:h-80 w-full'}
              />
            </div>

            <div className="bg-slate-900 text-white rounded-xl p-5 grid grid-cols-2 gap-4 items-center">
              <div>
                <p className="text-xs text-slate-300">Distancia del recorrido</p>
                <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums mt-0.5">
                  {kmViajeEnVivo > 0 ? `${kmViajeEnVivo} km` : 'Al finalizar'}
                </p>
                <p className="text-[11px] text-slate-400 mt-1 inline-flex items-center gap-1">
                  <LocateFixed className="w-3 h-3 text-sky-400 shrink-0" aria-hidden="true" />
                  <span>
                    {gpsEstado === 'activo'
                      ? 'GPS en vivo activo'
                      : gpsEstado === 'buscando'
                        ? 'Buscando señal GPS...'
                        : 'GPS no disponible'}
                  </span>
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-medium text-emerald-300">
                  {kmViajeEnVivo > 0 ? 'PRECIO TOTAL ESTIMADO' : 'TARIFA VIGENTE'}
                </p>
                <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-white mt-0.5">
                  {kmViajeEnVivo > 0
                    ? formatPrecioARS(precioOficialViajeEnVivo)
                    : `${formatPrecioARS(tarifasVigentes.precioPorKm)}/km`}
                </p>
                <p className="text-[11px] text-sky-300 font-semibold mt-1">
                  Cobro: {viajeEnCaminoActual.metodo_pago}
                </p>
                {adicionalViajeEnVivo > 0 ? (
                  <p className="text-xs font-semibold text-amber-300 font-mono tabular-nums mt-0.5">
                    Incluye +{formatPrecioARS(adicionalViajeEnVivo)} de adicional
                  </p>
                ) : null}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 text-xs">
                <p className="text-slate-700">
                  Pasajero:{' '}
                  <span className="font-semibold text-slate-900">
                    {viajeEnCaminoActual.nombre}
                  </span>
                </p>
                <a
                  href={`tel:${viajeEnCaminoActual.telefono}`}
                  className="inline-flex items-center gap-1.5 font-mono tabular-nums text-emerald-700 font-medium hover:underline"
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Llamar al {viajeEnCaminoActual.telefono}</span>
                </a>
                {viajeEnCaminoActual.notas && (
                  <p className="text-slate-600">Notas: {viajeEnCaminoActual.notas}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={buildGoogleMapsDirectionsUrl(
                    driverGps || liveOriginCoords,
                    liveDestCoords,
                    viajeEnCaminoActual.origen,
                    viajeEnCaminoActual.destino
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>Abrir en Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </a>
                <a
                  href={buildWazeDirectionsUrl(liveDestCoords, viajeEnCaminoActual.destino)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>Waze</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>

            <ViajeChatBox
              viaje={viajeEnCaminoActual}
              currentUserUid={user.uid}
              currentUserRole="chofer"
              currentUserName={chofer.nombreCompleto}
              otherPartyLabel={`Pasajero · ${viajeEnCaminoActual.nombre}`}
              defaultOpen
            />

            {confirmarFinViajeId === viajeEnCaminoActual.id ? (
              (() => {
                const kmParsed = Number(String(kmRecorridosInput).replace(',', '.'));
                const kmValido =
                  Number.isFinite(kmParsed) && kmParsed > 0
                    ? Number(kmParsed.toFixed(2))
                    : 0;
                const baseCalculada =
                  kmValido > 0 ? calcularPrecioViaje(kmValido, tarifasVigentes) : 0;
                const totalCalculado = baseCalculada + adicionalViajeEnVivo;

                return (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div>
                      <h3 className="font-display text-base font-bold text-slate-900">
                        Confirmar kilómetros recorridos
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Ingresá o confirmá la distancia total del viaje (ej. 9 o 9.5) para calcular el importe a {formatPrecioARS(tarifasVigentes.precioPorKm)}/km. Cobro por {viajeEnCaminoActual.metodo_pago}.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="chofer-km-recorridos"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Kilómetros recorridos
                      </label>
                      <input
                        id="chofer-km-recorridos"
                        type="number"
                        inputMode="decimal"
                        step="0.1"
                        min="0.1"
                        max={VIAJE_CONSTRAINTS.distanciaKm.max}
                        value={kmRecorridosInput}
                        onChange={(e) => {
                          setKmRecorridosInput(e.target.value);
                          setKmError(null);
                        }}
                        placeholder="Ej. 9 o 9.5"
                        className="w-full px-3.5 py-2.5 text-base font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-emerald-700"
                      />
                    </div>

                    <div className="bg-slate-900 text-white rounded-lg p-4 space-y-1.5 text-xs font-mono tabular-nums">
                      <div className="flex items-center justify-between text-slate-300">
                        <span>
                          {kmValido > 0
                            ? `${kmValido} km × ${formatPrecioARS(tarifasVigentes.precioPorKm)}/km`
                            : `Tarifa: ${formatPrecioARS(tarifasVigentes.precioPorKm)}/km`}
                          {tarifasVigentes.bajadaBandera > 0
                            ? ` + ${formatPrecioARS(tarifasVigentes.bajadaBandera)} baj.`
                            : ''}
                        </span>
                        <span>{formatPrecioARS(baseCalculada)}</span>
                      </div>
                      {adicionalViajeEnVivo > 0 && (
                        <div className="flex items-center justify-between text-amber-300">
                          <span>Adicional del cliente</span>
                          <span>+{formatPrecioARS(adicionalViajeEnVivo)}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-sky-300">
                        <span>Forma de pago</span>
                        <span>{viajeEnCaminoActual.metodo_pago}</span>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-700 text-base font-bold text-white">
                        <span className="font-sans text-xs font-semibold text-emerald-300">
                          TOTAL FINAL A COBRAR
                        </span>
                        <span>{formatPrecioARS(totalCalculado)}</span>
                      </div>
                    </div>

                    {kmError && (
                      <p role="alert" className="text-xs text-red-700 font-medium">
                        {kmError}
                      </p>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmarFinViajeId(null);
                          setKmError(null);
                        }}
                        className="sm:w-1/3 min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Volver
                      </button>
                      <button
                        type="button"
                        disabled={actionBusyId === viajeEnCaminoActual.id}
                        onClick={() => {
                          if (kmValido <= 0) {
                            setKmError(
                              'Ingresá los kilómetros recorridos (mayor a 0) para calcular el importe final.'
                            );
                            return;
                          }
                          void handleFinalizarViaje(
                            viajeEnCaminoActual,
                            kmValido,
                            baseCalculada,
                            totalCalculado
                          );
                        }}
                        className="sm:w-2/3 min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm sm:text-base font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                        <span>
                          {actionBusyId === viajeEnCaminoActual.id
                            ? 'Guardando viaje...'
                            : 'Confirmar y Finalizar viaje'}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : (
              <button
                type="button"
                disabled={actionBusyId === viajeEnCaminoActual.id}
                onClick={() => {
                  setKmRecorridosInput(kmViajeEnVivo > 0 ? String(kmViajeEnVivo) : '');
                  setKmError(null);
                  setConfirmarFinViajeId(viajeEnCaminoActual.id);
                }}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm sm:text-base font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Finalizar viaje</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Encabezado del chofer con foto + Botón Disponible / No Disponible + Alerta sonora */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {chofer.fotoData ? (
              <img
                src={chofer.fotoData}
                alt={chofer.nombreCompleto}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <UserIcon className="w-6 h-6" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-emerald-700">Chofer habilitado</p>
              <h1 className="font-display text-xl font-bold text-slate-900 mt-0.5 truncate">
                {chofer.nombreCompleto}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums truncate">
                {chofer.modeloVehiculo} · {chofer.patente} · {chofer.telefono}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={togglingDisponible}
            onClick={() => void handleToggleDisponible()}
            className={`min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold rounded-xl border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              chofer.disponible
                ? 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800 shadow-xs'
                : 'bg-slate-200 text-slate-800 border-slate-300 hover:bg-slate-300'
            }`}
          >
            <Power className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{chofer.disponible ? 'Disponible' : 'No Disponible'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void unlockDriverAudio();
              setAlertaSonoraActiva((prev) => {
                if (prev) stopLoudDriverAlert();
                return !prev;
              });
            }}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              alertaSonoraActiva
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {alertaSonoraActiva ? (
              <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{alertaSonoraActiva ? 'Sonido y vibración ON' : 'Alerta silenciada'}</span>
          </button>

          <button
            type="button"
            onClick={() => void playTestDriverAlert()}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <BellRing className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Probar sonido</span>
          </button>

          <button
            type="button"
            onClick={abrirEdicionPerfil}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Edit3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Editar datos / foto</span>
          </button>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-sans text-slate-500">Tarifa vigente:</span>
            <span>Bajada {formatPrecioARS(tarifasVigentes.bajadaBandera)}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>{formatPrecioARS(tarifasVigentes.precioPorKm)}/km</span>
          </div>
          <span>
            {viajesPendientes.length} disponibles ·{' '}
            {viajesAceptadosPendientes.length + viajesEnCamino.length} asignados
          </span>
        </div>
      </div>

      {actionFeedback && (
        <div
          role="status"
          className="p-3.5 text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>{actionFeedback}</span>
        </div>
      )}

      {ultimoViajeFinalizado && (
        <section
          aria-label="Resumen del último viaje finalizado"
          className="bg-slate-900 text-white rounded-xl p-5 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-emerald-300">
                Viaje finalizado · {ultimoViajeFinalizado.nombre} · {ultimoViajeFinalizado.metodoPago}
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                Total final: {formatPrecioARS(ultimoViajeFinalizado.total)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setUltimoViajeFinalizado(null)}
              className="px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
            >
              Cerrar
            </button>
          </div>
          <div className="pt-2.5 border-t border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-300">
            <span>{ultimoViajeFinalizado.km} km recorridos</span>
            <span>Base: {formatPrecioARS(ultimoViajeFinalizado.base)}</span>
            {ultimoViajeFinalizado.adicional > 0 && (
              <span className="text-amber-300">
                Adicional: +{formatPrecioARS(ultimoViajeFinalizado.adicional)}
              </span>
            )}
          </div>
        </section>
      )}

      {/* Viajes aceptados listos para "Comenzar viaje" */}
      {viajesAceptadosPendientes.length > 0 && (
        <section aria-labelledby="chofer-aceptados-titulo" className="space-y-3">
          <h2
            id="chofer-aceptados-titulo"
            className="font-display text-base font-bold text-slate-900"
          >
            Tus viajes aceptados
          </h2>
          {viajesAceptadosPendientes.map((viaje) => {
            const busy = actionBusyId === viaje.id;
            const montoBase =
              viaje.distanciaKm > 0
                ? calcularPrecioViaje(viaje.distanciaKm, tarifasVigentes)
                : viaje.monto_base;
            const precioTotal = montoBase + viaje.adicional_monto;
            return (
              <article
                key={viaje.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-base font-bold text-slate-900">
                      {viaje.nombre}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-0.5">
                      <a
                        href={`tel:${viaje.telefono}`}
                        className="inline-flex items-center gap-1.5 text-sm font-mono tabular-nums text-emerald-700 hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{viaje.telefono}</span>
                      </a>
                      <span className="text-xs font-semibold text-sky-700 inline-flex items-center gap-1">
                        {viaje.metodo_pago === 'Mercado Pago' ? (
                          <CreditCard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Banknote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>{viaje.metodo_pago}</span>
                      </span>
                    </div>
                  </div>
                  <EstadoBadge estado={viaje.estado} />
                </div>

                <div className="space-y-2 text-sm">
                  <div className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="text-xs text-slate-500 block">Origen</span>
                      <span className="font-medium text-slate-900">{viaje.origen}</span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Navigation className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="text-xs text-slate-500 block">Destino</span>
                      <span className="font-medium text-slate-900">{viaje.destino}</span>
                    </div>
                  </div>
                  {viaje.notas && (
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200/70 rounded-lg p-2.5">
                      Notas: {viaje.notas}
                    </p>
                  )}
                </div>

                {(viaje.distanciaKm > 0 || precioTotal > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-slate-100 font-mono tabular-nums">
                    <span className="text-slate-600">
                      {viaje.distanciaKm > 0 ? `${viaje.distanciaKm} km` : 'Distancia a confirmar'}
                    </span>
                    <div className="text-right">
                      <span className="font-semibold text-slate-900">
                        Total a cobrar: {formatPrecioARS(precioTotal)}
                      </span>
                      {viaje.adicional_monto > 0 && (
                        <span className="block text-[11px] font-semibold text-amber-700">
                          Incluye +{formatPrecioARS(viaje.adicional_monto)} de adicional
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <ViajeChatBox
                  viaje={viaje}
                  currentUserUid={user.uid}
                  currentUserRole="chofer"
                  currentUserName={chofer.nombreCompleto}
                  otherPartyLabel={`Pasajero · ${viaje.nombre}`}
                  defaultOpen
                />

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleComenzarViaje(viaje)}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{busy ? 'Iniciando...' : 'Comenzar viaje'}</span>
                </button>
              </article>
            );
          })}
        </section>
      )}

      {/* Viajes pendientes disponibles */}
      <section aria-labelledby="chofer-pendientes-titulo" className="space-y-3">
        <h2
          id="chofer-pendientes-titulo"
          className="font-display text-base font-bold text-slate-900"
        >
          Viajes pendientes disponibles
        </h2>

        {!chofer.disponible ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
            <Power className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-800">
              Estás en modo No Disponible
            </p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Cuando quieras volver a escuchar alertas y aceptar pedidos en San José, tocá el botón Disponible.
            </p>
            <button
              type="button"
              disabled={togglingDisponible}
              onClick={() => void handleToggleDisponible()}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors cursor-pointer"
            >
              <Power className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Ponerme Disponible</span>
            </button>
          </div>
        ) : loadingViajes ? (
          <div className="space-y-3" aria-busy="true">
            <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
            <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
          </div>
        ) : pedidosClasificados.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <AlertCircle className="w-7 h-7 text-slate-300 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-700">
              No hay viajes pendientes por el momento
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Apenas ingrese un nuevo pedido sonará tu celular con alerta y vibración.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {pedidosClasificados.map(({ viaje, distKm, radioActivo, alertKey }) => {
              const busy = actionBusyId === viaje.id;
              const montoBase =
                viaje.distanciaKm > 0
                  ? calcularPrecioViaje(viaje.distanciaKm, tarifasVigentes)
                  : viaje.monto_base;
              const montoTotal = montoBase + viaje.adicional_monto;
              return (
                <article
                  key={viaje.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-display text-base font-bold text-slate-900">
                        {viaje.nombre}
                      </p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                        {formatFechaHora(viaje.creadoEn)} · {viaje.telefono} · {viaje.metodo_pago}
                        {distKm !== null ? ` · a ${distKm} km` : ''}
                        {` · Radio ${radioActivo} km`}
                      </p>
                    </div>
                    <EstadoBadge estado={viaje.estado} />
                  </div>

                  {viaje.adicional_monto > 0 && (
                    <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs font-semibold text-amber-900 font-mono tabular-nums">
                      Incluye +{formatPrecioARS(viaje.adicional_monto)} de adicional
                    </div>
                  )}

                  <div className="space-y-2 text-sm">
                    <div className="flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <span className="text-xs text-slate-500 block">Origen</span>
                        <span className="font-medium text-slate-900">{viaje.origen}</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <Navigation className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <span className="text-xs text-slate-500 block">Destino</span>
                        <span className="font-medium text-slate-900">{viaje.destino}</span>
                      </div>
                    </div>
                    {viaje.notas && (
                      <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200/70 rounded-lg p-2.5">
                        Notas: {viaje.notas}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 font-mono tabular-nums">
                    <span className="text-slate-600">
                      {viaje.kilometros_recorridos > 0
                        ? `${viaje.kilometros_recorridos} km estimados`
                        : `${formatPrecioARS(tarifasVigentes.precioPorKm)}/km al finalizar`}
                    </span>
                    <span className="text-sm font-bold text-emerald-800">
                      {viaje.kilometros_recorridos > 0
                        ? `Total: ${formatPrecioARS(montoTotal)}`
                        : viaje.adicional_monto > 0
                          ? `Plus +${formatPrecioARS(viaje.adicional_monto)}`
                          : 'Monto por km'}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAceptarViaje(viaje, alertKey)}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{busy ? 'Aceptando...' : 'Aceptar viaje'}</span>
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {viajesFinalizados.length > 0 && (
        <section aria-labelledby="chofer-historial-titulo" className="pt-2">
          <h2
            id="chofer-historial-titulo"
            className="text-xs font-semibold text-slate-500 mb-2.5"
          >
            Últimos viajes finalizados
          </h2>
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {viajesFinalizados.map((viaje) => (
              <div
                key={viaje.id}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-800 truncate">
                    {viaje.origen} → {viaje.destino}
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {formatFechaHora(viaje.creadoEn)}
                    {` · ${viaje.metodo_pago}`}
                    {viaje.kilometros_recorridos > 0
                      ? ` · ${viaje.kilometros_recorridos} km`
                      : ''}
                    {viaje.monto_total > 0 ? ` · ${formatPrecioARS(viaje.monto_total)}` : ''}
                  </p>
                </div>
                <EstadoBadge estado={viaje.estado} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
