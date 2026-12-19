import { CHOFER_CONSTRAINTS } from '../types/viaje';

/**
 * Comprime y redimensiona una foto elegida desde cámara o galería para guardarla en Firestore de forma liviana.
 */
export async function compressImageFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Seleccioná un archivo de imagen válido (JPG, PNG o WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      el.src = objectUrl;
    });

    const maxSide = 220;
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || maxSide) * scale));
    const height = Math.max(1, Math.round((img.height || maxSide) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo procesar la foto en este dispositivo.');
    }

    ctx.drawImage(img, 0, 0, width, height);

    const qualities = [0.74, 0.58, 0.42];
    for (const q of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      if (
        dataUrl.length <= CHOFER_CONSTRAINTS.fotoData.maxLength &&
        CHOFER_CONSTRAINTS.fotoData.pattern.test(dataUrl)
      ) {
        return dataUrl;
      }
    }

    throw new Error('La foto es demasiado pesada. Probá con otra imagen más liviana.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
