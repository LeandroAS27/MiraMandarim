import { describe, expect, it } from 'vitest'
import { parseClientMessage, parseServerMessage } from './protocol'
import { handleMessage, snapshotFor, type RoomData } from './room'
import { MAX_TRACOS, MAX_TRACOS_ALUNO, type Stroke } from './tracos'

const CID = 'cliente-abc123'
const ok = () => true
const ANA = 'a-ana0000000000001'
const BIA = 'a-bia0000000000002'
const traco = (id: string, extra: Partial<Stroke> = {}): Stroke => ({ id, cor: 'azul', w: 4, pts: [10, 10, 50, 50], ...extra })
const sala = (over: Partial<RoomData> = {}): RoomData => ({ state: {}, strokes: [], alunosDesenham: false, ...over })
const liberada = (strokes: Stroke[] = []) => sala({ alunosDesenham: true, strokes })

describe('chave da professora: alunos podem desenhar', () => {
  it('desligada por padrão: aluno é rejeitado ao enviar traços, e nada muda', () => {
    for (const msg of [
      { type: 'stroke_add' as const, clientId: CID, stroke: traco('s-um00001') },
      { type: 'strokes_add' as const, clientId: CID, strokes: [traco('s-um00001')] },
    ]) {
      const data = sala()
      const out = handleMessage(data, msg, 'aluno', ok, ANA)
      expect(out.error?.code, msg.type).toBe('sem_permissao')
      expect(out.strokes).toBe(data.strokes)
      expect(out.persistStrokes).toBe(false)
      expect(out.broadcast).toBeNull()
    }
  })

  it('só a admin liga e desliga a chave (e o valor vai para todos e é gravado)', () => {
    const aluno = handleMessage(sala(), { type: 'set_alunos_desenham', clientId: CID, ativo: true }, 'aluno', ok, ANA)
    expect(aluno.error?.code).toBe('sem_permissao')
    expect(aluno.alunosDesenham).toBe(false)

    const admin = handleMessage(sala(), { type: 'set_alunos_desenham', clientId: CID, ativo: true }, 'admin', ok)
    expect(admin.alunosDesenham).toBe(true)
    expect(admin.persistConfig).toBe(true)
    expect(admin.toAll).toBe(true)
    expect(admin.broadcast).toEqual({ type: 'config', clientId: CID, alunosDesenham: true, pinyinAlunos: 'sempre' })
    // desligar não apaga o que já foi enviado
    const desliga = handleMessage(liberada([traco('s-um00001', { autor: ANA })]), { type: 'set_alunos_desenham', clientId: CID, ativo: false }, 'admin', ok)
    expect(desliga.alunosDesenham).toBe(false)
    expect(desliga.strokes).toHaveLength(1)
  })

  it('o snapshot leva a chave e o código de autor de quem entrou (nunca o token)', () => {
    const snap = snapshotFor('aluno', 'cliente-novo-1', liberada(), undefined, [], ANA)
    const lido = parseServerMessage(JSON.stringify(snap))
    expect(lido.ok && lido.msg.type === 'snapshot' && lido.msg.config).toEqual({ alunosDesenham: true, pinyinAlunos: 'sempre' })
    expect(lido.ok && lido.msg.type === 'snapshot' && lido.msg.autor).toBe(ANA)
    expect(JSON.stringify(snap)).not.toContain('token')
    const adm = snapshotFor('admin', 'cliente-prof-1', sala())
    expect(adm.type === 'snapshot' && adm.autor).toBe('admin')
  })
})

