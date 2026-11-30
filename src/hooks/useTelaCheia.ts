import { useCallback, useEffect, useState } from 'react'
import { alternarTelaCheia, emTelaCheia, telaCheiaSuportada } from '../lib/telaCheia'

/** Estado da tela cheia (acompanha também quando a pessoa sai com Esc) e o botão que alterna. */
export function useTelaCheia() {
  const [ativa, setAtiva] = useState(() => emTelaCheia())
  useEffect(() => {
    const sync = () => setAtiva(emTelaCheia())
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [])
  const alternar = useCallback(async () => setAtiva(await alternarTelaCheia()), [])
  return { suportada: telaCheiaSuportada(), ativa, alternar }
}
