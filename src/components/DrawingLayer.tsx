import { memo, useRef, useState, useSyncExternalStore } from 'react'
import { newStrokeId } from '../lib/boardId'
import { camadaCaptura, type Modo } from '../lib/desenho'
import { CANVAS_H, CANVAS_W } from '../lib/layout'
import { simplificarTraco } from '../lib/rdp'
import { tracosTocados } from '../lib/tracosHit'
import { ESPESSURA_PADRAO, type CorId, type Stroke } from '../shared/tracos'
import type { RealtimeBoardStore } from '../store/RealtimeBoardStore'
import { CORES_TRACO } from '../theme/tracos'
import styles from './DrawingLayer.module.css'

interface Props {
  store: RealtimeBoardStore
  modo: Modo
  cor: CorId
  /** Quem pode desenhar: a admin sempre; o aluno só quando a professora libera (o servidor confere de novo). */
  podeDesenhar: boolean
  /** Aluno: o traço vai para o rascunho (só local) e só é enviado quando ele confirma. A admin desenha direto. */
  rascunho: boolean
  /** Traços do rascunho do aluno (ainda não enviados). */
  draft: Stroke[]
  onRascunho: (s: Stroke) => void
  onApagarRascunho: (id: string) => void
  /** Meu código de autor: o aluno só apaga os traços dele. */
  meuAutor: string
  zoom: number
  /** Converte um ponto da tela em coordenadas do quadro (considera scroll e zoom). */
  toCanvas: (clientX: number, clientY: number) => { x: number; y: number }
}

const pontos = (pts: number[]): string => {
  let out = ''
  for (let i = 0; i < pts.length; i += 2) out += `${pts[i]},${pts[i + 1]} `
  return out
}

const StrokeView = memo(function StrokeView({ s, preview }: { s: Stroke; preview?: boolean }) {
  return (
    <polyline
      className={styles.traco}
      points={pontos(s.pts)}
      fill="none"
      stroke={CORES_TRACO[s.cor].hex}
      strokeWidth={s.w}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={preview ? 0.7 : 1}
      data-stroke={s.id}
    />
  )
})

/** Distância mínima (em coordenadas do quadro) entre dois pontos guardados enquanto se desenha. */
const PASSO_MIN = 0.8
/** Teto de pontos brutos de um traço em andamento (a simplificação reduz depois). */
const MAX_BRUTOS = 20_000
/** Intervalo mínimo entre contas de prévia (o envio em si é limitado a ~200 ms pelo store). */
const PREVIA_MS = 150

/**
 * Camada de desenho: os traços da caneta, dentro do quadro (coordenadas do quadro, então acompanha zoom e scroll
 * como os post-its). No modo mover ela NÃO captura o ponteiro. Na caneta e no apagador (só admin) um retângulo
 * transparente captura Pointer Events (mouse, caneta e toque) e desliga a rolagem do navegador sobre o quadro.
 * Alunos só veem os traços.
 */
