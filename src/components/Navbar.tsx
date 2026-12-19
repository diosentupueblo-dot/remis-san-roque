import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { Car, LogIn, LogOut, ShieldCheck, User as UserIcon } from 'lucide-react';
import { isOperatorUser } from '../firebase';

export type ActiveTab = 'pedir' | 'choferes' | 'central';

interface NavbarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  user: User | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function Navbar({
  activeTab,
  onTabChange,
  user,
  authLoading,
  onSignIn,
  onSignOut,
}: NavbarProps) {
  const showCentralTab = isOperatorUser(user);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!user) {
      setMenuOpen(false);
    }
  }, [user]);

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-[1200px] mx-auto px-3 sm:px-6 min-h-16 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-6">
        <button
          type="button"
          onClick={() => onTabChange('pedir')}
          className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 rounded"
        >
          Remis San Roque
        </button>

        {/* Botón arriba para cambiar entre "Soy Cliente" y "Soy Chofer" (+ Panel del Dueño) */}
        <nav
          aria-label="Cambiar modo de uso"
          className="order-3 sm:order-2 w-full sm:w-auto flex items-center justify-center gap-1.5 overflow-x-auto pb-0.5 sm:pb-0"
        >
          <div className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => onTabChange('pedir')}
              aria-current={activeTab === 'pedir' ? 'page' : undefined}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-700 ${
                activeTab === 'pedir'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Soy Cliente</span>
            </button>

            <button
              type="button"
              onClick={() => onTabChange('choferes')}
              aria-current={activeTab === 'choferes' ? 'page' : undefined}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-700 ${
                activeTab === 'choferes'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-700 hover:text-slate-900 hover:bg-white/60'
              }`}
            >
              <Car className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Soy Chofer</span>
            </button>
          </div>

          {showCentralTab && (
            <button
              type="button"
              onClick={() => onTabChange('central')}
              aria-current={activeTab === 'central' ? 'page' : undefined}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-700 ${
                activeTab === 'central'
                  ? 'bg-emerald-900 text-white border-emerald-900 shadow-xs'
                  : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Panel del Dueño</span>
            </button>
          )}
        </nav>

        <div className="order-2 sm:order-3 flex items-center shrink-0">
          {authLoading ? (
            <div
              className="w-10 h-10 rounded-full bg-slate-100 animate-pulse"
              aria-hidden="true"
            />
          ) : user ? (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Mi Cuenta"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="w-10 h-10 inline-flex items-center justify-center text-slate-700 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 rounded-full transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-700"
              >
                <UserIcon className="w-5 h-5" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="Opciones de cuenta"
                  className="absolute right-0 mt-2 w-40 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50"
                >
                  <div
                    role="menuitem"
                    className="px-3.5 py-2.5 text-sm font-semibold text-slate-900 border-b border-slate-100"
                  >
                    Mi Cuenta
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full px-3.5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                    <span>Salir</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="min-h-[38px] inline-flex items-center gap-2 px-3.5 py-1.5 text-xs sm:text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-700"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Ingresar</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

