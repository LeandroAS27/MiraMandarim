import type { Stroke } from '../shared/tracos'

/** Tamanho aproximado (caracteres) de um traço no JSON da mensagem. */
export const tamanhoDoTraco = (s: Stroke): number => JSON.stringify(s).length

/**
 * Divide o rascunho do aluno em mensagens que cabem no limite do servidor (64 000 caracteres por mensagem),
 * deixando uma folga. Em geral o rascunho todo cabe numa mensagem só.
 */
export function dividirEnvio(strokes: Stroke[], maxCaracteres = 48_000): Stroke[][] {
  const grupos: Stroke[][] = []
  let atual: Stroke[] = []
  let tamanho = 0
  for (const s of strokes) {
    const t = tamanhoDoTraco(s)
    if (atual.length > 0 && tamanho + t > maxCaracteres) {
      grupos.push(atual)
      atual = []
      tamanho = 0
    }
    atual.push(s)
    tamanho += t
  }
  if (atual.length > 0) grupos.push(atual)
  return grupos
}
