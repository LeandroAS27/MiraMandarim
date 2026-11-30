import { memo } from 'react'
import { useDraggable } from '@dnd-kit/core'
import type { ModoPinyin } from '../lib/pinyin'
import type { Palavra } from '../types'
import { StickyNote } from './StickyNote'
import styles from './Tray.module.css'

import type { HskFilter } from '../lib/palavrasView'

export type { HskFilter }

const HSK_OPTIONS: { value: HskFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 1, label: 'HSK 1' },
  { value: 2, label: 'HSK 2' },
  { value: 3, label: 'HSK 3' },
  { value: 'extras', label: 'Extras' },
]

interface ItemProps {
  palavra: Palavra
  pinyin: ModoPinyin
  showTraducao: boolean
}

/** Palavra do banco: arrastar para o quadro cria uma cópia; ela continua aqui. */
const TrayItem = memo(function TrayItem({ palavra, pinyin, showTraducao }: ItemProps) {
  const { setNodeRef, attributes, listeners } = useDraggable({
    id: `bank:${palavra.id}`,
    data: { kind: 'bank', palavraId: palavra.id },
  })
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} style={{ touchAction: 'manipulation' }}>
      <StickyNote palavra={palavra} variant="tray" pinyin={pinyin} showTraducao={showTraducao} />
    </div>
  )
})

interface Props {
  trayRef: React.Ref<HTMLElement>
  open: boolean
  items: Palavra[]
  total: number
  query: string
  onQuery: (q: string) => void
  hsk: HskFilter
  onHsk: (h: HskFilter) => void
  pinyin: ModoPinyin
  showTraducao: boolean
}

/** Banco de palavras: todas as palavras, para puxar quantas cópias quiser. */
export function Tray({ trayRef, open, items, total, query, onQuery, hsk, onHsk, pinyin, showTraducao }: Props) {
  return (
    <aside ref={trayRef} className={`${styles.tray} ${open ? '' : styles.closed}`} aria-label="Banco de palavras">
      <div className={styles.head}>
        <input
          type="search"
          className={styles.search}
          placeholder="Buscar palavra"
          title="Busque por hanzi, pinyin (com ou sem tom) ou tradução"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
        <div className={styles.filter} role="group" aria-label="Filtrar por nível HSK ou palavras extras">
          {HSK_OPTIONS.map((o) => (
            <button key={String(o.value)} type="button" aria-pressed={hsk === o.value} onClick={() => onHsk(o.value)}>
              {o.label}
            </button>
          ))}
        </div>
        <span className={styles.count}>
          {items.length === total ? `${total} palavras` : `${items.length} de ${total} palavras`}
          {' · arraste para copiar'}
        </span>
      </div>
      <div className={styles.list}>
        {items.map((p) => (
          <TrayItem key={p.id} palavra={p} pinyin={pinyin} showTraducao={showTraducao} />
        ))}
        {items.length === 0 && <p className={styles.empty}>Nenhuma palavra encontrada.</p>}
      </div>
    </aside>
  )
}
