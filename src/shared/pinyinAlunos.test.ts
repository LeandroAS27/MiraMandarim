import { describe, expect, it } from 'vitest'
import { pinyinEfetivo } from '../lib/pinyin'
import { parseClientMessage, parseServerMessage, canSend } from './protocol'
import { handleMessage, snapshotFor, type RoomData } from './room'

const CID = 'cliente-abc123'
const ok = () => true
const sala = (over: Partial<RoomData> = {}): RoomData => ({ state: {}, strokes: [], alunosDesenham: false, ...over })

describe('pinyin dos alunos: a professora define para a sala toda', () => {
  it('padrão: sempre visível', () => {
    const out = handleMessage(sala(), { type: 'cursor', clientId: CID, x: 1, y: 1 }, 'aluno', ok)
    expect(out.pinyinAlunos).toBe('sempre')
    const snap = snapshotFor('aluno', 'cliente-novo-1', sala())
    expect(snap.type === 'snapshot' && snap.config.pinyinAlunos).toBe('sempre')
  })

  it('a professora muda o modo; vai para TODOS na hora e é gravado', () => {
    for (const modo of ['hover', 'oculto', 'sempre'] as const) {
      const out = handleMessage(sala(), { type: 'set_pinyin_alunos', clientId: CID, modo }, 'admin', ok)
      expect(out.error).toBeUndefined()
      expect(out.pinyinAlunos).toBe(modo)
      expect(out.persistConfig).toBe(true)
      expect(out.toAll).toBe(true)
      expect(out.broadcast).toEqual({ type: 'config', clientId: CID, alunosDesenham: false, pinyinAlunos: modo })
    }
  })

  it('aluno não consegue mudar: o servidor rejeita e nada muda', () => {
    const data = sala({ pinyinAlunos: 'hover' })
    const out = handleMessage(data, { type: 'set_pinyin_alunos', clientId: CID, modo: 'sempre' }, 'aluno', ok, 'a-ana')
    expect(out.error?.code).toBe('sem_permissao')
    expect(out.pinyinAlunos).toBe('hover')
    expect(out.persistConfig).toBe(false)
    expect(out.broadcast).toBeNull()
    expect(canSend('aluno', 'set_pinyin_alunos')).toBe(false)
    expect(canSend('admin', 'set_pinyin_alunos')).toBe(true)
  })

  it('mudar o desenho dos alunos não desfaz o pinyin (o aviso leva a configuração inteira)', () => {
    const out = handleMessage(sala({ pinyinAlunos: 'hover' }), { type: 'set_alunos_desenham', clientId: CID, ativo: true }, 'admin', ok)
    expect(out.broadcast).toEqual({ type: 'config', clientId: CID, alunosDesenham: true, pinyinAlunos: 'hover' })
  })

  it('quem entra depois (snapshot) já recebe o modo escolhido', () => {
    const snap = snapshotFor('aluno', 'cliente-novo-1', sala({ pinyinAlunos: 'oculto' }))
    const lido = parseServerMessage(JSON.stringify(snap))
    expect(lido.ok && lido.msg.type === 'snapshot' && lido.msg.config.pinyinAlunos).toBe('oculto')
  })

  it('valida o modo; valor desconhecido do servidor cai em "sempre"', () => {
    const parse = (o: unknown) => parseClientMessage(JSON.stringify(o))
    expect(parse({ type: 'set_pinyin_alunos', clientId: CID, modo: 'hover' }).ok).toBe(true)
    expect(parse({ type: 'set_pinyin_alunos', clientId: CID, modo: 'talvez' }).ok).toBe(false)
    expect(parse({ type: 'set_pinyin_alunos', clientId: CID }).ok).toBe(false)
    const cfg = parseServerMessage(JSON.stringify({ type: 'config', clientId: 'server', alunosDesenham: true, pinyinAlunos: 'xyz' }))
    expect(cfg.ok && cfg.msg.type === 'config' && cfg.msg.pinyinAlunos).toBe('sempre')
  })
})

describe('qual pinyin cada tela mostra', () => {
  it('a professora vê o que ela escolheu; o aluno vê o que a professora definiu para a sala (e não o que ele tinha guardado)', () => {
    expect(pinyinEfetivo(true, 'sempre', 'oculto')).toBe('sempre')
    expect(pinyinEfetivo(true, 'oculto', 'sempre')).toBe('oculto')
    expect(pinyinEfetivo(false, 'sempre', 'hover')).toBe('hover')
    expect(pinyinEfetivo(false, 'oculto', 'sempre')).toBe('sempre')
  })
})
