import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Banknote,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Eye,
  LocateFixed,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Phone,
  Plus,
  Radio,
  Route,
  Send,
  Share2,
  Users,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  commitWithLowSignalGrace,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
} from '../firebase';
import {
  BARRIOS_SANTA_MARIA,
  calcularEstimativoLocalidad,
  fetchOsrmRoute,
  geocodeCentroEntreCalles,
  haversineDistanceKm,
  LOCALIDADES_SANTA_MARIA,
  reverseGeocodeNominatim,
  SAN_JOSE_COORDS,
  SANTA_MARIA_COORDS,
  type BarrioSantaMaria,
  type LocalidadSantaMaria,
} from '../lib/geo';
import {
  ADICIONALES_OPCIONES,
  BOLETO_UNICO_PRECIO_BASE,
  DEFAULT_TARIFAS,
  formatFechaHora,
  formatPrecioARS,
  METODOS_PAGO,
  resolveViajeKilometros,
  resolveViajeMontos,
  resolveViajeTracking,
  TARIFAS_CONSTRAINTS,
  VIAJE_CONSTRAINTS,
  type AdicionalMonto,
  type BoletoUnicoSentido,
  type Coords,
  type MetodoPago,
  type TarifasConfig,
  type TipoViaje,
  type Viaje,
} from '../types/viaje';
import { EstadoBadge } from './EstadoBadge';
import { MapaRuta, type MapViewPreset } from './MapaRuta';
import { ViajeChatBox } from './ViajeChatBox';

interface PedirRemisTabProps {
  user: User | null;
  authReady: boolean;
}

const TARIFAS_CACHE_KEY = 'remis_san_roque_tarifas_v1';
const SEARCH_ESCALATION_SECONDS = 20;

function readCachedTarifas(): TarifasConfig {
  try {
    const raw = window.localStorage.getItem(TARIFAS_CACHE_KEY);
    if (!raw) return DEFAULT_TARIFAS;
    const parsed = JSON.parse(raw) as Partial<TarifasConfig>;
    return {
      bajadaBandera: Number.isFinite(parsed.bajadaBandera)
        ? Number(parsed.bajadaBandera)
        : DEFAULT_TARIFAS.bajadaBandera,
      precioPorKm: Number.isFinite(parsed.precioPorKm)
        ? Number(parsed.precioPorKm)
        : DEFAULT_TARIFAS.precioPorKm,
      comisionPorcentaje: Number.isFinite(parsed.comisionPorcentaje)
        ? Number(parsed.comisionPorcentaje)
        : DEFAULT_TARIFAS.comisionPorcentaje,
    };
  } catch {
    return DEFAULT_TARIFAS;
  }
}

