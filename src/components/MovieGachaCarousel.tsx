import { useEffect, useEffectEvent, useRef } from 'react'
import { Film } from 'lucide-react'
import cardBack from '../assets/movie-gacha-back.webp'
import type { MovieGachaCardDetails } from '../services/movieGachaService'
import './MovieGachaCarousel.css'

const revolution = 2 * Math.PI

function positionCards(stage: HTMLElement, count: number, angle: number) {
  const radius = Math.min(stage.clientWidth * .36, 240)
  for (let index = 0; index < count; index++) {
    const card = stage.children[index] as HTMLElement
    const theta = index * revolution / count + angle
    const depth = (1 + Math.cos(theta)) / 2
    const x = Math.sin(theta) * radius
    const y = (1 - depth) * -24
    const scale = .68 + .32 * depth
    const tilt = Math.sin(theta) * 55
    card.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale}) perspective(700px) rotateY(${tilt}deg)`
    card.style.zIndex = String(Math.round(depth * 100))
    card.style.setProperty('--gacha-opacity', String(.56 + .44 * depth))
  }
}

export default function MovieGachaCarousel({ count, selectedIndex, movie, spinning, onReveal }: {
  count: number
  selectedIndex: number | null
  movie: MovieGachaCardDetails | null
  spinning: boolean
  onReveal: () => void
}) {
  const stageRef = useRef<HTMLDivElement>(null)
  const angle = useRef(0)
  const selection = useEffectEvent(() => selectedIndex)
  const reveal = useEffectEvent(onReveal)

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || spinning) return
    angle.current = -(selectedIndex ?? 0) * revolution / count
    function render() { if (stage) positionCards(stage, count, angle.current) }
    render()
    const observer = new ResizeObserver(render)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [spinning, selectedIndex, count])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !spinning) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let last = performance.now()
    const start = last
    let braking: { since: number; from: number; to: number } | undefined

    function spin(now: number) {
      const index = selection()
      if (index !== null && reduced.matches) { reveal(); return }
      if (!stage) return
      if (!braking && index !== null && now - start >= 650) {
        const target = -index * revolution / count
        const turn = Math.ceil((angle.current - target + Math.PI) / revolution)
        braking = { since: now, from: angle.current, to: target + turn * revolution }
      }
      if (braking) {
        const progress = Math.min((now - braking.since) / 1550, 1)
        angle.current = braking.from + (braking.to - braking.from) * (1 - (1 - progress) ** 2.6)
        positionCards(stage, count, angle.current)
        if (progress === 1) { reveal(); return }
      } else if (!reduced.matches) {
        angle.current += Math.min(now - last, 40) * .006
        positionCards(stage, count, angle.current)
      }
      last = now
      frame = requestAnimationFrame(spin)
    }

    frame = requestAnimationFrame(spin)
    return () => cancelAnimationFrame(frame)
  }, [spinning, count])

  return <div ref={stageRef} className="movie-gacha-carousel" data-revealed={!spinning && selectedIndex !== null}
    aria-hidden="true">
    {Array.from({ length: count }, (_, index) => {
      const selected = index === selectedIndex && movie
      return <div key={index} className="movie-gacha-card" data-picked={Boolean(selected)} data-flipped={Boolean(selected && !spinning)}>
        <div className="movie-gacha-card__flip">
          <div className="movie-gacha-card__back"><img src={cardBack} alt="" /></div>
          {selected && <div className="movie-gacha-card__front">
            <Film className="movie-gacha-card__placeholder" size={44} />
            {movie.coverUrl && <img key={movie.coverUrl} className="movie-gacha-card__cover" src={movie.coverUrl} alt=""
              onError={(event) => { event.currentTarget.hidden = true }} />}
            <div className="movie-gacha-card__text">
              <strong>{movie.title}</strong>
              {movie.description && <p>{movie.description}</p>}
            </div>
          </div>}
        </div>
      </div>
    })}
  </div>
}
