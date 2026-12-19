import { useMemo, useState } from 'react';
import {
  Calendar,
  Car,
  ChevronDown,
  ChevronUp,
  Download,
} from 'lucide-react';
import {
  COMISION_POR_KM_DUENO,
  DEFAULT_TARIFAS,
  formatFechaHora,
  formatPrecioARS,
  normalizeZonaChofer,
  PAGO_CHOFER_POR_KM,
  type Chofer,
  type EstadoChofer,
  type Viaje,
  type ZonaChofer,
} from '../types/viaje';
import { EstadoBadge } from './EstadoBadge';

interface ResumenMensualPanelProps {
  viajes: Viaje[];
  choferes: Chofer[];
  loading: boolean;
  comisionPorcentaje?: number;
}

const MESES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function sanitizeCsvCell(value: string | number): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

interface GrupoChoferResumen {
  key: string;
  nombreCompleto: string;
  dni: string;
  movilLabel: string;
  modeloVehiculo: string;
  patente: string;
  fotoData: string;
  zona?: ZonaChofer;
  estadoChofer?: EstadoChofer;
  esRegistrado: boolean;
  viajes: Viaje[];
  cantidadViajes: number;
  viajesNoCancelados: number;
  finalizados: number;
  cancelados: number;
  totalGenerado: number;
  totalFinalizados: number;
  comisionJesus: number;
  netoChofer: number;
  totalKm: number;
  kmFinalizados: number;
}

