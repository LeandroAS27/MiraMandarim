import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { alternarTelaCheia, emTelaCheia, telaCheiaSuportada } from '../lib/telaCheia'
import { MODOS_PINYIN, isModoPinyin } from '../lib/pinyin'
import { DEFAULT_PREFS, PREFS_KEY, loadPrefs, savePrefs } from '../store/preferences'
import type { Palavra } from '../types'
import { StickyNote } from './StickyNote'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const palavra: Palavra = { id: 'p001', hanzi: '爱', pinyin: 'ài', traducao: 'amar', hsk: 1, classe: 'verbo' }

const montados: { root: Root; div: HTMLElement }[] = []
function render(el: React.ReactElement) {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  act(() => root.render(el))
  montados.push({ root, div })
  return div
}
afterEach(() => {
  for (const { root, div } of montados.splice(0)) {
    act(() => root.unmount())
    div.remove()
  }
})

describe('pinyin nos cartões: sempre, só ao passar o mouse, ou escondido', () => {
  const pinyinEl = (div: HTMLElement) => Array.from(div.querySelectorAll('span')).find((s) => s.textContent === 'ài')

  it('sempre: o pinyin aparece e não tem a classe de "só no hover"', () => {
    const div = render(<StickyNote palavra={palavra} pinyin="sempre" showTraducao />)
    expect(pinyinEl(div)).toBeDefined()
    expect(pinyinEl(div)?.className).not.toMatch(/pinyinHover/)
  })

  it('hover: o pinyin está no cartão (o espaço fica reservado) com a classe que o revela ao passar o mouse', () => {
    const div = render(<StickyNote palavra={palavra} pinyin="hover" showTraducao />)
    expect(pinyinEl(div)).toBeDefined()
    expect(pinyinEl(div)?.className).toMatch(/pinyinHover/)
  })

  it('oculto: o pinyin não é desenhado', () => {
    const div = render(<StickyNote palavra={palavra} pinyin="oculto" showTraducao />)
    expect(pinyinEl(div)).toBeUndefined()
  })

  it('no toque, um toque rápido revela o pinyin (modo hover), mesmo com a tradução desligada', () => {
    const div = render(<StickyNote palavra={palavra} pinyin="hover" showTraducao={false} />)
    const nota = div.firstElementChild as HTMLElement
    expect(nota.className).not.toMatch(/show/)
    const ev = (tipo: string) => Object.assign(new MouseEvent(tipo, { bubbles: true, clientX: 5, clientY: 5 }), { pointerType: 'touch', pointerId: 1 })
    act(() => {
      nota.dispatchEvent(ev('pointerdown'))
      nota.dispatchEvent(ev('pointerup'))
    })
    expect(nota.className).toMatch(/show/)
  })

  it('no toque, com pinyin sempre visível e tradução desligada, o toque não faz nada (nada a revelar)', () => {
    const div = render(<StickyNote palavra={palavra} pinyin="sempre" showTraducao={false} />)
    const nota = div.firstElementChild as HTMLElement
    const ev = (tipo: string) => Object.assign(new MouseEvent(tipo, { bubbles: true, clientX: 5, clientY: 5 }), { pointerType: 'touch', pointerId: 1 })
    act(() => {
      nota.dispatchEvent(ev('pointerdown'))
      nota.dispatchEvent(ev('pointerup'))
    })
    expect(nota.className).not.toMatch(/show/)
  })

  it('há três modos, e só eles são válidos', () => {
    expect(MODOS_PINYIN.map((m) => m.id)).toEqual(['sempre', 'hover', 'oculto'])
    expect(isModoPinyin('hover')).toBe(true)
    expect(isModoPinyin('talvez')).toBe(false)
  })
})

describe('preferência de pinyin (só da própria tela)', () => {
  beforeEach(() => localStorage.clear())

  it('o padrão é sempre visível', () => {
    expect(DEFAULT_PREFS.pinyin).toBe('sempre')
  })

  it('salva e carrega o modo escolhido', () => {
    savePrefs({ ...DEFAULT_PREFS, pinyin: 'hover' })
    expect(loadPrefs().pinyin).toBe('hover')
  })

  it('a preferência antiga (ligado/desligado) vira sempre/escondido, e valor inválido cai no padrão', () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ showPinyin: true }))
    expect(loadPrefs().pinyin).toBe('sempre')
    localStorage.setItem(PREFS_KEY, JSON.stringify({ showPinyin: false }))
    expect(loadPrefs().pinyin).toBe('oculto')
    localStorage.setItem(PREFS_KEY, JSON.stringify({ pinyin: 'xyz' }))
    expect(loadPrefs().pinyin).toBe('sempre')
  })
})

describe('tela cheia', () => {
  const doc = (over: Record<string, unknown> = {}) => {
    const d: Record<string, unknown> = {
      fullscreenEnabled: true,
      fullscreenElement: null,
      documentElement: {} as HTMLElement,
      exitFullscreen: vi.fn(async () => void (d.fullscreenElement = null)),
      ...over,
    }
    ;(d.documentElement as Record<string, unknown>).requestFullscreen = vi.fn(async () => void (d.fullscreenElement = d.documentElement))
    return d as unknown as Document
  }

  it('detecta se o aparelho permite (iPhone não permite)', () => {
    expect(telaCheiaSuportada(doc())).toBe(true)
    expect(telaCheiaSuportada(doc({ fullscreenEnabled: false }))).toBe(false)
    expect(telaCheiaSuportada(doc({ fullscreenEnabled: undefined, webkitFullscreenEnabled: true }))).toBe(true) // Safari do iPad antigo
  })

  it('entra e sai da tela cheia', async () => {
    const d = doc()
    expect(emTelaCheia(d)).toBe(false)
    expect(await alternarTelaCheia(d)).toBe(true)
    expect((d.documentElement as unknown as { requestFullscreen: () => void }).requestFullscreen).toHaveBeenCalledTimes(1)
    expect(await alternarTelaCheia(d)).toBe(false)
    expect((d as unknown as { exitFullscreen: () => void }).exitFullscreen).toHaveBeenCalledTimes(1)
  })

  it('se o navegador recusar, não quebra e continua como estava', async () => {
    const d = doc()
    ;(d.documentElement as unknown as { requestFullscreen: () => Promise<void> }).requestFullscreen = vi.fn(async () => {
      throw new Error('negado')
    })
    expect(await alternarTelaCheia(d)).toBe(false)
  })

  it('usa a versão com prefixo do Safari quando não há a padrão', async () => {
    const d = doc({ fullscreenEnabled: undefined, webkitFullscreenEnabled: true })
    ;(d.documentElement as unknown as Record<string, unknown>).requestFullscreen = undefined
    const pedido = vi.fn(async () => void ((d as unknown as Record<string, unknown>).webkitFullscreenElement = d.documentElement))
    ;(d.documentElement as unknown as Record<string, unknown>).webkitRequestFullscreen = pedido
    expect(await alternarTelaCheia(d)).toBe(true)
    expect(pedido).toHaveBeenCalledTimes(1)
  })
})
