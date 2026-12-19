import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  onSnapshot,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { Bell, ChevronDown, ChevronUp, MessageCircle, Send } from 'lucide-react';
import {
  commitWithLowSignalGrace,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  playChatNotificationChime,
  requestBrowserNotificationsPermission,
  unlockDriverAudio,
} from '../lib/alertaChofer';
import {
  CHAT_CONSTRAINTS,
  formatFechaHora,
  type MensajeChat,
  type Viaje,
} from '../types/viaje';

interface ViajeChatBoxProps {
  viaje: Viaje;
  currentUserUid: string;
  currentUserRole: 'cliente' | 'chofer';
  currentUserName: string;
  otherPartyLabel: string;
  otherPartyPhoto?: string;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
  onUnreadCountChange?: (count: number) => void;
  hideWhenClosed?: boolean;
}

const QUICK_REPLIES_CLIENTE = [
  'Ya estoy en camino',
  'Estoy afuera',
  'Estoy frente a la plaza',
];
const QUICK_REPLIES_CHOFER = [
  'Ya estoy en camino',
  'Estoy afuera',
  'Estoy frente a la plaza',
];

export function ViajeChatBox({
  viaje,
  currentUserUid,
  currentUserRole,
  currentUserName,
  otherPartyLabel,
  otherPartyPhoto = '',
  defaultOpen = true,
  open,
  onOpenChange,
  onUnreadCountChange,
  hideWhenClosed = false,
}: ViajeChatBoxProps) {
  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const [internalAbierto, setInternalAbierto] = useState(defaultOpen);
  const abierto = open !== undefined ? open : internalAbierto;
  const setAbierto = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(abierto) : next;
    if (open === undefined) {
      setInternalAbierto(resolved);
    }
    onOpenChange?.(resolved);
  };
  const [texto, setTexto] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [latestNotification, setLatestNotification] = useState<{
    nombre: string;
    texto: string;
  } | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      return 'unsupported';
    }
    return Notification.permission;
  });

  const initialLoadedRef = useRef(false);
  const seenMsgIdsRef = useRef<Set<string>>(new Set());
  const localMsgTimesRef = useRef<Record<string, number>>({});
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const abiertoRef = useRef(abierto);
  abiertoRef.current = abierto;

  const chatHabilitado =
    Boolean(viaje.choferUid) &&
    (viaje.estado === 'Pendiente' || viaje.estado === 'En camino');

  useEffect(() => {
    initialLoadedRef.current = false;
    seenMsgIdsRef.current = new Set();
    setMensajes([]);
    setUnreadCount(0);
    setLatestNotification(null);
  }, [viaje.id]);

  useEffect(() => {
    if (!viaje.choferUid || !currentUserUid) return;

    const filterField = currentUserRole === 'chofer' ? 'choferUid' : 'clienteUid';
    const mensajesQuery = query(
      collection(db, 'viajes', viaje.id, 'mensajes'),
      where(filterField, '==', currentUserUid)
    );

    const unsubscribe = onSnapshot(
      mensajesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        const list: MensajeChat[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          if (!localMsgTimesRef.current[docSnap.id]) {
            localMsgTimesRef.current[docSnap.id] = d.creadoEn
              ? d.creadoEn.toMillis()
              : Date.now();
          }
          return {
            id: docSnap.id,
            viajeId: String(d.viajeId ?? viaje.id),
            clienteUid: String(d.clienteUid ?? ''),
            choferUid: String(d.choferUid ?? ''),
            remitenteUid: String(d.remitenteUid ?? ''),
            remitenteRol: d.remitenteRol === 'chofer' ? 'chofer' : 'cliente',
            remitenteNombre: String(d.remitenteNombre ?? ''),
            texto: String(d.texto ?? ''),
            creadoEn: d.creadoEn ?? null,
          };
        });

        list.sort((a, b) => {
          const tA = a.creadoEn
            ? a.creadoEn.toMillis()
            : localMsgTimesRef.current[a.id] ?? 0;
          const tB = b.creadoEn
            ? b.creadoEn.toMillis()
            : localMsgTimesRef.current[b.id] ?? 0;
          return tA - tB;
        });

        if (!initialLoadedRef.current) {
          for (const msg of list) {
            seenMsgIdsRef.current.add(msg.id);
          }
          initialLoadedRef.current = true;
        } else {
          const nuevosDeOtro = list.filter(
            (msg) =>
              !seenMsgIdsRef.current.has(msg.id) &&
              msg.remitenteUid !== currentUserUid
          );
          for (const msg of list) {
            seenMsgIdsRef.current.add(msg.id);
          }
          if (nuevosDeOtro.length > 0) {
            const ultimo = nuevosDeOtro[nuevosDeOtro.length - 1];
            playChatNotificationChime(ultimo.remitenteNombre, ultimo.texto);
            setLatestNotification({
              nombre: ultimo.remitenteNombre,
              texto: ultimo.texto,
            });
            if (!abiertoRef.current) {
              setUnreadCount((c) => c + nuevosDeOtro.length);
            }
          }
        }

        setMensajes(list);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, `viajes/${viaje.id}/mensajes`);
        } catch {
          // Mantener UI operativa si hay un error transitorio
        }
      }
    );

    return () => unsubscribe();
  }, [viaje.id, viaje.choferUid, currentUserUid, currentUserRole]);

  useEffect(() => {
    onUnreadCountChange?.(unreadCount);
  }, [unreadCount, onUnreadCountChange]);

  useEffect(() => {
    if (abierto) {
      setUnreadCount(0);
      listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [abierto, mensajes.length]);

  async function enviarTexto(contenido: string) {
    const limpio = contenido.trim().slice(0, CHAT_CONSTRAINTS.texto.maxLength);
    if (!limpio || !viaje.choferUid || !chatHabilitado) return;

    setSendError(null);
    setSending(true);
    void unlockDriverAudio();

    try {
      await commitWithLowSignalGrace(
        addDoc(collection(db, 'viajes', viaje.id, 'mensajes'), {
          viajeId: viaje.id,
          clienteUid: viaje.clienteUid,
          choferUid: viaje.choferUid,
          remitenteUid: currentUserUid,
          remitenteRol: currentUserRole,
          remitenteNombre:
            currentUserName.trim().slice(0, CHAT_CONSTRAINTS.remitenteNombre.maxLength) ||
            (currentUserRole === 'chofer' ? 'Chofer' : 'Pasajero'),
          texto: limpio,
          creadoEn: serverTimestamp(),
        }),
        OperationType.CREATE,
        `viajes/${viaje.id}/mensajes`
      );
      setTexto('');
    } catch {
      setSendError('No se pudo enviar el mensaje. Reintentá en unos segundos.');
    } finally {
      setSending(false);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await enviarTexto(texto);
  }

  async function handleEnableNotifications() {
    void unlockDriverAudio();
    const res = await requestBrowserNotificationsPermission();
    setNotifPerm(res);
  }

  if (!viaje.choferUid) return null;

  if (hideWhenClosed && !abierto) {
    if (!latestNotification) return null;
    return (
      <div
        role="status"
        className="bg-amber-400 text-slate-950 px-4 py-2.5 rounded-xl flex items-center justify-between gap-3 text-xs font-semibold shadow-xs"
      >
        <div className="min-w-0 flex items-center gap-2">
          <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate">
            Nuevo mensaje de {latestNotification.nombre}: &ldquo;{latestNotification.texto}&rdquo;
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setAbierto(true);
              setUnreadCount(0);
              setLatestNotification(null);
            }}
            className="min-h-[34px] px-3 py-1 bg-slate-900 text-white rounded-lg cursor-pointer whitespace-nowrap"
          >
            Abrir chat
          </button>
          <button
            type="button"
            onClick={() => setLatestNotification(null)}
            className="min-h-[34px] px-2 py-1 text-slate-900 hover:bg-amber-300 rounded-lg cursor-pointer"
          >
            OK
          </button>
        </div>
      </div>
    );
  }

  const quickReplies =
    currentUserRole === 'chofer' ? QUICK_REPLIES_CHOFER : QUICK_REPLIES_CLIENTE;

  return (
    <section
      aria-label="Chat en vivo del viaje"
      className="bg-slate-900 text-white border border-slate-800 rounded-xl overflow-hidden shadow-xs"
    >
      {/* Alerta visual instantánea cuando llega un mensaje nuevo */}
      {latestNotification && (
        <div
          role="status"
          className="bg-amber-400 text-slate-950 px-4 py-2 flex items-center justify-between gap-3 text-xs font-semibold"
        >
          <div className="min-w-0 flex items-center gap-2">
            <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              Nuevo mensaje de {latestNotification.nombre}: &ldquo;{latestNotification.texto}&rdquo;
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!abierto && (
              <button
                type="button"
                onClick={() => {
                  setAbierto(true);
                  setUnreadCount(0);
                  setLatestNotification(null);
                }}
                className="px-2.5 py-1 bg-slate-900 text-white rounded-md cursor-pointer whitespace-nowrap"
              >
                Abrir
              </button>
            )}
            <button
              type="button"
              onClick={() => setLatestNotification(null)}
              className="px-2 py-1 text-slate-900 hover:bg-amber-300 rounded-md cursor-pointer"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* Encabezado del chat */}
      <div className="px-4 py-3 flex items-center justify-between gap-3 border-b border-slate-800">
        <button
          type="button"
          onClick={() => {
            void unlockDriverAudio();
            setAbierto((prev) => !prev);
            setUnreadCount(0);
          }}
          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
        >
          {otherPartyPhoto ? (
            <img
              src={otherPartyPhoto}
              alt={otherPartyLabel}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-emerald-400/60 shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 flex items-center justify-center shrink-0">
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate">
              Chat en vivo · {otherPartyLabel}
            </p>
            <p className="text-[11px] text-slate-300 font-mono tabular-nums truncate">
              {unreadCount > 0
                ? `${unreadCount} ${unreadCount === 1 ? 'mensaje nuevo sin leer' : 'mensajes nuevos sin leer'}`
                : mensajes.length === 0
                  ? 'Escribí acá para coordinar sin gastar crédito'
                  : `${mensajes.length} ${mensajes.length === 1 ? 'mensaje' : 'mensajes'}`}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {notifPerm === 'default' && (
            <button
              type="button"
              onClick={() => void handleEnableNotifications()}
              className="px-2.5 py-1.5 text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-amber-300 rounded-lg cursor-pointer whitespace-nowrap"
            >
              Activar avisos
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              void unlockDriverAudio();
              setAbierto((prev) => !prev);
              setUnreadCount(0);
            }}
            aria-label={abierto ? 'Ocultar chat' : 'Mostrar chat'}
            className="p-2 text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
          >
            {abierto ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {abierto && (
        <div className="p-4 space-y-3 bg-slate-950/60">
          <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
            {mensajes.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">
                Todavía no hay mensajes. Mandá un mensaje rápido o escribí abajo.
              </p>
            ) : (
              mensajes.map((msg) => {
                const esMio = msg.remitenteUid === currentUserUid;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${esMio ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-3.5 py-2 text-xs sm:text-sm leading-snug ${
                        esMio
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-800 text-slate-100 border border-slate-700'
                      }`}
                    >
                      <p className="text-[10px] font-semibold opacity-80 mb-0.5">
                        {esMio ? 'Vos' : msg.remitenteNombre} ·{' '}
                        {msg.remitenteRol === 'chofer' ? 'Chofer' : 'Cliente'}
                      </p>
                      <p className="break-words">{msg.texto}</p>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5 px-1">
                      {formatFechaHora(msg.creadoEn)}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          {chatHabilitado ? (
            <>
              <div className="flex flex-wrap gap-2">
                {quickReplies.map((frase) => (
                  <button
                    key={frase}
                    type="button"
                    disabled={sending}
                    onClick={() => void enviarTexto(frase)}
                    className="min-h-[38px] px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {frase}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={CHAT_CONSTRAINTS.texto.maxLength}
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  placeholder="Escribí un mensaje..."
                  aria-label="Escribir mensaje de chat"
                  className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={sending || !texto.trim()}
                  className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Enviar</span>
                </button>
              </form>

              {sendError && (
                <p role="alert" className="text-xs text-red-400">
                  {sendError}
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-400 text-center pt-1">
              El viaje finalizó. Podés consultar los mensajes guardados arriba.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
