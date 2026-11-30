import { describe, expect, it } from 'vitest'
import type { Stroke } from '../shared/tracos'
import { dividirEnvio, tamanhoDoTraco } from './tracosEnvio'

const traco = (id: string, pontos: number): Stroke => ({ id, cor: 'azul', w: 4, pts: Array.from({ length: pontos * 2 }, (_, i) => i % 900) })

describe('envio do rascunho', () => {
  it('um rascunho normal cabe numa mensagem só', () => {
    const rascunho = Array.from({ length: 45 }, (_, i) => traco(`s-id${String(i).padStart(5, '0')}`, 30))
    expect(dividirEnvio(rascunho)).toHaveLength(1)
  })

  it('um rascunho enorme é dividido em mensagens abaixo do limite, sem perder nem repetir traço', () => {
    const rascunho = Array.from({ length: 100 }, (_, i) => traco(`s-id${String(i).padStart(5, '0')}`, 400))
    const grupos = dividirEnvio(rascunho)
    expect(grupos.length).toBeGreaterThan(1)
    for (const g of grupos) expect(g.reduce((n, s) => n + tamanhoDoTraco(s), 0)).toBeLessThanOrEqual(48_000)
    expect(grupos.flat().map((s) => s.id)).toEqual(rascunho.map((s) => s.id))
  })

  it('um traço sozinho maior que o limite ainda sai (numa mensagem só dele); lista vazia não gera mensagem', () => {
    expect(dividirEnvio([traco('s-id00001', 400)], 100)).toHaveLength(1)
    expect(dividirEnvio([])).toEqual([])
  })
})