describe('aluno enviando o rascunho', () => {
  it('liberado: o aluno envia vários traços de uma vez; o servidor carimba o autor (o cliente não escolhe)', () => {
    const forjado = traco('s-um00001', { autor: 'admin' }) // tentativa de se passar pela professora
    const out = handleMessage(liberada(), { type: 'strokes_add', clientId: CID, strokes: [forjado, traco('s-dois0001')] }, 'aluno', ok, ANA)
    expect(out.error).toBeUndefined()
    expect(out.strokes.map((s) => s.autor)).toEqual([ANA, ANA])
    expect(out.persistStrokes).toBe(true)
    expect(out.toAll).toBe(false)
    expect(out.broadcast).toMatchObject({ type: 'strokes_add', strokes: [{ id: 's-um00001', autor: ANA }, { id: 's-dois0001', autor: ANA }] })
  })

  it('o parse do cliente descarta o "autor" que ele mandar', () => {
    const r = parseClientMessage(JSON.stringify({ type: 'strokes_add', clientId: CID, strokes: [{ ...traco('s-um00001'), autor: 'admin' }] }))
    expect(r.ok && r.msg.type === 'strokes_add' && r.msg.strokes[0].autor).toBeUndefined()
  })

  it('limite por aluno: cada um pode ter até MAX_TRACOS_ALUNO traços enviados', () => {
    const meus = Array.from({ length: MAX_TRACOS_ALUNO }, (_, i) => traco(`s-ana${String(i).padStart(5, '0')}`, { autor: ANA }))
    const rec = handleMessage(liberada(meus), { type: 'strokes_add', clientId: CID, strokes: [traco('s-novo0001')] }, 'aluno', ok, ANA)
    expect(rec.error?.code).toBe('limite')
    expect(rec.strokes).toBe(meus === rec.strokes ? meus : rec.strokes)
    expect(rec.persistStrokes).toBe(false)
    // outra aluna ainda pode (o limite é por aluno)
    const bia = handleMessage(liberada(meus), { type: 'strokes_add', clientId: CID, strokes: [traco('s-novo0001')] }, 'aluno', ok, BIA)
    expect(bia.error).toBeUndefined()
    // e a professora não tem esse limite por pessoa
    expect(handleMessage(liberada(meus), { type: 'stroke_add', clientId: CID, stroke: traco('s-prof0001') }, 'admin', ok).error).toBeUndefined()
  })

  it('o envio inteiro é recusado se passar do limite (nada é gravado pela metade)', () => {
    const meus = Array.from({ length: MAX_TRACOS_ALUNO - 1 }, (_, i) => traco(`s-ana${String(i).padStart(5, '0')}`, { autor: ANA }))
    const out = handleMessage(liberada(meus), { type: 'strokes_add', clientId: CID, strokes: [traco('s-x0000001'), traco('s-x0000002')] }, 'aluno', ok, ANA)
    expect(out.error?.code).toBe('limite')
    expect(out.strokes).toHaveLength(MAX_TRACOS_ALUNO - 1)
  })

  it('limite do quadro (600) vale para todos, inclusive a professora', () => {
    const cheio = Array.from({ length: MAX_TRACOS }, (_, i) => traco(`s-id${String(i).padStart(5, '0')}`, { autor: i % 2 ? BIA : 'admin' }))
    expect(handleMessage(liberada(cheio), { type: 'strokes_add', clientId: CID, strokes: [traco('s-novo0001')] }, 'aluno', ok, ANA).error?.code).toBe('limite')
    expect(handleMessage(liberada(cheio), { type: 'stroke_add', clientId: CID, stroke: traco('s-novo0002') }, 'admin', ok).error?.code).toBe('limite')
  })

  it('ids repetidos são recusados (no envio e contra o que já existe)', () => {
    expect(handleMessage(liberada([traco('s-um00001', { autor: BIA })]), { type: 'strokes_add', clientId: CID, strokes: [traco('s-um00001')] }, 'aluno', ok, ANA).error?.code).toBe('mensagem_invalida')
    const dentro = parseClientMessage(JSON.stringify({ type: 'strokes_add', clientId: CID, strokes: [traco('s-um00001'), traco('s-um00001')] }))
    expect(dentro.ok).toBe(false)
  })

  it('valida o envio: lista obrigatória, até 100, e cada traço com cor e pontos válidos', () => {
    const msg = (strokes: unknown) => parseClientMessage(JSON.stringify({ type: 'strokes_add', clientId: CID, strokes }))
    expect(msg([traco('s-um00001')]).ok).toBe(true)
    expect(msg([]).ok).toBe(false)
    expect(msg(undefined).ok).toBe(false)
    expect(msg(Array.from({ length: MAX_TRACOS_ALUNO + 1 }, (_, i) => traco(`s-a${String(i).padStart(6, '0')}`))).ok).toBe(false)
    expect(msg([traco('s-um00001', { cor: 'rosa' as never })]).ok).toBe(false)
    expect(msg([traco('s-um00001', { pts: [1, 2] })]).ok).toBe(false)
  })
})

describe('cada aluno apaga só o que enviou; a professora apaga qualquer traço', () => {
  const mista = () => liberada([traco('s-ana00001', { autor: ANA }), traco('s-bia00001', { autor: BIA }), traco('s-prof0001', { autor: 'admin' })])

  it('aluno apaga o próprio traço', () => {
    const out = handleMessage(mista(), { type: 'stroke_remove', clientId: CID, id: 's-ana00001' }, 'aluno', ok, ANA)
    expect(out.error).toBeUndefined()
    expect(out.strokes.map((s) => s.id)).toEqual(['s-bia00001', 's-prof0001'])
    expect(out.persistStrokes).toBe(true)
    expect(out.broadcast).toEqual({ type: 'stroke_remove', clientId: CID, id: 's-ana00001' })
  })

  it('aluno NÃO apaga o traço de outro aluno nem o da professora', () => {
    for (const id of ['s-bia00001', 's-prof0001']) {
      const data = mista()
      const out = handleMessage(data, { type: 'stroke_remove', clientId: CID, id }, 'aluno', ok, ANA)
      expect(out.error?.code, id).toBe('sem_permissao')
      expect(out.strokes).toBe(data.strokes)
      expect(out.persistStrokes).toBe(false)
    }
  })

  it('aluno apaga o próprio traço mesmo depois de a professora desligar a chave', () => {
    const data = { ...mista(), alunosDesenham: false }
    expect(handleMessage(data, { type: 'stroke_remove', clientId: CID, id: 's-ana00001' }, 'aluno', ok, ANA).error).toBeUndefined()
  })

  it('a professora apaga o traço de qualquer aluno', () => {
    const out = handleMessage(mista(), { type: 'stroke_remove', clientId: CID, id: 's-bia00001' }, 'admin', ok)
    expect(out.strokes.map((s) => s.id)).toEqual(['s-ana00001', 's-prof0001'])
  })

  it('apagar TODOS os desenhos e a prévia ao vivo continuam só da professora', () => {
    for (const msg of [{ type: 'strokes_clear' as const, clientId: CID }, { type: 'stroke_preview' as const, clientId: CID, stroke: traco('s-um00001') }]) {
      const data = mista()
      const out = handleMessage(data, msg, 'aluno', ok, ANA)
      expect(out.error?.code, msg.type).toBe('sem_permissao')
      expect(out.strokes).toBe(data.strokes)
    }
    expect(handleMessage(mista(), { type: 'strokes_clear', clientId: CID }, 'admin', ok).strokes).toEqual([])
  })

  it('o autor chega aos clientes (para cada um saber quais traços são seus)', () => {
    const out = handleMessage(liberada(), { type: 'strokes_add', clientId: CID, strokes: [traco('s-um00001')] }, 'aluno', ok, ANA)
    const lido = parseServerMessage(JSON.stringify(out.broadcast))
    expect(lido.ok && lido.msg.type === 'strokes_add' && lido.msg.strokes[0].autor).toBe(ANA)
  })
})