export const DrawingLayer = memo(function DrawingLayer({ store, modo, cor, podeDesenhar, rascunho, draft, onRascunho, onApagarRascunho, meuAutor, zoom, toCanvas }: Props) {
  const drawing = useSyncExternalStore(store.subscribeDrawing, store.getDrawing)
  const captura = camadaCaptura(modo, podeDesenhar)
  const [atual, setAtual] = useState<number[] | null>(null)
  const ativo = useRef<{ id: number; pts: number[]; ultimaPrevia: number; strokeId: string } | null>(null)

  const descartar = (cancelaPrevia: boolean) => {
    ativo.current = null
    setAtual(null)
    if (cancelaPrevia) store.cancelStrokePreview()
  }

  const apagar = (x: number, y: number) => {
    // tolerância de ~10 px na tela, convertida para o quadro
    const tol = Math.max(6, 10 / zoom)
    if (rascunho) {
      // aluno: apaga o rascunho e os traços que ELE já enviou (os dos outros não)
      for (const id of tracosTocados(draft, x, y, tol)) onApagarRascunho(id)
      const meus = store.getDrawing().strokes.filter((st) => meuAutor !== '' && st.autor === meuAutor)
      for (const id of tracosTocados(meus, x, y, tol)) store.removeStroke(id)
      return
    }
    for (const id of tracosTocados(store.getDrawing().strokes, x, y, tol)) store.removeStroke(id)
  }

  const onDown = (e: React.PointerEvent<SVGRectElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (ativo.current) {
      // um segundo dedo (pinça): a caneta para de riscar para não atrapalhar o zoom
      descartar(true)
      return
    }
    e.preventDefault()
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {
      // sem captura: segue assim mesmo
    }
    const p = toCanvas(e.clientX, e.clientY)
    if (modo === 'apagador') {
      ativo.current = { id: e.pointerId, pts: [], ultimaPrevia: 0, strokeId: '' }
      apagar(p.x, p.y)
      return
    }
    ativo.current = { id: e.pointerId, pts: [p.x, p.y], ultimaPrevia: 0, strokeId: newStrokeId() }
    setAtual([p.x, p.y])
  }

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const a = ativo.current
    if (!a || e.pointerId !== a.id) return
    const nativos = e.nativeEvent.getCoalescedEvents?.() ?? []
    const eventos = nativos.length > 0 ? nativos : [e.nativeEvent]
    if (modo === 'apagador') {
      for (const ev of eventos) {
        const p = toCanvas(ev.clientX, ev.clientY)
        apagar(p.x, p.y)
      }
      return
    }
    let mudou = false
    for (const ev of eventos) {
      if (a.pts.length >= MAX_BRUTOS) break
      const p = toCanvas(ev.clientX, ev.clientY)
      const n = a.pts.length
      if (Math.hypot(p.x - a.pts[n - 2], p.y - a.pts[n - 1]) >= PASSO_MIN) {
        a.pts.push(p.x, p.y)
        mudou = true
      }
    }
    if (!mudou) return
    setAtual(a.pts.slice())
    // prévia ao vivo para os alunos (só memória no servidor; o envio é limitado pelo store)
    const agora = performance.now()
    // prévia ao vivo só da professora; o aluno desenha em rascunho, sem mandar nada pela rede
    if (!rascunho && agora - a.ultimaPrevia >= PREVIA_MS) {
      a.ultimaPrevia = agora
      store.previewStroke({ id: a.strokeId, cor, w: ESPESSURA_PADRAO, pts: simplificarTraco(a.pts) })
    }
  }

  const onUp = (e: React.PointerEvent<SVGRectElement>) => {
    const a = ativo.current
    if (!a || e.pointerId !== a.id) return
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId)
    } catch {
      // já solto
    }
    if (modo === 'caneta' && a.pts.length >= 2) {
      // só ao soltar: o traço completo, já simplificado, vai numa única mensagem
      const pts = simplificarTraco(a.pts)
      if (pts.length >= 4) {
        const traco = { id: a.strokeId, cor, w: ESPESSURA_PADRAO, pts }
        if (rascunho) onRascunho(traco)
        else store.addStroke(traco)
      }
    }
    descartar(false)
  }

  return (
    <svg
      className={styles.layer}
      width={CANVAS_W}
      height={CANVAS_H}
      viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
      style={{ pointerEvents: captura ? 'auto' : 'none', touchAction: captura ? 'none' : undefined }}
      aria-hidden="true"
      data-modo={modo}
    >
      {drawing.strokes.map((s) => (
        <StrokeView key={s.id} s={s} />
      ))}
      {draft.map((s) => (
        <StrokeView key={`rascunho-${s.id}`} s={s} preview />
      ))}
      {Object.entries(drawing.previews).map(([cid, s]) => (
        <StrokeView key={`previa-${cid}`} s={s} preview />
      ))}
      {atual && atual.length >= 2 && (
        <StrokeView s={{ id: 'atual', cor, w: ESPESSURA_PADRAO, pts: atual.length === 2 ? [...atual, ...atual] : atual }} />
      )}
      {captura && (
        <rect
          className={styles.captura}
          width={CANVAS_W}
          height={CANVAS_H}
          fill="transparent"
          style={{ pointerEvents: 'all', touchAction: 'none', cursor: 'crosshair' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
      )}
    </svg>
  )
})
