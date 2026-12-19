import type { Chofer } from '../types/viaje';

/**
 * Normaliza un número de teléfono argentino (Catamarca / San José) a formato E.164 sin "+"
 * para abrir WhatsApp de forma segura mediante https://wa.me/...
 */
export function normalizeWhatsAppDigits(rawPhone: string): string | null {
  let digits = String(rawPhone ?? '').replace(/\D+/g, '');
  if (!digits) return null;

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  if (digits.startsWith('549')) {
    // Ya tiene código país + 9 móvil
  } else if (digits.startsWith('54')) {
    let rest = digits.slice(2);
    if (rest.startsWith('0')) rest = rest.slice(1);
    if (!rest.startsWith('9')) {
      digits = `549${rest}`;
    } else {
      digits = `54${rest}`;
    }
  } else {
    if (digits.startsWith('0')) {
      digits = digits.slice(1);
    }
    // Si tiene prefijo local tipo 383815xxxxxx (12 dígitos con "15" tras 4 dígitos de área)
    if (digits.length === 12 && digits.slice(4, 6) === '15') {
      digits = digits.slice(0, 4) + digits.slice(6);
    } else if (digits.length === 11 && digits.slice(3, 5) === '15') {
      digits = digits.slice(0, 3) + digits.slice(5);
    }
    digits = `549${digits}`;
  }

  if (!/^[0-9]{8,15}$/.test(digits)) {
    return null;
  }

  return digits;
}

export function buildChoferApprovalWhatsAppUrl(chofer: Chofer): string | null {
  const targetPhone = chofer.whatsapp?.trim() || chofer.telefono?.trim();
  const digits = normalizeWhatsAppDigits(targetPhone);
  if (!digits) return null;

  const lines = [
    `Hola ${chofer.nombreCompleto}, te escribo desde *Remis San Roque* (San José, Catamarca) por tu registro de chofer:`,
    `• Nombre: ${chofer.nombreCompleto}`,
    `• DNI: ${chofer.dni || 'No informado'}`,
    `• Celular: ${chofer.telefono}`,
    `• WhatsApp: ${chofer.whatsapp || chofer.telefono}`,
    `• Auto: ${chofer.modeloVehiculo}`,
    `• Patente: ${chofer.patente}`,
    '',
    chofer.estado === 'pendiente'
      ? 'Tu solicitud está pendiente por aprobar. ¿Confirmamos estos datos para habilitarte en la app?'
      : 'Te contacto por tu cuenta en la app Remis San Roque.',
  ];

  const encodedText = encodeURIComponent(lines.join('\n'));
  return `https://wa.me/${digits}?text=${encodedText}`;
}
