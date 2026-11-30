import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { BoardState } from '../types'
import { MAX_SAINDO, cartoesNovos, cartoesQueSairam, emOrdemFixa, ordemDeEmpilhamento } from './movimento'

const c = (id: string, x = 0) => ({ instanceId: id, palavraId: 'p001', pos: { x, y: 0 } })
const estado = (...ids: string[]): BoardState => Object.fromEntries(ids.map((id) => [id, c(id)]))

describe('cartões novos e que saíram (para animar)', () => {
  it('novos: só o que a tela ainda não tinha visto', () => {
    expect(cartoesNovos(new Set(['a', 'b']), estado('a', 'b', 'c', 'd'))).toEqual(['c', 'd'])
    expect(cartoesNovos(new Set(['a']), estado('a'))).toEqual([])
  })

  it('saíram: o que estava antes e não está mais', () => {
    expect(cartoesQueSairam(estado('a', 'b', 'c'), estado('a', 'c')).map((i) => i.instanceId)).toEqual(['b'])
    expect(cartoesQueSairam(estado('a'), estado('a', 'b'))).toEqual([])
  })

  it('remoção em massa (limpar quadro, abrir outro quadro) não anima cada cartão', () => {
    const muitos = estado(...Array.from({ length: MAX_SAINDO + 1 }, (_, i) => `i${i}`))
    expect(cartoesQueSairam(muitos, {})).toEqual([])
    expect(cartoesQueSairam(estado('a', 'b'), {})).toHaveLength(2)
  })
})

describe('empilhamento sem mexer no DOM', () => {
  it('a ordem do estado vira o z-index (último = por cima)', () => {
    const z = ordemDeEmpilhamento(estado('a', 'b', 'c'))
    expect([z.get('a'), z.get('b'), z.get('c')]).toEqual([1, 2, 3])
  })

  it('mover um cartão para cima muda o z-index dele, mas a ordem de renderização (por id) continua a mesma', () => {
    const antes = estado('a', 'b', 'c')
    const depois: BoardState = { b: antes.b, c: antes.c, a: antes.a } // "a" foi para o fim da lista (por cima)
    expect(emOrdemFixa(Object.values(antes)).map((i) => i.instanceId)).toEqual(['a', 'b', 'c'])
    expect(emOrdemFixa(Object.values(depois)).map((i) => i.instanceId)).toEqual(['a', 'b', 'c'])
    expect(ordemDeEmpilhamento(depois).get('a')).toBe(3)
  })
})

describe('movimento: acessibilidade e padrões', () => {
  const css = readFileSync('src/styles/global.css', 'utf8')

  it('o app inteiro respeita "reduzir movimento" do sistema', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/)
    expect(css).toMatch(/animation-duration:\s*0\.01ms\s*!important/)
    expect(css).toMatch(/transition-duration:\s*0\.01ms\s*!important/)
  })

  it('há um conjunto único de durações e curva', () => {
    for (const t of ['--dur-rapida', '--dur-media', '--dur-lenta', '--ease-out']) expect(css, t).toContain(t + ':')
  })
})
