import type { BoardState, Instance } from '../types'

/**
 * Regras de movimento da interface (animar mudanças, nunca o arrasto).
 * As durações em CSS (src/styles/global.css: --dur-rapida, --dur-media, --dur-lenta) precisam combinar com as daqui,
 * que são usadas para saber quando remover um elemento que está saindo.
 */
export const ENTRADA_MS = 260
export const SAIDA_MS = 160
/** Se mais cartões que isto somem de uma vez (limpar quadro, abrir outro quadro), não há animação de saída individual. */
export const MAX_SAINDO = 40

/** Cartões que apareceram agora: ids que a tela ainda não tinha visto. */
export function cartoesNovos(vistos: ReadonlySet<string>, estado: BoardState): string[] {
  return Object.keys(estado).filter((id) => !vistos.has(id))
}

/** Cartões que sumiram entre dois estados (para animar a saída). Em remoções em massa, não anima. */
export function cartoesQueSairam(anterior: BoardState, atual: BoardState, limite = MAX_SAINDO): Instance[] {
  const saiu = Object.values(anterior).filter((i) => !(i.instanceId in atual))
  return saiu.length > limite ? [] : saiu
}

/**
 * Ordem de empilhamento (1 = embaixo): a ordem dos cartões no estado, igual para todos. A tela renderiza os cartões
 * numa ordem FIXA (por id) e usa isto como z-index, então mudar quem está por cima nunca move elementos no DOM
 * (mover elementos cancelaria as transições e as animações de entrada).
 */
export function ordemDeEmpilhamento(estado: BoardState): Map<string, number> {
  return new Map(Object.keys(estado).map((id, i) => [id, i + 1]))
}

/** Cartões numa ordem estável (por id), independente de quem está por cima. */
export const emOrdemFixa = (lista: Instance[]): Instance[] => [...lista].sort((a, b) => (a.instanceId < b.instanceId ? -1 : a.instanceId > b.instanceId ? 1 : 0))