export function ResumenMensualPanel({
  viajes,
  choferes,
  loading,
  comisionPorcentaje = DEFAULT_TARIFAS.comisionPorcentaje,
}: ResumenMensualPanelProps) {
  const now = new Date();
  const [mesSeleccionado, setMesSeleccionado] = useState<number>(now.getMonth());
  const [anioSeleccionado, setAnioSeleccionado] = useState<number>(
    now.getFullYear()
  );
  const [expandedChoferKey, setExpandedChoferKey] = useState<string | null>(null);

  const aniosDisponibles = useMemo(() => {
    const years = new Set<number>([now.getFullYear()]);
    for (const v of viajes) {
      if (v.creadoEn) {
        years.add(v.creadoEn.toDate().getFullYear());
      }
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [viajes, now]);

  const viajesDelMes = useMemo(() => {
    return viajes.filter((v) => {
      if (!v.creadoEn) return false;
      const fecha = v.creadoEn.toDate();
      return (
        fecha.getMonth() === mesSeleccionado &&
        fecha.getFullYear() === anioSeleccionado
      );
    });
  }, [viajes, mesSeleccionado, anioSeleccionado]);

  const metricasMes = useMemo(() => {
    let finalizados = 0;
    let cancelados = 0;
    let enCursoOPendientes = 0;
    let kmTotales = 0;
    let kmFinalizados = 0;
    let recaudacionFinalizados = 0;

    for (const v of viajesDelMes) {
      if (v.estado === 'Finalizado') {
        finalizados += 1;
        recaudacionFinalizados += v.monto_total || 0;
        kmFinalizados += v.kilometros_recorridos || 0;
      } else if (v.estado === 'Cancelado') {
        cancelados += 1;
      } else {
        enCursoOPendientes += 1;
      }

      if (v.estado !== 'Cancelado') {
        kmTotales += v.kilometros_recorridos || 0;
      }
    }

    const comisionJesusFinalizados = Math.round(
      kmFinalizados * COMISION_POR_KM_DUENO
    );
    const netoChoferesFinalizados = Math.max(
      0,
      recaudacionFinalizados - comisionJesusFinalizados
    );

    return {
      total: viajesDelMes.length,
      finalizados,
      cancelados,
      enCursoOPendientes,
      kmTotales: Number(kmTotales.toFixed(1)),
      kmFinalizados: Number(kmFinalizados.toFixed(1)),
      recaudacionFinalizados,
      comisionJesusFinalizados,
      netoChoferesFinalizados,
    };
  }, [viajesDelMes]);

  // Agrupación mensual por remisero / chofer (conservada aunque se limpie la vista de HOY)
  const resumenPorChofer = useMemo(() => {
    const grupos = new Map<string, GrupoChoferResumen>();

    for (const c of choferes) {
      const movilDefault = `${c.nombreCompleto} (${c.patente})`;
      grupos.set(c.uid, {
        key: c.uid,
        nombreCompleto: c.nombreCompleto,
        dni: c.dni,
        movilLabel: movilDefault,
        modeloVehiculo: c.modeloVehiculo,
        patente: c.patente,
        fotoData: c.fotoData,
        zona: normalizeZonaChofer(c.zona),
        estadoChofer: c.estado,
        esRegistrado: true,
        viajes: [],
        cantidadViajes: 0,
        viajesNoCancelados: 0,
        finalizados: 0,
        cancelados: 0,
        totalGenerado: 0,
        totalFinalizados: 0,
        comisionJesus: 0,
        netoChofer: 0,
        totalKm: 0,
        kmFinalizados: 0,
      });
    }

    for (const v of viajesDelMes) {
      let targetKey = v.choferUid && grupos.has(v.choferUid) ? v.choferUid : '';

      if (!targetKey && v.movil.trim()) {
        const matchChofer = choferes.find(
          (c) =>
            `${c.nombreCompleto} (${c.patente})`.toLowerCase() ===
              v.movil.trim().toLowerCase() ||
            c.nombreCompleto.toLowerCase() === v.movil.trim().toLowerCase()
        );
        if (matchChofer) {
          targetKey = matchChofer.uid;
        }
      }

      if (!targetKey) {
        const label = v.movil.trim() || 'Sin chofer asignado';
        targetKey = `manual:${label}`;
        if (!grupos.has(targetKey)) {
          grupos.set(targetKey, {
            key: targetKey,
            nombreCompleto: label,
            dni: '—',
            movilLabel: label,
            modeloVehiculo: v.movil.trim()
              ? 'Unidad asignada manualmente'
              : 'Sin chofer asignado',
            patente: '—',
            fotoData: '',
            esRegistrado: false,
            viajes: [],
            cantidadViajes: 0,
            viajesNoCancelados: 0,
            finalizados: 0,
            cancelados: 0,
            totalGenerado: 0,
            totalFinalizados: 0,
            comisionJesus: 0,
            netoChofer: 0,
            totalKm: 0,
            kmFinalizados: 0,
          });
        }
      }

      const grupo = grupos.get(targetKey)!;
      grupo.viajes.push(v);
      grupo.cantidadViajes += 1;
      if (v.estado === 'Finalizado') {
        grupo.finalizados += 1;
        grupo.totalFinalizados += v.monto_total || 0;
        grupo.kmFinalizados += v.kilometros_recorridos || 0;
      }
      if (v.estado === 'Cancelado') {
        grupo.cancelados += 1;
      } else {
        grupo.viajesNoCancelados += 1;
        grupo.totalGenerado += v.monto_total || 0;
        grupo.totalKm += v.kilometros_recorridos || 0;
      }
      if (v.movil.trim() && grupo.esRegistrado) {
        grupo.movilLabel = v.movil.trim();
      }
    }

    const list = Array.from(grupos.values()).map((grupo) => {
      const comisionJesus = Math.round(
        grupo.kmFinalizados * COMISION_POR_KM_DUENO
      );
      const netoChofer = Math.max(0, grupo.totalFinalizados - comisionJesus);
      return {
        ...grupo,
        totalKm: Number(grupo.totalKm.toFixed(1)),
        kmFinalizados: Number(grupo.kmFinalizados.toFixed(1)),
        comisionJesus,
        netoChofer,
      };
    });

    return list.sort((a, b) => {
      if (b.totalFinalizados !== a.totalFinalizados) {
        return b.totalFinalizados - a.totalFinalizados;
      }
      if (b.viajesNoCancelados !== a.viajesNoCancelados) {
        return b.viajesNoCancelados - a.viajesNoCancelados;
      }
      return a.nombreCompleto.localeCompare(b.nombreCompleto, 'es');
    });
  }, [viajesDelMes, choferes, comisionPorcentaje]);

  function handleExportarCSV() {
    const headers = [
      'Fecha y Hora',
      'Chofer / Movil',
      'Pasajero',
      'Origen',
      'Destino',
      'Estado',
      'Kilometros',
      'Monto Total Pasajero (ARS)',
      `Comision Dueno $${COMISION_POR_KM_DUENO}/km (ARS)`,
      `Pago Chofer $${PAGO_CHOFER_POR_KM}/km (ARS)`,
    ];

    const rows = viajesDelMes.map((v) => {
      const esFinalizado = v.estado === 'Finalizado';
      const comision = esFinalizado
        ? Math.round((v.kilometros_recorridos || 0) * COMISION_POR_KM_DUENO)
        : 0;
      const neto = esFinalizado
        ? Math.max(0, (v.monto_total || 0) - comision)
        : 0;
      return [
        sanitizeCsvCell(formatFechaHora(v.creadoEn)),
        sanitizeCsvCell(v.movil || 'Sin asignar'),
        sanitizeCsvCell(v.nombre),
        sanitizeCsvCell(v.origen),
        sanitizeCsvCell(v.destino),
        sanitizeCsvCell(v.estado),
        sanitizeCsvCell(v.kilometros_recorridos || 0),
        sanitizeCsvCell(v.monto_total || 0),
        sanitizeCsvCell(comision),
        sanitizeCsvCell(neto),
      ];
    });

    const csvContent =
      '\uFEFF' +
      [headers.map(sanitizeCsvCell).join(','), ...rows.map((r) => r.join(','))].join(
        '\n'
      );

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const mesPad = String(mesSeleccionado + 1).padStart(2, '0');
    const link = document.createElement('a');
    link.href = url;
    link.download = `resumen-remis-san-roque-${anioSeleccionado}-${mesPad}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
        <div className="h-56 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Selector de Mes y Año + Exportar CSV */}
      <section
        aria-label="Selector de período mensual"
        className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Calendar
            className="w-4 h-4 text-emerald-700 shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-slate-900">
              Resumen de {MESES_ES[mesSeleccionado]} {anioSeleccionado}
            </h2>
            <p className="text-xs text-slate-500">
              Guardado todo el mes aunque limpies la vista de hoy. Tocá un remisero para ver sus viajes.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label htmlFor="resumen-mes" className="sr-only">
            Mes
          </label>
          <select
            id="resumen-mes"
            value={mesSeleccionado}
            onChange={(e) => {
              setMesSeleccionado(Number(e.target.value));
              setExpandedChoferKey(null);
            }}
            className="min-h-[38px] px-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-emerald-700 cursor-pointer"
          >
            {MESES_ES.map((nombreMes, index) => (
              <option key={nombreMes} value={index}>
                {nombreMes}
              </option>
            ))}
          </select>

          <label htmlFor="resumen-anio" className="sr-only">
            Año
          </label>
          <select
            id="resumen-anio"
            value={anioSeleccionado}
            onChange={(e) => {
              setAnioSeleccionado(Number(e.target.value));
              setExpandedChoferKey(null);
            }}
            className="min-h-[38px] px-3 py-1.5 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-emerald-700 cursor-pointer"
          >
            {aniosDisponibles.map((anio) => (
              <option key={anio} value={anio}>
                {anio}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={viajesDelMes.length === 0}
            onClick={handleExportarCSV}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Exportar CSV</span>
          </button>
        </div>
      </section>

      {/* Indicadores compactos del mes (solo visible para el dueño) */}
      <section
        aria-label="Totales del mes"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-3.5 sm:p-4">
            <p className="text-xs font-medium text-slate-500">Viajes finalizados</p>
            <p className="mt-0.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {metricasMes.finalizados}
              <span className="text-xs font-normal text-slate-500 ml-1.5">
                / {metricasMes.total} tot.
              </span>
            </p>
            <p className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500">
              {metricasMes.kmFinalizados.toLocaleString('es-AR', {
                maximumFractionDigits: 1,
              })}{' '}
              km finalizados
            </p>
          </div>

          <div className="p-3.5 sm:p-4">
            <p className="text-xs font-medium text-slate-500">
              Pasajero pagó ($970/km)
            </p>
            <p className="mt-0.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {formatPrecioARS(metricasMes.recaudacionFinalizados)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Nunca se suma comisión al cliente
            </p>
          </div>

          <div className="p-3.5 sm:p-4">
            <p className="text-xs font-medium text-slate-500">
              Para choferes ({formatPrecioARS(PAGO_CHOFER_POR_KM)}/km)
            </p>
            <p className="mt-0.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
              {formatPrecioARS(metricasMes.netoChoferesFinalizados)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Descontada tu comisión de adentro
            </p>
          </div>

          <div className="p-3.5 sm:p-4 bg-emerald-50/80">
            <p className="text-xs font-semibold text-emerald-900">
              Tu comisión ({formatPrecioARS(COMISION_POR_KM_DUENO)}/km)
            </p>
            <p className="mt-0.5 text-xl font-bold text-emerald-700 font-mono tabular-nums">
              {formatPrecioARS(metricasMes.comisionJesusFinalizados)}
            </p>
            <p className="mt-0.5 text-[11px] font-semibold font-mono tabular-nums text-emerald-800">
              {metricasMes.kmFinalizados.toLocaleString('es-AR', {
                maximumFractionDigits: 1,
              })}{' '}
              km × {formatPrecioARS(COMISION_POR_KM_DUENO)} ={' '}
              {formatPrecioARS(metricasMes.comisionJesusFinalizados)}
            </p>
          </div>
        </div>

        <div className="px-4 py-2.5 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
          <span className="text-slate-300">
            Solo visible para vos · Pasajero: <strong className="text-white font-mono">$970/km</strong> · Chofer:{' '}
            <strong className="text-white font-mono">${PAGO_CHOFER_POR_KM}/km</strong> · Tu comisión:{' '}
            <strong className="text-emerald-300 font-mono">${COMISION_POR_KM_DUENO}/km</strong> (adentro)
          </span>
          <span className="font-mono tabular-nums font-bold text-emerald-300">
            Total mes: {metricasMes.kmFinalizados.toLocaleString('es-AR', { maximumFractionDigits: 1 })} km ×{' '}
            {formatPrecioARS(COMISION_POR_KM_DUENO)} = {formatPrecioARS(metricasMes.comisionJesusFinalizados)}
          </span>
        </div>
      </section>

      {/* Lista resumen por remisero (sin listar todos los pedidos sueltos) */}
      <section aria-labelledby="resumen-choferes-titulo" className="space-y-2.5">
        <h3
          id="resumen-choferes-titulo"
          className="font-display text-base font-bold text-slate-900"
        >
          Resumen por remisero ({resumenPorChofer.length})
        </h3>

        {resumenPorChofer.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <Car
              className="w-8 h-8 text-slate-300 mx-auto mb-2"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-700">
              No hay remiseros ni viajes registrados en {MESES_ES[mesSeleccionado]}{' '}
              {anioSeleccionado}
            </p>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 max-h-[64vh] overflow-y-auto overscroll-contain">
            {resumenPorChofer.map((grupo) => {
              const isExpanded = expandedChoferKey === grupo.key;
              const isPausado =
                grupo.estadoChofer === 'pausado' ||
                grupo.estadoChofer === 'rechazado';
              const viajesParaMostrar =
                grupo.finalizados > 0
                  ? grupo.finalizados
                  : grupo.viajesNoCancelados;
              const montoResumen =
                grupo.totalFinalizados > 0
                  ? grupo.totalFinalizados
                  : grupo.totalGenerado;

              return (
                <div key={grupo.key}>
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpandedChoferKey(isExpanded ? null : grupo.key)
                    }
                    className="w-full px-4 py-3.5 text-left hover:bg-slate-50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                        {grupo.fotoData ? (
                          <img
                            src={grupo.fotoData}
                            alt={grupo.nombreCompleto}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Car
                            className="w-4 h-4 text-slate-400"
                            aria-hidden="true"
                          />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
                            {grupo.nombreCompleto}
                          </span>
                          {grupo.patente !== '—' && (
                            <span className="text-xs font-mono text-slate-500">
                              · {grupo.patente}
                            </span>
                          )}
                          {grupo.esRegistrado && (
                            <span className="text-[11px] font-medium text-emerald-800">
                              ·{' '}
                              {grupo.zona === 'santa_maria'
                                ? 'Santa María'
                                : 'San José'}
                            </span>
                          )}
                          {grupo.esRegistrado && isPausado && (
                            <span className="text-[11px] font-semibold text-amber-700">
                              · Pausado
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm font-mono tabular-nums text-slate-700 mt-0.5">
                          <span className="font-semibold text-slate-900">
                            {viajesParaMostrar}{' '}
                            {viajesParaMostrar === 1 ? 'viaje' : 'viajes'}
                          </span>
                          {' · '}
                          <span>
                            {grupo.totalKm.toLocaleString('es-AR', {
                              maximumFractionDigits: 1,
                            })}{' '}
                            km
                          </span>
                          {' · '}
                          <span className="font-bold text-slate-900">
                            {formatPrecioARS(montoResumen)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 pl-13 sm:pl-0">
                      <div className="flex items-center gap-4">
                        <div className="text-left sm:text-right">
                          <p className="text-[11px] text-slate-500 font-medium">
                            Chofer ({formatPrecioARS(PAGO_CHOFER_POR_KM)}/km)
                          </p>
                          <p className="text-sm font-bold text-slate-800 font-mono tabular-nums">
                            {formatPrecioARS(grupo.netoChofer)}
                          </p>
                        </div>
                        <div className="text-left sm:text-right">
                          <p className="text-[11px] text-emerald-800 font-medium">
                            Comisión ({formatPrecioARS(COMISION_POR_KM_DUENO)}/km)
                          </p>
                          <p className="text-sm font-bold text-emerald-700 font-mono tabular-nums">
                            {formatPrecioARS(grupo.comisionJesus)}
                          </p>
                        </div>
                      </div>
                      {isExpanded ? (
                        <ChevronUp
                          className="w-4 h-4 text-slate-500 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="w-4 h-4 text-slate-500 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </button>

                  {/* Detalle del remisero (solo se abre al tocar su nombre) */}
                  {isExpanded && (
                    <div className="bg-slate-50/90 border-t border-slate-200 px-4 py-3">
                      {grupo.viajes.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">
                          Este remisero no tiene viajes registrados en{' '}
                          {MESES_ES[mesSeleccionado]} {anioSeleccionado}.
                        </p>
                      ) : (
                        <div className="max-h-72 overflow-y-auto overscroll-contain">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="sticky top-0 bg-slate-50 z-10">
                              <tr className="border-b border-slate-200 text-slate-500">
                                <th className="py-2 pr-3 font-medium whitespace-nowrap">
                                  Fecha
                                </th>
                                <th className="py-2 pr-3 font-medium whitespace-nowrap">
                                  Quién llevó
                                </th>
                                <th className="py-2 pr-3 font-medium">
                                  De dónde a dónde
                                </th>
                                <th className="py-2 pr-3 font-medium text-right whitespace-nowrap">
                                  Km
                                </th>
                                <th className="py-2 pr-3 font-medium text-right whitespace-nowrap">
                                  Monto
                                </th>
                                <th className="py-2 font-medium text-right whitespace-nowrap">
                                  Estado
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/70">
                              {grupo.viajes.map((v) => (
                                <tr key={v.id}>
                                  <td className="py-2 pr-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                    {formatFechaHora(v.creadoEn)}
                                  </td>
                                  <td className="py-2 pr-3 text-slate-900 font-semibold whitespace-nowrap">
                                    {v.nombre || 'Pasajero'}
                                  </td>
                                  <td className="py-2 pr-3 text-slate-700 min-w-[180px]">
                                    {v.origen} → {v.destino}
                                  </td>
                                  <td className="py-2 pr-3 font-mono tabular-nums text-slate-700 text-right whitespace-nowrap">
                                    {v.kilometros_recorridos > 0
                                      ? `${v.kilometros_recorridos} km`
                                      : '—'}
                                  </td>
                                  <td className="py-2 pr-3 font-mono tabular-nums font-semibold text-slate-900 text-right whitespace-nowrap">
                                    {formatPrecioARS(v.monto_total)}
                                  </td>
                                  <td className="py-2 text-right whitespace-nowrap">
                                    <EstadoBadge estado={v.estado} />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
