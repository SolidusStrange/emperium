import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import { detectImageMimeFromMagicBytes, MAX_INPUT_IMAGE_BYTES } from '../lib/imageProcessing'

const clamp = (value: number) => Math.min(1, Math.max(0, value))


export default function AvatarCropDialog({ file, onClose, onSave, wide = false }: {
  file: File
  wide?: boolean
  onClose: () => void
  onSave: (cropped: File) => Promise<void>
}) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ id: number; startX: number; startY: number; x: number; y: number }>(null)
  const [src, setSrc] = useState('')
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const [position, setPosition] = useState({ x: .5, y: .5 })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    dialog.current?.showModal()
    let active = true
    let url: string | undefined
    async function load() {
      if (!file.size || file.size > MAX_INPUT_IMAGE_BYTES || !await detectImageMimeFromMagicBytes(file)) {
        throw new Error('Elige una imagen JPG, PNG, WebP, GIF o AVIF de hasta 10 MB.')
      }
      if (!active) return
      url = URL.createObjectURL(file)
      setSrc(url)
    }
    void load().catch((failure: Error) => { if (active) setError(failure.message) })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [file])

  const ratio = wide ? 3 : 1
  const cropWidth = Math.min(dimensions.width, dimensions.height * ratio) / zoom
  const cropHeight = cropWidth / ratio
  const remainingX = dimensions.width - cropWidth
  const remainingY = dimensions.height - cropHeight
  const x = remainingX * position.x
  const y = remainingY * position.y

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!cropWidth || saving || !event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, ...position }
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current
    if (!origin || origin.id !== event.pointerId || !cropWidth) return
    const scale = cropWidth / event.currentTarget.getBoundingClientRect().width
    setPosition({
      x: remainingX ? clamp(origin.x - (event.clientX - origin.startX) * scale / remainingX) : .5,
      y: remainingY ? clamp(origin.y - (event.clientY - origin.startY) * scale / remainingY) : .5,
    })
  }

  async function save() {
    if (!cropWidth || !image.current || saving) return
    setSaving(true)
    setError('')
    try {
      const canvas = document.createElement('canvas')
      canvas.width = wide ? 720 : 320
      canvas.height = canvas.width / ratio
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Tu navegador no pudo recortar la imagen.')
      context.imageSmoothingQuality = 'high'
      context.drawImage(image.current, x, y, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, wide ? 'image/webp' : 'image/png', .9))
      if (!blob || (wide && blob.type !== 'image/webp')) throw new Error('No se pudo preparar el recorte.')
      await onSave(new File([blob], wide ? 'contador.webp' : 'avatar.png', { type: blob.type }))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar el avatar.')
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className="avatar-crop" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose() }}>
      <h2 id={titleId}>{wide ? 'Ajustar imagen' : 'Ajustar avatar'}</h2>
      <p>{wide ? 'Arrastra la imagen o usa los controles para ajustar el encuadre.'
        : 'Arrastra la imagen para encuadrarla. El círculo muestra cómo se verá.'}</p>
      <div className={wide ? 'avatar-crop__viewport is-wide' : 'avatar-crop__viewport'} onPointerDown={startDrag} onPointerMove={moveDrag}
        onLostPointerCapture={() => { drag.current = null }}>
        {src && <img ref={image} src={src} alt="" draggable={false}
          onLoad={(event) => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
          onError={() => setError('No se pudo abrir la imagen seleccionada.')}
          style={cropWidth ? {
            width: dimensions.width / cropWidth * 100 + '%', height: dimensions.height / cropHeight * 100 + '%',
            left: -x / cropWidth * 100 + '%', top: -y / cropHeight * 100 + '%',
          } : { visibility: 'hidden' }} />}
      </div>
      <div className="avatar-crop__controls">
        <label>Zoom <input type="range" min="1" max="4" step=".05" value={zoom} disabled={!cropWidth || saving}
          onChange={(event) => setZoom(event.target.valueAsNumber)} /></label>
        <label>Horizontal <input type="range" min="0" max="1" step=".01" value={position.x} disabled={!remainingX || saving}
          onChange={(event) => setPosition({ ...position, x: event.target.valueAsNumber })} /></label>
        <label>Vertical <input type="range" min="0" max="1" step=".01" value={position.y} disabled={!remainingY || saving}
          onChange={(event) => setPosition({ ...position, y: event.target.valueAsNumber })} /></label>
      </div>
      {error && <p role="alert" className="avatar-crop__error">{error}</p>}
      <div className="avatar-crop__actions">
        <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>Cancelar</button>
        <button type="button" className="primary-button" disabled={!cropWidth || saving} onClick={() => void save()}>
          {saving ? 'Guardando…' : wide ? 'Usar imagen' : 'Guardar avatar'}
        </button>
      </div>
    </dialog>
  )
}
