import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { BellRing } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar, type ActiveTab } from './components/Navbar';
import { PanelCentralTab } from './components/PanelCentralTab';
import { PedirRemisTab } from './components/PedirRemisTab';
import { PortalChoferesTab } from './components/PortalChoferesTab';
import { auth, db, isOperatorUser, signInWithGoogle, signOutUser } from './firebase';
import {
  startLoudDriverAlert,
  stopLoudDriverAlert,
  unlockDriverAudio,
} from './lib/alertaChofer';

function RemisApp() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('pedir');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isApprovedDriver, setIsApprovedDriver] = useState(false);
  const [backgroundPendingCount, setBackgroundPendingCount] = useState(0);
  const [backgroundMuted, setBackgroundMuted] = useState(false);

  // Desbloquear audio del celular ante el primer toque/clic en cualquier parte de la app
  useEffect(() => {
    const unlock = () => {
      void unlockDriverAudio();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  // Detectar si el usuario conectado es chofer aprobado (para avisar incluso si está en otra pestaña)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setIsApprovedDriver(false);
      return;
    }

    const choferRef = doc(db, 'choferes', user.uid);
    const unsubscribe = onSnapshot(
      choferRef,
      { includeMetadataChanges: true },
      (snap) => {
        if (!snap.exists()) {
          setIsApprovedDriver(false);
          return;
        }
        const data = snap.data();
        setIsApprovedDriver(
          data.rol === 'chofer' &&
            data.estado === 'aprobado' &&
            data.disponible !== false
        );
      },
      () => {
        setIsApprovedDriver(false);
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  // Si es chofer aprobado y está en otra pestaña, escuchar pedidos nuevos y hacer sonar el celular
  useEffect(() => {
    if (!authReady || !user || !isApprovedDriver || activeTab === 'choferes') {
      setBackgroundPendingCount(0);
      if (activeTab !== 'choferes') {
        stopLoudDriverAlert();
      }
      return;
    }

    const pendientesQuery = query(
      collection(db, 'viajes'),
      where('estado', '==', 'Pendiente')
    );

    const unsubscribe = onSnapshot(
      pendientesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        const nuevosDePasajeros = snapshot.docs.filter((d) => {
          const data = d.data();
          return !data.choferUid && String(data.clienteUid ?? '') !== user.uid;
        });
        setBackgroundPendingCount(nuevosDePasajeros.length);
        if (nuevosDePasajeros.length === 0) {
          setBackgroundMuted(false);
        }
      },
      () => {
        setBackgroundPendingCount(0);
      }
    );

    return () => unsubscribe();
  }, [authReady, user, isApprovedDriver, activeTab]);

  useEffect(() => {
    if (activeTab === 'choferes') return;
    if (isApprovedDriver && backgroundPendingCount > 0 && !backgroundMuted) {
      startLoudDriverAlert();
    } else {
      stopLoudDriverAlert();
    }
  }, [activeTab, isApprovedDriver, backgroundPendingCount, backgroundMuted]);

  // Si un usuario no administrador estaba en Panel de Central, volver a Pedir un Remís
  useEffect(() => {
    if (authReady && activeTab === 'central' && !isOperatorUser(user)) {
      setActiveTab('pedir');
    }
  }, [authReady, activeTab, user]);

  async function handleSignIn() {
    try {
      await signInWithGoogle(true);
    } catch {
      // Usuario canceló la ventana de Google
    }
  }

  async function handleSignOut() {
    try {
      await signOutUser();
    } catch {
      // Ignorar errores transitorios de cierre de sesión
    }
  }

  const canAccessCentral = isOperatorUser(user);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Navbar
        activeTab={activeTab}
        onTabChange={(tab) => {
          void unlockDriverAudio();
          if (tab === 'central' && !canAccessCentral) return;
          setActiveTab(tab);
        }}
        user={user}
        authLoading={!authReady}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      {isApprovedDriver && activeTab !== 'choferes' && backgroundPendingCount > 0 && (
        <div
          role="alert"
          className="bg-slate-900 text-white border-b-2 border-amber-400 px-4 py-2.5"
        >
          <div className="max-w-[1200px] mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
              <BellRing className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span>
                ¡Tenés {backgroundPendingCount}{' '}
                {backgroundPendingCount === 1 ? 'pedido de remís nuevo' : 'pedidos de remís nuevos'} esperando!
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setBackgroundMuted(true);
                  stopLoudDriverAlert();
                }}
                className="px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg cursor-pointer"
              >
                Silenciar
              </button>
              <button
                type="button"
                onClick={() => {
                  void unlockDriverAudio();
                  setActiveTab('choferes');
                }}
                className="px-3.5 py-1.5 text-xs font-bold bg-emerald-400 hover:bg-emerald-300 text-slate-950 rounded-lg cursor-pointer"
              >
                Ir a Soy Chofer
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1">
        {activeTab === 'pedir' && <PedirRemisTab user={user} authReady={authReady} />}
        {activeTab === 'choferes' && <PortalChoferesTab user={user} authReady={authReady} />}
        {activeTab === 'central' && canAccessCentral && (
          <PanelCentralTab user={user} authReady={authReady} />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>Remis San Roque · San José, Catamarca · Servicio las 24 horas</span>
          <span>Gestión de pedidos, chat en vivo y despacho en tiempo real</span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RemisApp />
    </ErrorBoundary>
  );
}
