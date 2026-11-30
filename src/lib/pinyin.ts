/**
 * Como o pinyin aparece nos cartões (escolha de cada pessoa, só na própria tela):
 *  - sempre: sempre visível;
 *  - hover: aparece embaixo do caractere, com uma animação, só ao passar o mouse (no toque, com um toque rápido no cartão);
 *  - oculto: escondido.
 */
export type ModoPinyin = 'sempre' | 'hover' | 'oculto'

export const MODOS_PINYIN: { id: ModoPinyin; label: string; descricao: string }[] = [
  { id: 'sempre', label: 'Sempre visível', descricao: 'O pinyin fica embaixo do caractere' },
  { id: 'hover', label: 'Só ao passar o mouse', descricao: 'No toque, um toque rápido no cartão' },
  { id: 'oculto', label: 'Escondido', descricao: 'Só o caractere' },
]

export const isModoPinyin = (v: unknown): v is ModoPinyin => v === 'sempre' || v === 'hover' || v === 'oculto'
