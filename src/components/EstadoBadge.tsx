import { Car, CheckCircle2, Clock, XCircle } from 'lucide-react';
import type { EstadoViaje } from '../types/viaje';

interface EstadoBadgeProps {
  estado: EstadoViaje;
}

export function EstadoBadge({ estado }: EstadoBadgeProps) {
  if (estado === 'Pendiente') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-amber-50 text-amber-800 border border-amber-200/80 whitespace-nowrap shrink-0">
        <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
        <span>Pendiente</span>
      </span>
    );
  }

  if (estado === 'En camino') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-sky-50 text-sky-800 border border-sky-200/80 whitespace-nowrap shrink-0">
        <Car className="w-3.5 h-3.5 text-sky-700 shrink-0" aria-hidden="true" />
        <span>En camino</span>
      </span>
    );
  }

  if (estado === 'Cancelado') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-red-50 text-red-800 border border-red-200/80 whitespace-nowrap shrink-0">
        <XCircle className="w-3.5 h-3.5 text-red-700 shrink-0" aria-hidden="true" />
        <span>Cancelado</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/80 whitespace-nowrap shrink-0">
      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
      <span>Finalizado</span>
    </span>
  );
}
