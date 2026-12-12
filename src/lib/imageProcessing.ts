/*
 * Validación y compresión de portadas en el navegador antes de subirlas a Storage.
 *
 * Límites documentados:
 * - Peso máximo de entrada: 10 MB (evita bloquear el navegador al decodificar).
 * - Peso máximo de salida: 2 MB (coincide con file_size_limit del bucket event-covers).
 * - Dimensiones máximas: 1200x800 px manteniendo la relación de aspecto original.
 * - Formatos aceptados de entrada (validados por magic bytes, no por extensión):
 *   JPEG, PNG, WebP, GIF y AVIF.
 * - Formato de salida: WebP preferido (calidad 0.82), con fallback a JPEG/PNG si el
 *   navegador no soporta codificar WebP.
 */

export const MAX_INPUT_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_OUTPUT_COVER_BYTES = 2 * 1024 * 1024
export const MAX_COVER_WIDTH = 1200
export const MAX_COVER_HEIGHT = 800

export type SupportedOutputMime = 'image/webp' | 'image/jpeg' | 'image/png'
export type SupportedOutputExtension = 'webp' | 'jpg' | 'png'

export interface ProcessedCoverImage {
  blob: Blob
  mimeType: SupportedOutputMime
  extension: SupportedOutputExtension
  width: number
  height: number
  originalBytes: number
  compressedBytes: number
}

function matchesBytes(bytes: Uint8Array, offset: number, pattern: number[]): boolean {
  if (bytes.length < offset + pattern.length) return false
  return pattern.every((value, index) => bytes[offset + index] === value)
}

function matchesAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false
  }
  return true
}

// Inspecciona la cabecera binaria real del archivo para no confiar en la extensión.
export async function detectImageMimeFromMagicBytes(
  file: File,
): Promise<string | null> {
  const headerBuffer = await file.slice(0, 16).arrayBuffer()
  const bytes = new Uint8Array(headerBuffer)

  if (matchesBytes(bytes, 0, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg'
  }

  if (matchesBytes(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png'
  }

  if (matchesAscii(bytes, 0, 'GIF87a') || matchesAscii(bytes, 0, 'GIF89a')) {
    return 'image/gif'
  }

  if (matchesAscii(bytes, 0, 'RIFF') && matchesAscii(bytes, 8, 'WEBP')) {
    return 'image/webp'
  }

  if (
    matchesAscii(bytes, 4, 'ftyp') &&
    (matchesAscii(bytes, 8, 'avif') ||
      matchesAscii(bytes, 8, 'avis') ||
      matchesAscii(bytes, 8, 'mif1'))
  ) {
    return 'image/avif'
  }

  return null
}

type DecodedSource = {
  width: number
  height: number
  draw: (ctx: CanvasRenderingContext2D, targetWidth: number, targetHeight: number) => void
  release: () => void
}

async function decodeImageFile(file: File): Promise<DecodedSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, width, height) => {
          ctx.drawImage(bitmap, 0, 0, width, height)
        },
        release: () => bitmap.close(),
      }
    } catch {
      // Intenta con HTMLImageElement como respaldo en navegadores con soporte parcial.
    }
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('No se pudo decodificar la imagen seleccionada.'))
      element.src = objectUrl
    })

    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      draw: (ctx, width, height) => {
        ctx.drawImage(img, 0, 0, width, height)
      },
      release: () => URL.revokeObjectURL(objectUrl),
    }
  } catch (error) {
    URL.revokeObjectURL(objectUrl)
    throw error
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: SupportedOutputMime,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

function extensionForMime(mimeType: SupportedOutputMime): SupportedOutputExtension {
  switch (mimeType) {
    case 'image/webp':
      return 'webp'
    case 'image/jpeg':
      return 'jpg'
    case 'image/png':
      return 'png'
  }
}

function renderToCanvas(
  source: DecodedSource,
  maxWidth: number,
  maxHeight: number,
  fillBackground: boolean,
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const scale = Math.min(1, maxWidth / source.width, maxHeight / source.height)
  const width = Math.max(1, Math.round(source.width * scale))
  const height = Math.max(1, Math.round(source.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Tu navegador no pudo inicializar el lienzo para procesar la imagen.')
  }

  if (fillBackground) {
    ctx.fillStyle = '#20262c'
    ctx.fillRect(0, 0, width, height)
  }

  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  source.draw(ctx, width, height)

  return { canvas, width, height }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  return `${(kb / 1024).toFixed(2)} MB`
}

export function compressCoverImage(file: File) {
  return compressImage(file, MAX_COVER_WIDTH, MAX_COVER_HEIGHT, MAX_OUTPUT_COVER_BYTES)
}

export function compressAvatarImage(file: File) {
  return compressImage(file, 320, 320, 512 * 1024)
}

async function compressImage(file: File, maxWidth: number, maxHeight: number, maxOutputBytes: number): Promise<ProcessedCoverImage> {
  if (file.size <= 0) {
    throw new Error('El archivo seleccionado está vacío.')
  }

  if (file.size > MAX_INPUT_IMAGE_BYTES) {
    throw new Error(
      `La imagen supera el máximo permitido de ${formatBytes(MAX_INPUT_IMAGE_BYTES)}.`,
    )
  }

  const detectedMime = await detectImageMimeFromMagicBytes(file)
  if (!detectedMime) {
    throw new Error(
      'Formato no válido. Selecciona una imagen real JPG, PNG, WebP, GIF o AVIF.',
    )
  }

  const source = await decodeImageFile(file)

  try {
    if (source.width <= 0 || source.height <= 0) {
      throw new Error('La imagen no tiene dimensiones válidas.')
    }

    const attempts: Array<{
      maxW: number
      maxH: number
      mime: SupportedOutputMime
      quality?: number
      fillBg: boolean
    }> = [
      { maxW: MAX_COVER_WIDTH, maxH: MAX_COVER_HEIGHT, mime: 'image/webp', quality: 0.82, fillBg: false },
      { maxW: MAX_COVER_WIDTH, maxH: MAX_COVER_HEIGHT, mime: 'image/webp', quality: 0.68, fillBg: false },
      { maxW: 960, maxH: 640, mime: 'image/webp', quality: 0.6, fillBg: false },
      { maxW: MAX_COVER_WIDTH, maxH: MAX_COVER_HEIGHT, mime: 'image/jpeg', quality: 0.84, fillBg: true },
      { maxW: 960, maxH: 640, mime: 'image/jpeg', quality: 0.72, fillBg: true },
      { maxW: 960, maxH: 640, mime: 'image/png', fillBg: false },
    ]

    for (const attempt of attempts) {
      const { canvas, width, height } = renderToCanvas(
        source,
        Math.min(attempt.maxW, maxWidth),
        Math.min(attempt.maxH, maxHeight),
        attempt.fillBg,
      )
      const blob = await canvasToBlob(canvas, attempt.mime, attempt.quality)

      // Algunos navegadores ignoran image/webp y devuelven image/png; verificamos blob.type.
      if (!blob || blob.type !== attempt.mime) {
        continue
      }

      if (blob.size <= maxOutputBytes) {
        return {
          blob,
          mimeType: attempt.mime,
          extension: extensionForMime(attempt.mime),
          width,
          height,
          originalBytes: file.size,
          compressedBytes: blob.size,
        }
      }
    }

    throw new Error(
      `Incluso tras comprimir, la imagen supera ${formatBytes(maxOutputBytes)}. Prueba con otra imagen.`,
    )
  } finally {
    source.release()
  }
}
