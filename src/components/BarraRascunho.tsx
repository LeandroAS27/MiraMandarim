import styles from './BarraSelecao.module.css'

interface Props {
  /** Traços no rascunho (ainda só do aluno). */
  quantidade: number
  /** Traços que o aluno já enviou (contam no limite). */
  enviados: number
  limite: number
  aviso: string | null
  /** Sobe a barra para não ficar por cima da barra de seleção. */
  acima: boolean
  onEnviar: () => void
  onDescartar: () => void
}

/**
 * Rascunho do aluno: o que ele desenha fica só na tela dele (mais claro) até ele confirmar com "Enviar";
 * aí todos os traços vão para todo mundo numa mensagem só.
 */
export function BarraRascunho({ quantidade, enviados, limite, aviso, acima, onEnviar, onDescartar }: Props) {
  return (
    <div className={`${styles.barra} ${acima ? styles.acima : ''}`} role="toolbar" aria-label="Rascunho do desenho">
      <span className={styles.conta}>
        {quantidade === 0 ? 'Rascunho vazio' : quantidade === 1 ? 'Rascunho: 1 traço' : `Rascunho: ${quantidade} traços`}
        <small className={styles.pequeno}> · enviados {enviados}/{limite}</small>
      </span>
      <button type="button" onClick={onEnviar} disabled={quantidade === 0} title="Mostra o desenho para todos">
        Enviar
      </button>
      <button type="button" className={styles.perigo} onClick={onDescartar} title="Apaga o rascunho (o que já foi enviado fica)">
        Descartar
      </button>
      {aviso && (
        <span className={styles.aviso} role="alert">
          {aviso}
        </span>
      )}
    </div>
  )
}