export function PedirRemisTab({ user, authReady }: PedirRemisTabProps) {
  const [tipoViaje, setTipoViaje] = useState<TipoViaje>('especial');
  const [boletoSentido, setBoletoSentido] =
    useState<BoletoUnicoSentido>('sj_a_sm');
  const [boletoModoSubida, setBoletoModoSubida] = useState<
    'plaza' | 'de_pasada' | 'casa'
  >('plaza');
  const [boletoLocalidadSubidaId, setBoletoLocalidadSubidaId] =
    useState<string>('palo-seco');
  const [boletoPasajeros, setBoletoPasajeros] = useState<1 | 2>(1);

  const [localidadSeleccionada, setLocalidadSeleccionada] =
    useState<LocalidadSantaMaria | null>(null);
  const [destinoModo, setDestinoModo] = useState<
    'localidades' | 'barrios' | 'centro_calles'
  >('localidades');
  const [barrioSeleccionado, setBarrioSeleccionado] =
    useState<BarrioSantaMaria | null>(null);
  const [filtroBarrio, setFiltroBarrio] = useState('');
  const [centroCiudad, setCentroCiudad] = useState<'santa_maria' | 'san_jose'>(
    'santa_maria'
  );
  const [calle1, setCalle1] = useState('');
  const [calle2, setCalle2] = useState('');
  const [centroCallesCoords, setCentroCallesCoords] = useState<Coords>(
    SANTA_MARIA_COORDS
  );
  const [geocodingCalles, setGeocodingCalles] = useState(false);

  const [mostrarOtrasLocalidades, setMostrarOtrasLocalidades] = useState(false);
  const [metodoPago, setMetodoPago] = useState<MetodoPago>('Efectivo');

  // Origen automático (GPS del celular si tiene permiso o San José Centro RN 40 sin pedir formularios)
  const [origenLabel, setOrigenLabel] = useState('San José (Ruta 40)');
  const [origenCoords, setOrigenCoords] = useState<Coords>(SAN_JOSE_COORDS);
  const [origenEsGps, setOrigenEsGps] = useState(false);
  const [buscandoGps, setBuscandoGps] = useState(false);

  // Mapa 3D MapLibre (centrado en San José sobre Ruta 40 y Dpto. Santa María)
  const [mapCenter, setMapCenter] = useState<Coords>(SAN_JOSE_COORDS);
  const [mapViewPreset, setMapViewPreset] = useState<MapViewPreset>('sanjose');
  const [mapViewTrigger, setMapViewTrigger] = useState(0);
  const [focusDriverTrigger, setFocusDriverTrigger] = useState(0);
  const [routeCoords, setRouteCoords] = useState<[number, number][]>([]);
  const [distanciaKm, setDistanciaKm] = useState<number>(0);
  const [duracionMin, setDuracionMin] = useState<number>(0);
  const [calculandoRuta, setCalculandoRuta] = useState(false);

  // Tarifas vigentes desde Firestore configuracion/tarifas y adicional opcional
  const [tarifasVigentes, setTarifasVigentes] =
    useState<TarifasConfig>(readCachedTarifas);
  const [adicionalMonto, setAdicionalMonto] = useState<AdicionalMonto>(0);
  const [updatingAdicionalId, setUpdatingAdicionalId] = useState<string | null>(
    null
  );

  // Estado de conectividad / poca señal y acciones sobre el viaje activo
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [verChoferAbierto, setVerChoferAbierto] = useState(false);
  const [chatAbierto, setChatAbierto] = useState(false);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const [accionFeedback, setAccionFeedback] = useState<string | null>(null);
  const [confirmandoCancelId, setConfirmandoCancelId] = useState<string | null>(
    null
  );
  const [cancelandoId, setCancelandoId] = useState<string | null>(null);
  const [elapsedSearchSec, setElapsedSearchSec] = useState(0);
  const escalatedTripsRef = useRef<Set<string>>(new Set());
  const localSubmitTimesRef = useRef<Record<string, number>>({});

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [misViajes, setMisViajes] = useState<Viaje[]>([]);
  const [loadingViajes, setLoadingViajes] = useState(false);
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

  // Intentar tomar ubicación GPS silenciosamente si el navegador ya otorgó permiso
  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.geolocation ||
      !navigator.permissions
    ) {
      return;
    }
    let cancelled = false;
    void navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (cancelled || status.state !== 'granted') return;
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            if (cancelled) return;
            const coords: Coords = {
              lat: Number(pos.coords.latitude.toFixed(6)),
              lng: Number(pos.coords.longitude.toFixed(6)),
            };
            setOrigenCoords(coords);
            setMapCenter(coords);
            setOrigenEsGps(true);
            const label = await reverseGeocodeNominatim(coords);
            if (!cancelled && label) {
              setOrigenLabel(label.slice(0, VIAJE_CONSTRAINTS.origen.maxLength));
            }
          },
          () => {
            // Mantener San José (RN 40) por defecto
          },
          { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
        );
      })
      .catch(() => {
        // Algunos webviews no soportan permissions.query
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Leer tarifas vigentes en tiempo real (con caché local para baja señal)
  useEffect(() => {
    if (!authReady || !user) {
      setTarifasVigentes(readCachedTarifas());
      return;
    }

    const tarifasRef = doc(db, 'configuracion', 'tarifas');
    const unsubscribe = onSnapshot(
      tarifasRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          const nextTarifas: TarifasConfig = {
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
                Number(
                  data.comisionPorcentaje ?? DEFAULT_TARIFAS.comisionPorcentaje
                )
              )
            ),
          };
          setTarifasVigentes(nextTarifas);
          try {
            window.localStorage.setItem(
              TARIFAS_CACHE_KEY,
              JSON.stringify(nextTarifas)
            );
          } catch {
            // Ignorar si almacenamiento lleno
          }
        }
      },
      (error) => {
        try {
          handleFirestoreError(
            error,
            OperationType.GET,
            'configuracion/tarifas'
          );
        } catch (wrapped) {
          setFirestoreError(wrapped as Error);
        }
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  // Resolver coordenadas cuando se escribe Entre calle ___ y calle ___ en el Centro
  useEffect(() => {
    if (tipoViaje !== 'especial' || destinoModo !== 'centro_calles') return;
    const c1 = calle1.trim();
    const c2 = calle2.trim();
    const baseFallback =
      centroCiudad === 'san_jose' ? SAN_JOSE_COORDS : SANTA_MARIA_COORDS;

    if (!c1 && !c2) {
      setCentroCallesCoords(baseFallback);
      setGeocodingCalles(false);
      return;
    }

    let cancelled = false;
    setGeocodingCalles(true);
    const timer = window.setTimeout(() => {
      void geocodeCentroEntreCalles(c1, c2, centroCiudad).then((coords) => {
        if (cancelled) return;
        setCentroCallesCoords(coords);
        setGeocodingCalles(false);
      });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tipoViaje, destinoModo, calle1, calle2, centroCiudad]);

  // Calcular ruta OSRM automáticamente según destino elegido (Localidad, Barrio o Centro entre calles)
  const activeDestCoords = useMemo<Coords | null>(() => {
    if (tipoViaje !== 'especial') return null;
    if (destinoModo === 'localidades') {
      return localidadSeleccionada
        ? { lat: localidadSeleccionada.lat, lng: localidadSeleccionada.lng }
        : null;
    }
    if (destinoModo === 'barrios') {
      return barrioSeleccionado
        ? { lat: barrioSeleccionado.lat, lng: barrioSeleccionado.lng }
        : null;
    }
    if (calle1.trim() || calle2.trim()) {
      return centroCallesCoords;
    }
    return null;
  }, [
    tipoViaje,
    destinoModo,
    localidadSeleccionada,
    barrioSeleccionado,
    calle1,
    calle2,
    centroCallesCoords,
  ]);

  useEffect(() => {
    if (!activeDestCoords) {
      setRouteCoords([]);
      setDistanciaKm(0);
      setDuracionMin(0);
      setCalculandoRuta(false);
      return;
    }

    let cancelled = false;
    setCalculandoRuta(true);
    void fetchOsrmRoute(origenCoords, activeDestCoords).then((result) => {
      if (cancelled) return;
      setRouteCoords(result.coordinates);
      setDistanciaKm(result.distanceKm);
      setDuracionMin(result.durationMin);
      setCalculandoRuta(false);
    });

    return () => {
      cancelled = true;
    };
  }, [origenCoords, activeDestCoords]);

  // Escuchar viajes propios del cliente
  useEffect(() => {
    if (!authReady || !user) {
      setMisViajes([]);
      setLoadingViajes(false);
      setPendingSyncCount(0);
      return;
    }

    setLoadingViajes(true);
    const viajesQuery = query(
      collection(db, 'viajes'),
      where('clienteUid', '==', user.uid)
    );

    const unsubscribe = onSnapshot(
      viajesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        let pendingCount = 0;
        const docs: Viaje[] = snapshot.docs.map((docSnap) => {
          if (docSnap.metadata.hasPendingWrites) {
            pendingCount += 1;
          }
          const data = docSnap.data();
          const montos = resolveViajeMontos(data);
          const km = resolveViajeKilometros(data);
          const tracking = resolveViajeTracking(data);
          if (!localSubmitTimesRef.current[docSnap.id]) {
            localSubmitTimesRef.current[docSnap.id] = data.creadoEn
              ? data.creadoEn.toMillis()
              : Date.now();
          }
          return {
            id: docSnap.id,
            clienteUid: String(data.clienteUid ?? ''),
            choferUid: String(data.choferUid ?? ''),
            nombre: String(data.nombre ?? ''),
            telefono: String(data.telefono ?? ''),
            origen: String(data.origen ?? ''),
            destino: String(data.destino ?? ''),
            origenCoords: data.origenCoords ?? null,
            destinoCoords: data.destinoCoords ?? null,
            choferCoords: tracking.choferCoords,
            choferHeading: tracking.choferHeading,
            choferTelefono: tracking.choferTelefono,
            choferAuto: tracking.choferAuto,
            choferFoto: tracking.choferFoto,
            notas: String(data.notas ?? ''),
            estado: (data.estado as Viaje['estado']) || 'Pendiente',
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

        docs.sort((a, b) => {
          const timeA = a.creadoEn
            ? a.creadoEn.toMillis()
            : localSubmitTimesRef.current[a.id] ?? Date.now();
          const timeB = b.creadoEn
            ? b.creadoEn.toMillis()
            : localSubmitTimesRef.current[b.id] ?? Date.now();
          return timeB - timeA;
        });

        setPendingSyncCount(pendingCount);
        setMisViajes(docs);
        setLoadingViajes(false);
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

    return () => unsubscribe();
  }, [authReady, user]);

  const viajeActual = misViajes[0] || null;
  const viajesAnteriores = misViajes.slice(1, 5);

  const viajeEnCursoOAsignado =
    viajeActual &&
    (viajeActual.estado === 'Pendiente' || viajeActual.estado === 'En camino')
      ? viajeActual
      : null;

  // Temporizador de 20s: si ningún chofer acepta en 20s, amplía radio de búsqueda automáticamente a 8 km
  useEffect(() => {
    if (
      !viajeActual ||
      viajeActual.estado !== 'Pendiente' ||
      Boolean(viajeActual.choferUid)
    ) {
      setElapsedSearchSec(0);
      return;
    }

    const startMs = viajeActual.creadoEn
      ? viajeActual.creadoEn.toMillis()
      : localSubmitTimesRef.current[viajeActual.id] ?? Date.now();

    const updateTimer = () => {
      const sec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      setElapsedSearchSec(sec);

      if (
        sec >= SEARCH_ESCALATION_SECONDS &&
        viajeActual.radio_busqueda_km < 8 &&
        !escalatedTripsRef.current.has(viajeActual.id)
      ) {
        escalatedTripsRef.current.add(viajeActual.id);
        void commitWithLowSignalGrace(
          updateDoc(doc(db, 'viajes', viajeActual.id), {
            radio_busqueda_km: 8,
            actualizadoEn: serverTimestamp(),
          }),
          OperationType.UPDATE,
          `viajes/${viajeActual.id}`
        ).catch(() => {
          escalatedTripsRef.current.delete(viajeActual.id);
        });
      }
    };

    updateTimer();
    const intervalId = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(intervalId);
  }, [
    viajeActual?.id,
    viajeActual?.estado,
    viajeActual?.choferUid,
    viajeActual?.radio_busqueda_km,
    viajeActual?.creadoEn,
  ]);

  const centroCallesDestinoLabel = useMemo(() => {
    const c1 = calle1.trim();
    const c2 = calle2.trim();
    const ciudadTexto =
      centroCiudad === 'san_jose' ? 'Centro San José' : 'Centro Santa María';
    if (c1 && c2) return `${ciudadTexto} · Entre ${c1} y ${c2}`;
    if (c1) return `${ciudadTexto} · Calle ${c1}`;
    if (c2) return `${ciudadTexto} · Calle ${c2}`;
    return '';
  }, [calle1, calle2, centroCiudad]);

  const barriosFiltrados = useMemo(() => {
    const q = filtroBarrio.trim().toLowerCase();
    if (!q) return BARRIOS_SANTA_MARIA;
    return BARRIOS_SANTA_MARIA.filter((b) => b.nombre.toLowerCase().includes(q));
  }, [filtroBarrio]);

  const estimativoSeleccionado = useMemo(() => {
    if (destinoModo === 'localidades') {
      if (!localidadSeleccionada) return null;
      return calcularEstimativoLocalidad(
        localidadSeleccionada,
        origenCoords,
        distanciaKm,
        tarifasVigentes
      );
    }

    if (destinoModo === 'barrios') {
      if (!barrioSeleccionado) return null;
      const virtualLoc: LocalidadSantaMaria = {
        id: barrioSeleccionado.id,
        nombre:
          barrioSeleccionado.id === 'centro-casco-centrico'
            ? 'Centro de Santa María'
            : `${barrioSeleccionado.nombre} (Santa María)`,
        lat: barrioSeleccionado.lat,
        lng: barrioSeleccionado.lng,
        kmReferencia: barrioSeleccionado.kmDesdeSanJose,
        destacada: false,
        esGrande: false,
        variacionKm: '1-2 km',
      };
      return calcularEstimativoLocalidad(
        virtualLoc,
        origenCoords,
        distanciaKm,
        tarifasVigentes
      );
    }

    if (!centroCallesDestinoLabel) return null;
    const kmDirecto = Number(
      Math.max(
        0.5,
        distanciaKm > 0
          ? distanciaKm
          : haversineDistanceKm(origenCoords, centroCallesCoords) * 1.25
      ).toFixed(1)
    );
    const rawTotal =
      tarifasVigentes.bajadaBandera + kmDirecto * tarifasVigentes.precioPorKm;
    const estimadoPesos = Math.max(
      tarifasVigentes.precioPorKm,
      Math.round(rawTotal / 100) * 100
    );
    return {
      kmEstimados: kmDirecto,
      estimadoPesos,
      titulo: `Viaje a ${centroCallesDestinoLabel} - Estimativo ${formatPrecioARS(estimadoPesos)} aprox.`,
      detalle: `Origen por GPS automático. El precio final es según km reales a ${formatPrecioARS(tarifasVigentes.precioPorKm)} por km.`,
    };
  }, [
    destinoModo,
    localidadSeleccionada,
    barrioSeleccionado,
    centroCallesDestinoLabel,
    origenCoords,
    distanciaKm,
    centroCallesCoords,
    tarifasVigentes,
  ]);

  const puntosSubidaBoletoUnico = useMemo(
    () => [
      { id: 'palo-seco', nombre: 'Palo Seco', kmAPlaza: 1 },
      { id: 'san-jose-sur', nombre: 'San José Sur', kmAPlaza: 1.5 },
      { id: 'san-jose-norte', nombre: 'San José Norte', kmAPlaza: 1.6 },
      { id: 'la-loma', nombre: 'La Loma', kmAPlaza: 3 },
      { id: 'famatanca', nombre: 'Famatanca', kmAPlaza: 4 },
      { id: 'casa-de-piedra', nombre: 'Casa de Piedra', kmAPlaza: 5.5 },
    ],
    []
  );

  const calculoBoletoUnico = useMemo(() => {
    const dePasada = boletoModoSubida === 'de_pasada';
    let kmExtraAPlaza = 0;
    let lugarSubidaLabel =
      boletoSentido === 'sj_a_sm' ? 'Plaza San José' : 'Santa María';

    if (boletoModoSubida === 'casa') {
      const punto = puntosSubidaBoletoUnico.find(
        (p) => p.id === boletoLocalidadSubidaId
      );
      if (punto) {
        kmExtraAPlaza = punto.kmAPlaza;
        lugarSubidaLabel = punto.nombre;
      } else {
        kmExtraAPlaza = Number(
          Math.max(0.5, haversineDistanceKm(origenCoords, SAN_JOSE_COORDS)).toFixed(1)
        );
        lugarSubidaLabel = origenLabel;
      }
    } else if (dePasada) {
      lugarSubidaLabel =
        boletoSentido === 'sj_a_sm'
          ? `${origenLabel} (de pasada)`
          : `${origenLabel} (de pasada)`;
    }

    const costoKmExtra = dePasada
      ? 0
      : Math.round(kmExtraAPlaza * tarifasVigentes.precioPorKm);
    const precioPorPersona = BOLETO_UNICO_PRECIO_BASE + costoKmExtra;
    const total = precioPorPersona * boletoPasajeros;
    const kmTotalesReferencia = Number((15.5 + kmExtraAPlaza).toFixed(1));
    const origenFinal =
      boletoSentido === 'sj_a_sm'
        ? lugarSubidaLabel
        : boletoModoSubida === 'plaza'
          ? 'Santa María'
          : lugarSubidaLabel;
    const destinoFinal =
      boletoSentido === 'sj_a_sm' ? 'Santa María' : 'Plaza San José';

    return {
      dePasada,
      kmExtraAPlaza,
      costoKmExtra,
      precioPorPersona,
      total,
      kmTotalesReferencia,
      origenFinal,
      destinoFinal,
    };
  }, [
    boletoModoSubida,
    boletoLocalidadSubidaId,
    boletoSentido,
    boletoPasajeros,
    puntosSubidaBoletoUnico,
    origenCoords,
    origenLabel,
    tarifasVigentes.precioPorKm,
  ]);

  const localidadesPrincipales = useMemo(
    () => LOCALIDADES_SANTA_MARIA.filter((loc) => loc.destacada),
    []
  );
  const localidadesSecundarias = useMemo(
    () => LOCALIDADES_SANTA_MARIA.filter((loc) => !loc.destacada),
    []
  );

  function handleSeleccionarLocalidad(loc: LocalidadSantaMaria) {
    setFormError(null);
    setSuccessMessage(null);
    setLocalidadSeleccionada(loc);
    // Ajustar vista del mapa automáticamente si el destino queda fuera del tramo urbano de San José
    if (loc.id === 'san-jose' || loc.id === 'san-jose-norte' || loc.id === 'san-jose-sur') {
      setMapViewPreset('sanjose');
    } else {
      setMapViewPreset('departamento');
    }
    setMapViewTrigger((n) => n + 1);
  }

  function handleSeleccionarBarrio(barrio: BarrioSantaMaria) {
    setFormError(null);
    setSuccessMessage(null);
    setBarrioSeleccionado(barrio);
    setMapViewPreset('departamento');
    setMapViewTrigger((n) => n + 1);
  }

  function activarModoCentroEntreCalles(
    ciudad: 'santa_maria' | 'san_jose' = 'santa_maria'
  ) {
    setDestinoModo('centro_calles');
    setCentroCiudad(ciudad);
    setFormError(null);
    if (!origenEsGps && typeof navigator !== 'undefined' && navigator.geolocation) {
      usarMiUbicacionComoOrigen();
    }
  }

  async function handleMapClick(coords: Coords) {
    setOrigenCoords(coords);
    setOrigenEsGps(true);
    setMapCenter(coords);
    const label = await reverseGeocodeNominatim(coords);
    setOrigenLabel(
      (label || 'Punto marcado en San José').slice(
        0,
        VIAJE_CONSTRAINTS.origen.maxLength
      )
    );
    setAccionFeedback('Punto de partida actualizado en el mapa.');
    window.setTimeout(() => setAccionFeedback(null), 3000);
  }

  function usarMiUbicacionComoOrigen() {
    if (!navigator.geolocation) {
      setFormError('Tu celular no permite leer la ubicación GPS.');
      return;
    }
    setBuscandoGps(true);
    setFormError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const coords: Coords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        setMapCenter(coords);
        setOrigenCoords(coords);
        setOrigenEsGps(true);
        const label = await reverseGeocodeNominatim(coords);
        setOrigenLabel(
          (label || 'Mi ubicación GPS').slice(
            0,
            VIAJE_CONSTRAINTS.origen.maxLength
          )
        );
        setBuscandoGps(false);
      },
      () => {
        setBuscandoGps(false);
        setFormError(
          'No pudimos activar tu GPS; podés pedir igual desde San José (Ruta 40) o tocar tu calle en el mapa.'
        );
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  const destinoEspecialTexto = useMemo(() => {
    if (destinoModo === 'localidades') return localidadSeleccionada?.nombre || '';
    if (destinoModo === 'barrios') {
      if (!barrioSeleccionado) return '';
      return barrioSeleccionado.esCentro
        ? 'Santa María · Centro / Casco Céntrico'
        : `Santa María · ${barrioSeleccionado.nombre}`;
    }
    return centroCallesDestinoLabel;
  }, [destinoModo, localidadSeleccionada, barrioSeleccionado, centroCallesDestinoLabel]);

  const especialListoParaPedir = Boolean(
    destinoEspecialTexto && activeDestCoords && estimativoSeleccionado
  );

  async function handlePedirRemis() {
    setFormError(null);
    setSuccessMessage(null);

    if (tipoViaje === 'especial' && !especialListoParaPedir) {
      setFormError(
        destinoModo === 'centro_calles'
          ? 'Escribí entre qué calles vas en el Centro (ej. Fausto Toranzo y Vicente Saavedra).'
          : destinoModo === 'barrios'
            ? 'Elegí primero el barrio de Santa María al que querés viajar.'
            : 'Tocá primero la localidad a la que querés viajar.'
      );
      return;
    }

    setSubmitting(true);
    let activeUser = user;

    if (!activeUser) {
      try {
        activeUser = await signInWithGoogle();
      } catch {
        setSubmitting(false);
        setFormError(
          'Ingresá con tu cuenta de Google del celular para pedir el remís en un toque.'
        );
        return;
      }
    }

    if (!activeUser.emailVerified) {
      setSubmitting(false);
      setFormError(
        'Tu cuenta de Google debe tener el correo verificado para solicitar viajes.'
      );
      return;
    }

    // Privacidad: nunca usar nombre ni mail de la cuenta de Google
    const nombrePasajero = 'Pasajero';
    const telefonoPasajero = (activeUser.phoneNumber || '').trim().slice(0, 30);

    const esBoleto = tipoViaje === 'boleto_unico';
    const destinoCoordsFinal: Coords = esBoleto
      ? boletoSentido === 'sj_a_sm'
        ? SANTA_MARIA_COORDS
        : SAN_JOSE_COORDS
      : activeDestCoords!;
    const origenFinal = (
      esBoleto ? calculoBoletoUnico.origenFinal : origenLabel
    ).slice(0, VIAJE_CONSTRAINTS.origen.maxLength);
    const destinoFinal = (
      esBoleto ? calculoBoletoUnico.destinoFinal : destinoEspecialTexto
    ).slice(0, VIAJE_CONSTRAINTS.destino.maxLength);
    const distanciaFinal = esBoleto
      ? calculoBoletoUnico.kmTotalesReferencia
      : Number(estimativoSeleccionado!.kmEstimados.toFixed(2));
    const montoBaseFinal = esBoleto
      ? calculoBoletoUnico.total
      : estimativoSeleccionado!.estimadoPesos;
    const adicionalFinal: AdicionalMonto = esBoleto ? 0 : adicionalMonto;
    const montoTotalFinal = montoBaseFinal + adicionalFinal;
    const notasFinal = esBoleto
      ? `Boleto Único compartido (${boletoPasajeros} ${
          boletoPasajeros === 1 ? 'persona' : 'personas'
        })${calculoBoletoUnico.dePasada ? ' · De pasada' : ''}`
      : '';

    try {
      const result = await commitWithLowSignalGrace(
        addDoc(collection(db, 'viajes'), {
          clienteUid: activeUser.uid,
          choferUid: '',
          nombre: nombrePasajero,
          telefono: telefonoPasajero,
          origen: origenFinal,
          destino: destinoFinal,
          origenCoords,
          destinoCoords: destinoCoordsFinal,
          choferCoords: null,
          choferHeading: 0,
          choferTelefono: '',
          notas: notasFinal,
          estado: 'Pendiente',
          movil: '',
          valor: montoTotalFinal,
          monto_base: montoBaseFinal,
          adicional_monto: adicionalFinal,
          monto_total: montoTotalFinal,
          distanciaKm: distanciaFinal,
          kilometros_recorridos: distanciaFinal,
          metodo_pago: metodoPago,
          radio_busqueda_km: 2,
          tipoViaje: esBoleto ? 'boleto_unico' : 'especial',
          pasajeros: esBoleto ? boletoPasajeros : 1,
          boletoUnicoSentido: boletoSentido,
          dePasada: esBoleto ? calculoBoletoUnico.dePasada : false,
          creadoEn: serverTimestamp(),
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.CREATE,
        'viajes'
      );

      setAdicionalMonto(0);
      setSuccessMessage(
        result === 'queued'
          ? 'Pedido guardado localmente por poca señal. Se enviará automáticamente a los choferes en cuanto vuelva la red.'
          : esBoleto
            ? `¡Listo! Ya avisamos a los remiseros tu Boleto Único (${boletoPasajeros} ${
                boletoPasajeros === 1 ? 'persona' : 'personas'
              }) hacia ${destinoFinal}.`
            : `¡Listo! Ya sonó la alerta en los celulares de los choferes para ir a ${destinoFinal}.`
      );
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleActualizarAdicionalPedido(
    viaje: Viaje,
    opcionSeleccionada: 1000 | 2000 | 3000
  ) {
    if (viaje.estado !== 'Pendiente' || viaje.choferUid || viaje.movil) return;
    const nuevoAdicional: AdicionalMonto =
      viaje.adicional_monto === opcionSeleccionada ? 0 : opcionSeleccionada;
    const montoBase = viaje.monto_base;
    const nuevoTotal = montoBase + nuevoAdicional;

    setUpdatingAdicionalId(viaje.id);
    try {
      await commitWithLowSignalGrace(
        updateDoc(doc(db, 'viajes', viaje.id), {
          adicional_monto: nuevoAdicional,
          monto_base: montoBase,
          monto_total: nuevoTotal,
          valor: nuevoTotal,
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `viajes/${viaje.id}`
      );
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setUpdatingAdicionalId(null);
    }
  }

  async function handleCancelarViaje(viaje: Viaje) {
    if (viaje.estado !== 'Pendiente' && viaje.estado !== 'En camino') return;
    setCancelandoId(viaje.id);
    try {
      await commitWithLowSignalGrace(
        updateDoc(doc(db, 'viajes', viaje.id), {
          estado: 'Cancelado',
          actualizadoEn: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `viajes/${viaje.id}`
      );
      setConfirmandoCancelId(null);
      setVerChoferAbierto(false);
      setLocalidadSeleccionada(null);
      setRouteCoords([]);
      setAccionFeedback('Tu viaje fue cancelado.');
      window.setTimeout(() => setAccionFeedback(null), 4000);
    } catch (error) {
      setFirestoreError(error as Error);
    } finally {
      setCancelandoId(null);
    }
  }

  function handleCancelarBorradorMapa() {
    if (!localidadSeleccionada) {
      setAccionFeedback('Elegí una localidad en "¿A dónde vamos?" para pedir tu remís.');
      window.setTimeout(() => setAccionFeedback(null), 3500);
      return;
    }
    setLocalidadSeleccionada(null);
    setRouteCoords([]);
    setDistanciaKm(0);
    setDuracionMin(0);
    setAdicionalMonto(0);
    setMapViewPreset('sanjose');
    setMapViewTrigger((n) => n + 1);
    setAccionFeedback('Selección cancelada. Elegí otra localidad cuando quieras.');
    window.setTimeout(() => setAccionFeedback(null), 3500);
  }

  async function handleCompartirViaje(viaje: Viaje) {
    const mapaLink = viaje.choferCoords
      ? `https://www.google.com/maps?q=${viaje.choferCoords.lat},${viaje.choferCoords.lng}`
      : `https://www.google.com/maps?q=${SAN_JOSE_COORDS.lat},${SAN_JOSE_COORDS.lng}`;

    const texto = [
      `Remis San Roque - Seguimiento de viaje`,
      `Desde: ${viaje.origen}`,
      `Hasta: ${viaje.destino}`,
      `Móvil / Chofer: ${viaje.movil || 'Buscando móvil en San José (RN 40)'}`,
      `Pago: ${viaje.metodo_pago}`,
      `Estado: ${viaje.estado}`,
      `Ubicación: ${mapaLink}`,
    ].join('\n');

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Mi viaje en Remis San Roque',
          text: texto,
          url: window.location.href,
        });
        setAccionFeedback('Viaje compartido correctamente.');
        window.setTimeout(() => setAccionFeedback(null), 3500);
        return;
      } catch {
        // Fallback al portapapeles
      }
    }

    try {
      await navigator.clipboard.writeText(texto);
      setAccionFeedback('Datos del viaje copiados para compartir.');
    } catch {
      setAccionFeedback(
        'Móvil: ' + (viaje.movil || 'En búsqueda')
      );
    }
    window.setTimeout(() => setAccionFeedback(null), 4000);
  }

  function handleVerChofer() {
    setVerChoferAbierto((prev) => !prev);
    setFocusDriverTrigger((n) => n + 1);
  }

  const distanciaChoferAlOrigenKm =
    viajeActual?.choferCoords && (viajeActual.origenCoords || origenCoords)
      ? Number(
          haversineDistanceKm(
            viajeActual.choferCoords,
            (viajeActual.origenCoords || origenCoords)!
          ).toFixed(2)
        )
      : null;

  const destinoCoordsMapa: Coords | null = activeDestCoords
    ? activeDestCoords
    : viajeActual?.destinoCoords || null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5">
      {(!isOnline || pendingSyncCount > 0) && (
        <div
          role="status"
          className="px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2 text-xs text-amber-900"
        >
          <WifiOff
            className="w-4 h-4 text-amber-700 shrink-0"
            aria-hidden="true"
          />
          <span>
            {!isOnline
              ? 'Modo de poca señal: podés seguir usando el mapa y guardar tu pedido hasta que vuelva la red.'
              : 'Sincronizando cambios pendientes...'}
          </span>
        </div>
      )}

      {/* Grid principal: Mapa satelital 3D de San José + "¿A dónde vamos?" */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Columna Mapa 3D de San José + Botones rápidos abajo del mapa */}
        <section
          aria-label="Mapa satelital 3D de San José y Ruta Nacional 40"
          className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 space-y-3 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMapViewPreset('sanjose');
                  setMapViewTrigger((n) => n + 1);
                }}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  mapViewPreset === 'sanjose'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                San José 3D
              </button>
              <button
                type="button"
                onClick={() => {
                  setMapViewPreset('departamento');
                  setMapViewTrigger((n) => n + 1);
                }}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  mapViewPreset === 'departamento'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Dpto. Santa María
              </button>
            </div>

            <button
              type="button"
              onClick={usarMiUbicacionComoOrigen}
              disabled={buscandoGps}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <LocateFixed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {buscandoGps
                  ? 'Ubicando...'
                  : origenEsGps
                    ? 'GPS activo'
                    : 'Usar mi ubicación'}
              </span>
            </button>
          </div>

          <MapaRuta
            center={mapCenter}
            viewPreset={mapViewPreset}
            viewTrigger={mapViewTrigger}
            origenCoords={viajeActual?.origenCoords || origenCoords}
            destinoCoords={destinoCoordsMapa}
            driverCoords={viajeActual?.choferCoords || null}
            driverHeading={viajeActual?.choferHeading || 0}
            showRuta40CarPreview={!viajeActual?.choferCoords}
            focusDriverTrigger={focusDriverTrigger}
            routeCoordinates={routeCoords}
            onMapClick={handleMapClick}
            className="h-[340px] sm:h-[420px] lg:h-[500px] w-full"
          />

          {/* Botones rápidos abajo del mapa: Ver chofer, Llamar y Chat (si el viaje fue aceptado) */}
          <div className="pt-1 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleVerChofer}
              className={`min-h-[46px] px-2.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                verChoferAbierto
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Ver chofer</span>
            </button>

            {viajeActual?.choferTelefono ? (
              <a
                href={`tel:${viajeActual.choferTelefono}`}
                className="min-h-[46px] px-2.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Llamar</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAccionFeedback(
                    viajeEnCursoOAsignado
                      ? 'Cuando un chofer acepte el viaje, vas a poder llamarlo directo desde aquí.'
                      : 'Pedí tu remís para comunicarte directo con el chofer asignado.'
                  );
                  window.setTimeout(() => setAccionFeedback(null), 3500);
                }}
                className="min-h-[46px] px-2.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border bg-white text-slate-700 border-slate-300 hover:bg-slate-100 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Llamar</span>
              </button>
            )}

            {viajeEnCursoOAsignado?.choferUid ? (
              <button
                type="button"
                aria-pressed={chatAbierto}
                onClick={() => {
                  setChatAbierto((prev) => !prev);
                  setChatUnreadCount(0);
                }}
                className={`min-h-[46px] px-2.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  chatAbierto
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : chatUnreadCount > 0
                      ? 'bg-amber-400 text-slate-950 border-amber-500'
                      : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                }`}
              >
                <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {chatUnreadCount > 0 ? `Chat (${chatUnreadCount})` : 'Chat'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (viajeActual) {
                    void handleCompartirViaje(viajeActual);
                  } else {
                    setAccionFeedback(
                      'Solicitá un remís primero para compartir el seguimiento en vivo.'
                    );
                    window.setTimeout(() => setAccionFeedback(null), 3500);
                  }
                }}
                className="min-h-[46px] px-2.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border bg-white text-slate-800 border-slate-300 hover:bg-slate-100 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Compartir viaje</span>
              </button>
            )}
          </div>

          {user && viajeEnCursoOAsignado?.choferUid && (
            <ViajeChatBox
              viaje={viajeEnCursoOAsignado}
              currentUserUid={user.uid}
              currentUserRole="cliente"
              currentUserName={viajeEnCursoOAsignado.nombre || 'Pasajero'}
              otherPartyLabel={viajeEnCursoOAsignado.movil || 'Chofer asignado'}
              otherPartyPhoto={viajeEnCursoOAsignado.choferFoto || ''}
              open={chatAbierto}
              onOpenChange={setChatAbierto}
              onUnreadCountChange={setChatUnreadCount}
              hideWhenClosed
            />
          )}

          {verChoferAbierto && (
            <div className="p-3 bg-slate-50 border border-sky-200 rounded-xl text-xs flex items-center gap-3">
              {viajeActual?.choferFoto && (
                <img
                  src={viajeActual.choferFoto}
                  alt={viajeActual.movil || 'Chofer asignado'}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                />
              )}
              <div className="space-y-1 min-w-0">
                <p className="font-semibold text-slate-900">
                  {viajeActual?.movil
                    ? `Chofer asignado: ${viajeActual.movil}`
                    : 'Unidad en vivo sobre Ruta Nacional 40 (San José)'}
                </p>
                {viajeActual?.choferAuto && (
                  <p className="text-slate-700 truncate">
                    Vehículo: {viajeActual.choferAuto}
                  </p>
                )}
                <p className="text-slate-600 font-mono tabular-nums">
                  Pago: {viajeActual ? viajeActual.metodo_pago : metodoPago}
                  {distanciaChoferAlOrigenKm !== null
                    ? ` · A ${distanciaChoferAlOrigenKm} km de tu origen`
                    : ''}
                </p>
                {viajeActual?.choferTelefono && (
                  <p className="text-emerald-800 font-mono tabular-nums">
                    Teléfono del chofer: {viajeActual.choferTelefono}
                  </p>
                )}
              </div>
            </div>
          )}

          {accionFeedback && (
            <p
              role="status"
              className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5"
            >
              {accionFeedback}
            </p>
          )}

          {/* Botón rojo grande abajo del mapa: Cancelar Viaje */}
          <div className="pt-1">
            {viajeEnCursoOAsignado ? (
              confirmandoCancelId === viajeEnCursoOAsignado.id ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setConfirmandoCancelId(null)}
                    className="min-h-[54px] px-4 py-3 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                  >
                    Mantener viaje
                  </button>
                  <button
                    type="button"
                    disabled={cancelandoId === viajeEnCursoOAsignado.id}
                    onClick={() => handleCancelarViaje(viajeEnCursoOAsignado)}
                    className="min-h-[54px] px-4 py-3 text-sm font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
                  >
                    {cancelandoId === viajeEnCursoOAsignado.id
                      ? 'Cancelando...'
                      : 'Confirmar cancelación'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmandoCancelId(viajeEnCursoOAsignado.id)}
                  className="w-full min-h-[56px] px-5 py-3.5 text-base font-bold text-white bg-red-600 hover:bg-red-700 active:scale-[0.99] rounded-xl shadow-sm inline-flex items-center justify-center gap-2.5 transition-all cursor-pointer"
                >
                  <XCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span>Cancelar Viaje</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={handleCancelarBorradorMapa}
                className="w-full min-h-[56px] px-5 py-3.5 text-base font-bold text-white bg-red-600 hover:bg-red-700 active:scale-[0.99] rounded-xl shadow-sm inline-flex items-center justify-center gap-2.5 transition-all cursor-pointer"
              >
                <XCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Cancelar Viaje</span>
              </button>
            )}
          </div>
        </section>

        {/* Columna Derecha / Panel Principal DiDi-Uber: "¿A dónde vamos?" + Localidades + Estimativo + Precio $970 por km */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          <section
            aria-labelledby="donde-vamos-titulo"
            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5"
          >
            {/* Cartel grande "¿A dónde vamos?" */}
            <div className="space-y-1.5">
              <h1
                id="donde-vamos-titulo"
                className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 text-balance"
              >
                ¿A dónde vamos?
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 flex items-center gap-1.5">
                <MapPin
                  className="w-4 h-4 text-emerald-700 shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">
                  Saliendo desde: <strong className="text-slate-900">{origenLabel}</strong>
                </span>
              </p>
            </div>

            {/* BOTONERA DE TIPO DE VIAJE: A) Boleto Único Compartido / B) Especial */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                aria-pressed={tipoViaje === 'boleto_unico'}
                onClick={() => {
                  setTipoViaje('boleto_unico');
                  setFormError(null);
                  setMapViewPreset('departamento');
                  setMapViewTrigger((n) => n + 1);
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer space-y-0.5 ${
                  tipoViaje === 'boleto_unico'
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                    : 'bg-slate-50 text-slate-900 border-slate-200 hover:border-emerald-600'
                }`}
              >
                <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide">
                  <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Boleto Único
                </span>
                <span
                  className={`block text-[11px] leading-snug ${
                    tipoViaje === 'boleto_unico'
                      ? 'text-emerald-100'
                      : 'text-slate-500'
                  }`}
                >
                  Compartido · San José ⇄ Santa María
                </span>
              </button>

              <button
                type="button"
                aria-pressed={tipoViaje === 'especial'}
                onClick={() => {
                  setTipoViaje('especial');
                  setFormError(null);
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer space-y-0.5 ${
                  tipoViaje === 'especial'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-slate-50 text-slate-900 border-slate-200 hover:border-slate-500'
                }`}
              >
                <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide">
                  <Route className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Especial
                </span>
                <span
                  className={`block text-[11px] leading-snug ${
                    tipoViaje === 'especial'
                      ? 'text-slate-300'
                      : 'text-slate-500'
                  }`}
                >
                  Solo para mí / familia · Por km
                </span>
              </button>
            </div>

            {tipoViaje === 'boleto_unico' ? (
              <div className="space-y-4">
                {/* Sentido ida y vuelta */}
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Elegí el recorrido (Ida y vuelta)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={boletoSentido === 'sj_a_sm'}
                      onClick={() => setBoletoSentido('sj_a_sm')}
                      className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        boletoSentido === 'sj_a_sm'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                      }`}
                    >
                      San José → Santa María
                    </button>
                    <button
                      type="button"
                      aria-pressed={boletoSentido === 'sm_a_sj'}
                      onClick={() => setBoletoSentido('sm_a_sj')}
                      className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        boletoSentido === 'sm_a_sj'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                      }`}
                    >
                      Santa María → San José
                    </button>
                  </div>
                </div>

                {/* Dónde sube: Plaza, De pasada o Casa (+km) */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    ¿Dónde te subís?
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      aria-pressed={boletoModoSubida === 'plaza'}
                      onClick={() => setBoletoModoSubida('plaza')}
                      className={`min-h-[48px] px-2 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        boletoModoSubida === 'plaza'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                      }`}
                    >
                      {boletoSentido === 'sj_a_sm' ? 'Plaza San José' : 'Santa María'}
                      <span className="block text-[10px] font-mono opacity-85">
                        $2.500 c/u
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={boletoModoSubida === 'de_pasada'}
                      onClick={() => setBoletoModoSubida('de_pasada')}
                      className={`min-h-[48px] px-2 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        boletoModoSubida === 'de_pasada'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                      }`}
                    >
                      De pasada
                      <span className="block text-[10px] font-mono opacity-85">
                        $2.500 c/u
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={boletoModoSubida === 'casa'}
                      onClick={() => setBoletoModoSubida('casa')}
                      className={`min-h-[48px] px-2 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        boletoModoSubida === 'casa'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                      }`}
                    >
                      En mi casa
                      <span className="block text-[10px] font-mono opacity-85">
                        +km a Plaza
                      </span>
                    </button>
                  </div>

                  {boletoModoSubida === 'casa' && (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                      <p className="text-[11px] font-semibold text-slate-600">
                        Elegí dónde te buscamos (se suma {formatPrecioARS(tarifasVigentes.precioPorKm)}/km hasta Plaza San José):
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {puntosSubidaBoletoUnico.map((punto) => {
                          const active = boletoLocalidadSubidaId === punto.id;
                          const extra = Math.round(
                            punto.kmAPlaza * tarifasVigentes.precioPorKm
                          );
                          return (
                            <button
                              key={punto.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setBoletoLocalidadSubidaId(punto.id)}
                              className={`px-2.5 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                                active
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                              }`}
                            >
                              <span className="font-bold block truncate">
                                {punto.nombre}
                              </span>
                              <span
                                className={`text-[10px] font-mono tabular-nums ${
                                  active ? 'text-emerald-300' : 'text-slate-500'
                                }`}
                              >
                                {punto.kmAPlaza} km · +{formatPrecioARS(extra)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 leading-snug">
                    El km se empieza a contar una vez que subís, no antes. Si te levanta <strong>de pasada</strong> porque ya pasa por ahí, pagás solo <strong>$2.500</strong>.
                  </p>
                </div>

                {/* CANTIDAD DE PERSONAS tipo McDonald's: [-] 1 [+] */}
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      Cantidad de personas
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {boletoPasajeros === 1
                        ? '1 persona esperando'
                        : '2 personas esperando'}
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-3">
                    <button
                      type="button"
                      aria-label="Restar una persona"
                      disabled={boletoPasajeros <= 1}
                      onClick={() => setBoletoPasajeros(1)}
                      className="w-11 h-11 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-900 inline-flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <Minus className="w-5 h-5" aria-hidden="true" />
                    </button>
                    <span className="w-8 text-center text-2xl font-extrabold font-mono tabular-nums text-slate-900">
                      {boletoPasajeros}
                    </span>
                    <button
                      type="button"
                      aria-label="Sumar una persona"
                      disabled={boletoPasajeros >= 2}
                      onClick={() => setBoletoPasajeros(2)}
                      className="w-11 h-11 rounded-xl border border-emerald-700 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <Plus className="w-5 h-5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
            {/* Selector de modo de destino dentro de Especial: Localidades / Barrios Santa María / Centro · Entre calles */}
            <div className="space-y-3">
              <div
                role="tablist"
                aria-label="Forma de elegir destino"
                className="grid grid-cols-3 p-1 bg-slate-100 border border-slate-200 rounded-xl gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={destinoModo === 'localidades'}
                  onClick={() => {
                    setDestinoModo('localidades');
                    setFormError(null);
                  }}
                  className={`min-h-[38px] px-2 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    destinoModo === 'localidades'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Localidades
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={destinoModo === 'barrios'}
                  onClick={() => {
                    setDestinoModo('barrios');
                    setFormError(null);
                  }}
                  className={`min-h-[38px] px-2 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    destinoModo === 'barrios'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Barrios Sta. María
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={destinoModo === 'centro_calles'}
                  onClick={() => activarModoCentroEntreCalles('santa_maria')}
                  className={`min-h-[38px] px-2 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    destinoModo === 'centro_calles'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Centro (Calles)
                </button>
              </div>

              {destinoModo === 'localidades' && (
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Elegí la localidad de destino
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {localidadesPrincipales.map((loc) => {
                      const selected = localidadSeleccionada?.id === loc.id;
                      return (
                        <button
                          key={loc.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => handleSeleccionarLocalidad(loc)}
                          className={`min-h-[52px] px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                            selected
                              ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                              : 'bg-slate-50 text-slate-900 border-slate-200 hover:border-emerald-600 hover:bg-emerald-50/50'
                          }`}
                        >
                          <span className="text-sm font-bold leading-tight">
                            {loc.nombre}
                          </span>
                          <Navigation
                            className={`w-4 h-4 shrink-0 ${
                              selected ? 'text-emerald-400' : 'text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setMostrarOtrasLocalidades((prev) => !prev)}
                    className="w-full min-h-[44px] px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>
                      {mostrarOtrasLocalidades
                        ? 'Ocultar otras localidades'
                        : 'Más localidades (Entre Ríos, Chañar Punco, Andalhuala...)'}
                    </span>
                    {mostrarOtrasLocalidades ? (
                      <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                  </button>

                  {mostrarOtrasLocalidades && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {localidadesSecundarias.map((loc) => {
                        const selected = localidadSeleccionada?.id === loc.id;
                        return (
                          <button
                            key={loc.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => handleSeleccionarLocalidad(loc)}
                            className={`min-h-[46px] px-3 py-2 rounded-xl border text-left text-xs font-semibold transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
                              selected
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                            }`}
                          >
                            <span className="truncate">{loc.nombre}</span>
                            <Navigation
                              className={`w-3.5 h-3.5 shrink-0 ${
                                selected ? 'text-emerald-400' : 'text-slate-400'
                              }`}
                              aria-hidden="true"
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {localidadSeleccionada?.id === 'santa-maria' && (
                    <button
                      type="button"
                      onClick={() => setDestinoModo('barrios')}
                      className="w-full min-h-[42px] px-3 py-2 text-xs font-bold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors cursor-pointer"
                    >
                      ¿Vas a un barrio o al centro? Elegir Barrio de Santa María →
                    </button>
                  )}
                </div>
              )}

              {destinoModo === 'barrios' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      Barrios de Santa María ({BARRIOS_SANTA_MARIA.length})
                    </p>
                    <button
                      type="button"
                      onClick={() => activarModoCentroEntreCalles('santa_maria')}
                      className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Centro entre calles →
                    </button>
                  </div>

                  <input
                    type="search"
                    value={filtroBarrio}
                    onChange={(e) => setFiltroBarrio(e.target.value)}
                    placeholder="Buscar barrio (ej: Chacarita, 100 Viviendas, Jardín...)"
                    aria-label="Buscar barrio de Santa María"
                    className="w-full min-h-[42px] px-3.5 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-emerald-700"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto overscroll-contain pr-0.5">
                    {barriosFiltrados.map((barrio) => {
                      const selected = barrioSeleccionado?.id === barrio.id;
                      return (
                        <button
                          key={barrio.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => handleSeleccionarBarrio(barrio)}
                          className={`min-h-[46px] px-3 py-2 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                            selected
                              ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                              : 'bg-slate-50 text-slate-900 border-slate-200 hover:border-emerald-600 hover:bg-emerald-50/40'
                          }`}
                        >
                          <span className="text-xs font-bold leading-snug">
                            {barrio.nombre}
                          </span>
                          <Navigation
                            className={`w-3.5 h-3.5 shrink-0 ${
                              selected ? 'text-emerald-400' : 'text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>

                  {barrioSeleccionado?.esCentro && (
                    <button
                      type="button"
                      onClick={() => activarModoCentroEntreCalles('santa_maria')}
                      className="w-full min-h-[42px] px-3 py-2 text-xs font-bold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors cursor-pointer"
                    >
                      Indicar entre qué calles del centro (ej. Fausto Toranzo y Vicente Saavedra) →
                    </button>
                  )}
                </div>
              )}

              {destinoModo === 'centro_calles' && (
                <div className="space-y-3">
                  <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl flex items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                        Origen: GPS automático
                      </p>
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {buscandoGps
                          ? 'Buscando tu ubicación actual...'
                          : origenEsGps
                            ? origenLabel
                            : `${origenLabel} (tocá GPS para usar tu ubicación exacta)`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={usarMiUbicacionComoOrigen}
                      disabled={buscandoGps}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      <LocateFixed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{origenEsGps ? 'Actualizar' : 'GPS'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={centroCiudad === 'santa_maria'}
                      onClick={() => setCentroCiudad('santa_maria')}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        centroCiudad === 'santa_maria'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                      }`}
                    >
                      Centro Santa María
                    </button>
                    <button
                      type="button"
                      aria-pressed={centroCiudad === 'san_jose'}
                      onClick={() => setCentroCiudad('san_jose')}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        centroCiudad === 'san_jose'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-600'
                      }`}
                    >
                      Centro San José
                    </button>
                  </div>

                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                    <p className="text-xs font-bold text-slate-800">
                      Destino: Entre calles
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="centro-calle-1"
                          className="block text-[11px] font-semibold text-slate-600"
                        >
                          Entre calle
                        </label>
                        <input
                          id="centro-calle-1"
                          type="text"
                          maxLength={65}
                          value={calle1}
                          onChange={(e) => setCalle1(e.target.value)}
                          placeholder="Ej: Fausto Toranzo"
                          className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="centro-calle-2"
                          className="block text-[11px] font-semibold text-slate-600"
                        >
                          y calle
                        </label>
                        <input
                          id="centro-calle-2"
                          type="text"
                          maxLength={65}
                          value={calle2}
                          onChange={(e) => setCalle2(e.target.value)}
                          placeholder="Ej: Vicente Saavedra"
                          className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {geocodingCalles
                        ? 'Ubicando calles en el mapa...'
                        : 'Ejemplo: Entre Fausto Toranzo y Vicente Saavedra'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* ESTIMATIVO automático al elegir localidad, barrio o entre calles */}
            {estimativoSeleccionado && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-base sm:text-lg font-extrabold text-emerald-950 leading-snug">
                      {estimativoSeleccionado.titulo}
                    </p>
                    <p className="text-xs text-emerald-900 leading-relaxed">
                      {estimativoSeleccionado.detalle}
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-emerald-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 font-mono tabular-nums">
                  <span>
                    {calculandoRuta || geocodingCalles
                      ? 'Calculando recorrido...'
                      : `Recorrido aprox.: ${estimativoSeleccionado.kmEstimados} km${
                          duracionMin > 0 ? ` · ~${duracionMin} min` : ''
                        }`}
                  </span>
                  {adicionalMonto > 0 && (
                    <span className="font-bold">
                      + {formatPrecioARS(adicionalMonto)} adic. (Total aprox.{' '}
                      {formatPrecioARS(
                        estimativoSeleccionado.estimadoPesos + adicionalMonto
                      )}
                      )
                    </span>
                  )}
                </div>

                {/* Adicional rápido opcional */}
                <div className="pt-2 border-t border-emerald-200/80 space-y-1.5">
                  <p className="text-[11px] font-semibold text-emerald-900">
                    Adicional opcional (para que lo tomen más rápido):
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {ADICIONALES_OPCIONES.map((monto) => {
                      const selected = adicionalMonto === monto;
                      return (
                        <button
                          key={monto}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setAdicionalMonto(selected ? 0 : monto)
                          }
                          className={`min-h-[44px] px-2.5 py-2 text-xs font-mono tabular-nums font-bold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                            selected
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-white text-slate-800 border-emerald-200 hover:border-emerald-700'
                          }`}
                        >
                          +{formatPrecioARS(monto)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
              </>
            )}

            {/* Forma de pago: Efectivo o Mercado Pago */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                ¿Cómo pagás?
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {METODOS_PAGO.map((opcion) => {
                  const active = metodoPago === opcion;
                  return (
                    <button
                      key={opcion}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setMetodoPago(opcion)}
                      className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? opcion === 'Mercado Pago'
                            ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                            : 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {opcion === 'Mercado Pago' ? (
                        <CreditCard
                          className="w-4 h-4 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <Banknote
                          className="w-4 h-4 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span>{opcion}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {formError && (
              <div
                role="alert"
                className="p-3 text-xs sm:text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl"
              >
                {formError}
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="p-3 text-xs sm:text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2"
              >
                <CheckCircle2
                  className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{successMessage}</span>
              </div>
            )}

            {/* Estimativo total grande ANTES del botón Pedir Remís */}
            {tipoViaje === 'boleto_unico' ? (
              <div
                aria-live="polite"
                className="p-4 bg-emerald-900 text-white rounded-2xl text-center space-y-1 shadow-sm"
              >
                <p className="text-xl sm:text-2xl font-extrabold tracking-tight font-mono tabular-nums">
                  {boletoPasajeros === 1
                    ? `Boleto Único: ${formatPrecioARS(calculoBoletoUnico.precioPorPersona)}`
                    : `Total ${boletoPasajeros} personas: ${formatPrecioARS(calculoBoletoUnico.total)}`}
                </p>
                <p className="text-xs text-emerald-100 font-mono tabular-nums">
                  {calculoBoletoUnico.dePasada
                    ? `${formatPrecioARS(BOLETO_UNICO_PRECIO_BASE)} por persona · Levantada de pasada`
                    : calculoBoletoUnico.kmExtraAPlaza > 0
                      ? `${formatPrecioARS(BOLETO_UNICO_PRECIO_BASE)} + ${calculoBoletoUnico.kmExtraAPlaza} km (${formatPrecioARS(calculoBoletoUnico.costoKmExtra)}) = ${formatPrecioARS(calculoBoletoUnico.precioPorPersona)} por persona`
                      : `${formatPrecioARS(BOLETO_UNICO_PRECIO_BASE)} por persona · ${calculoBoletoUnico.origenFinal} → ${calculoBoletoUnico.destinoFinal}`}
                </p>
              </div>
            ) : (
              estimativoSeleccionado && (() => {
                const kmViaje = estimativoSeleccionado.kmEstimados;
                const costoKm = Math.round(kmViaje * tarifasVigentes.precioPorKm);
                const bajada = tarifasVigentes.bajadaBandera;
                const totalExacto = Math.round(costoKm + bajada + adicionalMonto);
                return (
                  <div
                    aria-live="polite"
                    className="p-4 bg-slate-900 text-white rounded-2xl text-center space-y-1 shadow-sm"
                  >
                    <p className="text-xl sm:text-2xl font-extrabold tracking-tight font-mono tabular-nums">
                      {bajada > 0
                        ? `Tu viaje sale aprox ${formatPrecioARS(totalExacto)}`
                        : `Tu viaje sale aprox ${formatPrecioARS(costoKm + adicionalMonto)} + bajada`}
                    </p>
                    <p className="text-xs text-slate-300 font-mono tabular-nums">
                      {calculandoRuta || geocodingCalles
                        ? 'Calculando km del viaje...'
                        : bajada > 0
                          ? `${kmViaje} km × ${formatPrecioARS(tarifasVigentes.precioPorKm)} (${formatPrecioARS(costoKm)}) + bajada ${formatPrecioARS(bajada)}${
                              adicionalMonto > 0
                                ? ` + adic. ${formatPrecioARS(adicionalMonto)}`
                                : ''
                            }`
                          : `${kmViaje} km × ${formatPrecioARS(tarifasVigentes.precioPorKm)}${
                              adicionalMonto > 0
                                ? ` + adic. ${formatPrecioARS(adicionalMonto)}`
                                : ''
                            } + bajada de bandera`}
                    </p>
                  </div>
                );
              })()
            )}

            {/* Botón principal de pedir remís (sin pedir ningún dato personal) */}
            <button
              type="button"
              disabled={
                submitting ||
                (tipoViaje === 'especial' && !especialListoParaPedir)
              }
              onClick={handlePedirRemis}
              className="w-full min-h-[54px] inline-flex items-center justify-center gap-2.5 px-5 py-3.5 text-base font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-600 rounded-xl transition-colors cursor-pointer text-center shadow-sm"
            >
              <Send className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {submitting
                  ? 'Enviando pedido...'
                  : tipoViaje === 'boleto_unico'
                    ? user
                      ? `Pedir Boleto Único (${boletoPasajeros} ${
                          boletoPasajeros === 1 ? 'persona' : 'personas'
                        })`
                      : `Ingresar con Google y Pedir Boleto`
                    : !especialListoParaPedir
                      ? destinoModo === 'centro_calles'
                        ? 'Escribí entre qué calles vas'
                        : destinoModo === 'barrios'
                          ? 'Elegí un barrio arriba'
                          : 'Elegí una localidad arriba'
                      : user
                        ? `Pedir Remís a ${destinoEspecialTexto}`
                        : `Ingresar con Google y Pedir`}
              </span>
            </button>

            {/* Tarifa fija siempre visible abajo */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 font-mono tabular-nums">
                <Route
                  className="w-4 h-4 text-emerald-700 shrink-0"
                  aria-hidden="true"
                />
                <span>Precio {formatPrecioARS(tarifasVigentes.precioPorKm)} por km</span>
              </div>
              <span className="text-[11px] text-slate-500 font-medium">
                San José · 24 hs
              </span>
            </div>
          </section>

          {/* Estado del pedido en tiempo real + Chat con el chofer */}
          {user && (loadingViajes || viajeActual) && (
            <section
              aria-labelledby="estado-pedido-titulo"
              className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100">
                <h2
                  id="estado-pedido-titulo"
                  className="font-display text-lg font-bold text-slate-900"
                >
                  Tu viaje
                </h2>
                {misViajes.length > 0 && (
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    {misViajes.length}{' '}
                    {misViajes.length === 1 ? 'viaje' : 'viajes'}
                  </span>
                )}
              </div>

              {loadingViajes ? (
                <div className="py-4 space-y-3" aria-busy="true">
                  <div className="h-5 w-40 bg-slate-100 rounded animate-pulse" />
                  <div className="h-16 w-full bg-slate-100 rounded-xl animate-pulse" />
                </div>
              ) : viajeActual ? (
                <div className="space-y-4">
                  <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-xl space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          {formatFechaHora(viajeActual.creadoEn)}
                          {` · ${viajeActual.metodo_pago}`}
                        </p>
                        <p className="text-sm font-bold text-slate-900 mt-0.5 truncate">
                          Hasta: {viajeActual.destino}
                        </p>
                        <p className="text-xs text-slate-600 truncate">
                          Desde: {viajeActual.origen}
                        </p>
                      </div>
                      <EstadoBadge estado={viajeActual.estado} />
                    </div>

                    {/* Búsqueda de móvil con ampliación automática a 8 km a los 20s */}
                    {viajeActual.estado === 'Pendiente' &&
                      !viajeActual.choferUid && (
                        <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs font-medium text-sky-900">
                            <span className="inline-flex items-center gap-1.5">
                              <Radio
                                className="w-3.5 h-3.5 text-sky-700 shrink-0"
                                aria-hidden="true"
                              />
                              <span>
                                {viajeActual.radio_busqueda_km >= 8 ||
                                elapsedSearchSec >= SEARCH_ESCALATION_SECONDS
                                  ? 'Buscando en 8 km (San José y Santa María)'
                                  : `Buscando chofer cercano (2 km) · ${Math.max(
                                      0,
                                      SEARCH_ESCALATION_SECONDS -
                                        elapsedSearchSec
                                    )}s`}
                              </span>
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-sky-800">
                              {viajeActual.radio_busqueda_km >= 8 ||
                              elapsedSearchSec >= SEARCH_ESCALATION_SECONDS
                                ? '8 km'
                                : '2 km'}
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-sky-200/80 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-sky-600 transition-all duration-500"
                              style={{
                                width: `${Math.min(
                                  100,
                                  viajeActual.radio_busqueda_km >= 8
                                    ? 100
                                    : Math.round(
                                        (elapsedSearchSec /
                                          SEARCH_ESCALATION_SECONDS) *
                                          100
                                      )
                                )}%`,
                              }}
                            />
                          </div>
                        </div>
                      )}

                    <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200/70">
                      <div>
                        <p className="text-[11px] text-slate-500">
                          Móvil / Chofer
                        </p>
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 mt-0.5 font-mono tabular-nums truncate">
                          {viajeActual.movil
                            ? viajeActual.movil
                            : 'Sin asignar aún'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">
                          {viajeActual.estado === 'Finalizado'
                            ? 'Total final'
                            : 'Estimativo'}
                        </p>
                        <p className="text-xs sm:text-sm font-bold text-emerald-800 mt-0.5 font-mono tabular-nums">
                          {viajeActual.monto_total > 0
                            ? `${formatPrecioARS(viajeActual.monto_total)}${
                                viajeActual.estado === 'Finalizado'
                                  ? ''
                                  : ' aprox.'
                              }`
                            : `${formatPrecioARS(tarifasVigentes.precioPorKm)}/km`}
                        </p>
                      </div>
                    </div>

                    {/* Adicional rápido mientras espera chofer */}
                    {viajeActual.estado === 'Pendiente' &&
                      !viajeActual.choferUid &&
                      !viajeActual.movil && (
                        <div className="pt-2.5 border-t border-slate-200/70 space-y-2">
                          <p className="text-xs font-medium text-slate-700">
                            Ofrecer adicional para que lo tomen más rápido:
                          </p>
                          <div className="grid grid-cols-3 gap-2">
                            {ADICIONALES_OPCIONES.map((monto) => {
                              const selected =
                                viajeActual.adicional_monto === monto;
                              return (
                                <button
                                  key={monto}
                                  type="button"
                                  disabled={
                                    updatingAdicionalId === viajeActual.id
                                  }
                                  aria-pressed={selected}
                                  onClick={() =>
                                    handleActualizarAdicionalPedido(
                                      viajeActual,
                                      monto
                                    )
                                  }
                                  className={`min-h-[44px] py-2 px-2.5 text-xs font-mono tabular-nums font-bold rounded-xl border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                                    selected
                                      ? 'bg-emerald-700 text-white border-emerald-700'
                                      : 'bg-white text-slate-800 border-slate-300 hover:border-emerald-700'
                                  }`}
                                >
                                  +{formatPrecioARS(monto)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                  </div>

                  {/* Historial del chat si el viaje ya finalizó */}
                  {viajeActual.choferUid &&
                    viajeActual.estado === 'Finalizado' && (
                      <ViajeChatBox
                        viaje={viajeActual}
                        currentUserUid={user.uid}
                        currentUserRole="cliente"
                        currentUserName={viajeActual.nombre || 'Pasajero'}
                        otherPartyLabel={viajeActual.movil || 'Chofer asignado'}
                        otherPartyPhoto={viajeActual.choferFoto || ''}
                        defaultOpen={false}
                      />
                    )}

                  {viajesAnteriores.length > 0 && (
                    <div>
                      <h3 className="text-xs font-semibold text-slate-500 mb-2">
                        Viajes anteriores
                      </h3>
                      <div className="divide-y divide-slate-100 border-t border-slate-100">
                        {viajesAnteriores.map((viaje) => (
                          <div
                            key={viaje.id}
                            className="py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-slate-800 truncate">
                                Hasta: {viaje.destino}
                              </p>
                              <p className="text-xs text-slate-500 font-mono tabular-nums">
                                {formatFechaHora(viaje.creadoEn)}
                                {` · ${viaje.metodo_pago}`}
                                {viaje.monto_total > 0
                                  ? ` · ${formatPrecioARS(viaje.monto_total)}`
                                  : ''}
                              </p>
                            </div>
                            <EstadoBadge estado={viaje.estado} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
