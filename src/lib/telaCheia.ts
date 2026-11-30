/** Partes do Document que o Safari antigo (iPad) expõe com prefixo. */
type Doc = Document & {
  webkitFullscreenElement?: Element | null
  webkitFullscreenEnabled?: boolean
  webkitExitFullscreen?: () => Promise<void> | void
}
type Alvo = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }

/**
 * O navegador deixa esta página entrar em tela cheia? Computadores, Android e iPad: sim.
 * iPhone (Safari): não (a saída lá é "Adicionar à Tela de Início", que abre o app sem a barra do navegador).
 */
export function telaCheiaSuportada(doc: Doc = document): boolean {
  return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled)
}

export function emTelaCheia(doc: Doc = document): boolean {
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement)
}

/**
 * Entra ou sai da tela cheia. Devolve o estado depois da tentativa (o navegador pode recusar).
 * Esc já sai da tela cheia por conta do próprio navegador.
 */
export async function alternarTelaCheia(doc: Doc = document, alvo: Alvo = doc.documentElement): Promise<boolean> {
  try {
    if (emTelaCheia(doc)) {
      if (doc.exitFullscreen) await doc.exitFullscreen()
      else await doc.webkitExitFullscreen?.()
    } else if (alvo.requestFullscreen) {
      await alvo.requestFullscreen()
    } else {
      await alvo.webkitRequestFullscreen?.()
    }
  } catch {
    // recusado (ex.: pedido fora de um clique): fica como estava
  }
  return emTelaCheia(doc)
}
