import type { ModoPinyin } from '../lib/pinyin'
import type { Instance, Palavra } from '../types'
import { StickyNote } from './StickyNote'
import styles from './Draggable.module.css'

/** Cartão que acabou de ser removido: fica um instante no lugar, sumindo com um fade (não recebe cliques). */
export function CartaoSaindo({ instance, palavra, pinyin }: { instance: Instance; palavra: Palavra; pinyin: ModoPinyin }) {
  return (
    <div className={styles.saindoCartao} style={{ left: instance.pos.x, top: instance.pos.y }} aria-hidden="true">
      <StickyNote palavra={palavra} pinyin={pinyin} showTraducao={false} />
    </div>
  )
}
