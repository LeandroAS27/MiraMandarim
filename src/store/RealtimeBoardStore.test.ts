import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKOFF_BASE_MS } from '../lib/backoff'
import { loadPrefs, savePrefs } from './preferences'
import { RealtimeBoardStore, socketUrl, type SocketLike } from './RealtimeBoardStore'

class FakeSocket implements SocketLike {
  static all: FakeSocket[] = []
  readyState = 0
  sent: Record<string, unknown>[] = []
  onopen: SocketLike['onopen'] = null
  onmessage: SocketLike['onmessage'] = null
  onclose: SocketLike['onclose'] = null
  onerror: SocketLike['onerror'] = null
  constructor(public url: string) {
    FakeSocket.all.push(this)
  }
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  close() {
    this.readyState = 3
  }
  // ajudantes dos testes
  open() {
    this.readyState = 1
    this.onopen?.({})
  }
  receive(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) })
  }
  drop(code = 1006) {
    this.readyState = 3
    this.onclose?.({ code })
  }
  ofType(type: string) {
    return this.sent.filter((m) => m.type === type)
  }
}

const CID = 'cliente-abc123'
const inst = { instanceId: 'i-aaaa1111', palavraId: 'p001', pos: { x: 10, y: 10 } }
const snapshot = (over: Record<string, unknown> = {}) => ({
  type: 'snapshot',
  clientId: CID,
  papel: 'aluno',
  cor: '#9ad1ff',
  state: {},
  ...over,
})

function make(token?: string) {
  const store = new RealtimeBoardStore({
    boardId: 'quadro-id-muito-longo-123',
    clientId: CID,
    nome: 'Ana',
    token,
    location: { protocol: 'http:', host: 'localhost:8787' },
    createSocket: (u) => new FakeSocket(u),
  })
  store.connect()
  const sock = () => FakeSocket.all[FakeSocket.all.length - 1]
  return { store, sock }
}

describe('RealtimeBoardStore', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    FakeSocket.all = []
  })
  afterEach(() => vi.useRealTimers())

  it('monta a URL do WebSocket (ws/wss + host + rota), sem token na URL', () => {
    expect(socketUrl('abc', { protocol: 'http:', host: 'localhost:8787' })).toBe('ws://localhost:8787/api/quadro/abc/ws')
    expect(socketUrl('abc', { protocol: 'https:', host: 'x.workers.dev' })).toBe('wss://x.workers.dev/api/quadro/abc/ws')
  })

  it('o token de admin vai dentro do join (nunca na URL); aluno entra sem token', () => {
    const adm = make('token-da-admin-123456')
    expect(adm.sock().url).not.toContain('token')
    adm.sock().open()
    expect(adm.sock().sent[0]).toMatchObject({ type: 'join', nome: 'Ana', token: 'token-da-admin-123456' })

    FakeSocket.all = []
    const aluno = make()
    aluno.sock().open()
    expect(aluno.sock().sent[0]).toEqual({ type: 'join', clientId: CID, nome: 'Ana' })
  })

  it('guarda a sessão de aluno emitida e a manda nos próximos joins (reconexão e troca de nome)', () => {
    const guardadas: string[] = []
    const store = new RealtimeBoardStore({
      boardId: 'quadro-id-muito-longo-123',
      clientId: CID,
      nome: 'Ana',
      location: { protocol: 'http:', host: 'localhost:8787' },
      createSocket: (u) => new FakeSocket(u),
      onSessao: (id) => guardadas.push(id),
    })
    store.connect()
    const sock = () => FakeSocket.all[FakeSocket.all.length - 1]
    sock().open()
    expect(sock().sent[0]).not.toHaveProperty('sessao')
    sock().receive(snapshot({ sessao: { id: 'sessao-emitida-pelo-servidor-1', expiraEm: Date.now() + 1000 } }))
    expect(guardadas).toEqual(['sessao-emitida-pelo-servidor-1'])

    store.setNome('Ana Maria')
    expect(sock().sent[sock().sent.length - 1]).toMatchObject({ type: 'join', nome: 'Ana Maria', sessao: 'sessao-emitida-pelo-servidor-1' })

    sock().drop(1006)
    vi.advanceTimersByTime(BACKOFF_BASE_MS * 2)
    sock().open()
    expect(sock().sent[0]).toMatchObject({ type: 'join', sessao: 'sessao-emitida-pelo-servidor-1' })
  })

  it('usa a sessão guardada de uma visita anterior', () => {
    const store = new RealtimeBoardStore({
      boardId: 'quadro-id-muito-longo-123',
      clientId: CID,
      nome: 'Ana',
      sessao: 'sessao-antiga-guardada-123',
      location: { protocol: 'http:', host: 'localhost:8787' },
      createSocket: (u) => new FakeSocket(u),
    })
    store.connect()
    FakeSocket.all[0].open()
    expect(FakeSocket.all[0].sent[0]).toMatchObject({ type: 'join', sessao: 'sessao-antiga-guardada-123' })
  })

  it('sessão expirada (4003): não reconecta e informa o motivo', () => {
    const a = make()
    a.sock().open()
    a.sock().drop(4003)
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.all).toHaveLength(1)
    expect(a.store.getMeta()).toMatchObject({ status: 'closed', motivo: 'sessao_expirada' })
  })

  it('sala inexistente (4004): não reconecta e informa o motivo', () => {
    const a = make()
    a.sock().open()
    a.sock().drop(4004)
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.all).toHaveLength(1)
    expect(a.store.getMeta()).toMatchObject({ status: 'closed', motivo: 'sala_inexistente' })
  })

  it('só entra (join com o nome) depois que a conexão abre, e recebe o snapshot', () => {
    const { store, sock } = make()
    expect(sock().sent).toEqual([])
    sock().open()
    expect(sock().sent[0]).toEqual({ type: 'join', clientId: CID, nome: 'Ana' })
    sock().receive(snapshot({ state: { [inst.instanceId]: inst } }))
    expect(store.getState()).toEqual({ [inst.instanceId]: inst })
    expect(store.getMeta()).toMatchObject({ status: 'open', papel: 'aluno' })
  })

  it('create/move/remove viram add/move final/remove e valem na hora localmente', () => {
    const { store, sock } = make()
    sock().open()
    sock().receive(snapshot())
    store.applyMove({ type: 'create', instance: inst })
    expect(store.getState()[inst.instanceId]).toEqual(inst)
    expect(sock().ofType('add')[0]).toMatchObject({ instances: [inst] })
    store.applyMove({ type: 'move', instanceId: inst.instanceId, from: inst.pos, to: { x: 50, y: 60 } })
    expect(sock().ofType('move').pop()).toMatchObject({ to: { x: 50, y: 60 }, final: true })
    store.applyMove({ type: 'remove', instance: { ...inst, pos: { x: 50, y: 60 } } })
    expect(sock().ofType('remove')[0]).toMatchObject({ instanceIds: [inst.instanceId] })
    expect(store.getState()).toEqual({})
  })

  it('o arrasto (preview) é limitado a ~1 envio por 200 ms e nunca é final', () => {
    const { store, sock } = make()
    sock().open()
    sock().receive(snapshot({ state: { [inst.instanceId]: inst } }))
    for (let i = 0; i < 30; i++) {
      store.previewMove(inst.instanceId, { x: i, y: i })
      vi.advanceTimersByTime(16)
    }
    vi.advanceTimersByTime(200)
    const moves = sock().ofType('move')
    expect(moves.length).toBeGreaterThanOrEqual(2)
    expect(moves.length).toBeLessThanOrEqual(4)
    expect(moves.every((m) => m.final === false)).toBe(true)
  })

  it('ao soltar, o envio agendado do arrasto é descartado e sai só a posição final', () => {
    const { store, sock } = make()
    sock().open()
    sock().receive(snapshot({ state: { [inst.instanceId]: inst } }))
    store.previewMove(inst.instanceId, { x: 1, y: 1 })
    store.previewMove(inst.instanceId, { x: 2, y: 2 }) // fica agendado
    store.applyMove({ type: 'move', instanceId: inst.instanceId, from: inst.pos, to: { x: 3, y: 3 } })
    vi.advanceTimersByTime(500)
    const moves = sock().ofType('move')
    expect(moves.map((m) => m.final)).toEqual([false, true])
    expect(moves[1]).toMatchObject({ to: { x: 3, y: 3 } })
  })

  it('o cursor: máx. 1 envio por 200 ms e só quando a posição mudou', () => {
    const { store, sock } = make()
    sock().open()
    sock().receive(snapshot())
    store.sendCursor(10, 10)
    store.sendCursor(10, 10) // igual: não envia
    store.sendCursor(11, 10) // dentro da janela: fica agendado
    store.sendCursor(12, 10)
    expect(sock().ofType('cursor')).toHaveLength(1)
    vi.advanceTimersByTime(250)
    const c = sock().ofType('cursor')
    expect(c).toHaveLength(2)
    expect(c[1]).toMatchObject({ x: 12, y: 10 })
    store.sendCursor(12, 10) // continua igual
    vi.advanceTimersByTime(500)
    expect(sock().ofType('cursor')).toHaveLength(2)
  })

  it('aplica o que vem dos outros: move, add, remove, reset', () => {
    const { store, sock } = make()
    sock().open()
    sock().receive(snapshot())
    sock().receive({ type: 'add', clientId: 'outro-cliente-1', instances: [inst] })
    expect(store.getState()[inst.instanceId]).toBeDefined()
    sock().receive({ type: 'move', clientId: 'outro-cliente-1', instanceId: inst.instanceId, to: { x: 99, y: 98 }, final: false })
    expect(store.getState()[inst.instanceId].pos).toEqual({ x: 99, y: 98 })
    sock().receive({ type: 'remove', clientId: 'outro-cliente-1', instanceIds: [inst.instanceId] })
    expect(store.getState()).toEqual({})
    sock().receive({ type: 'reset', clientId: 'prof-cliente-1', to: 'empty', state: { [inst.instanceId]: inst } })
    expect(Object.keys(store.getState())).toHaveLength(1)
  })

  it('ignora movimentos dos outros para o cartão que EU estou arrastando', () => {
    const { store, sock } = make()
    sock().open()
    sock().receive(snapshot({ state: { [inst.instanceId]: inst } }))
    store.previewMove(inst.instanceId, { x: 5, y: 5 })
    sock().receive({ type: 'move', clientId: 'outro-cliente-1', instanceId: inst.instanceId, to: { x: 777, y: 777 }, final: false })
    expect(store.getState()[inst.instanceId].pos).toEqual(inst.pos)
  })

  it('cursores dos outros entram e saem (leave)', () => {
    const { store, sock } = make()
    sock().open()
    sock().receive(snapshot())
    sock().receive({ type: 'cursor', clientId: 'outro-cliente-1', x: 4, y: 5 })
    expect(store.getCursors()['outro-cliente-1']).toMatchObject({ x: 4, y: 5 })
    sock().receive({ type: 'leave', clientId: 'outro-cliente-1' })
    expect(store.getCursors()['outro-cliente-1']).toBeUndefined()
  })

  it('aluno não envia save, reset, listSaved, open nem deleteSaved; admin envia', () => {
    const aluno = make()
    aluno.sock().open()
    aluno.sock().receive(snapshot())
    aluno.store.save('Aula 1')
    aluno.store.listSaved()
    aluno.store.openSaved('abcd1234')
    aluno.store.deleteSaved('abcd1234')
    for (const t of ['save', 'listSaved', 'open', 'deleteSaved']) expect(aluno.sock().ofType(t)).toHaveLength(0)

    const prof = make('token-da-admin-123456')
    prof.sock().open()
    prof.sock().receive(snapshot({ papel: 'admin', cor: '#ffc933' }))
    prof.store.save('Aula 1')
    prof.store.listSaved()
    prof.store.openSaved('abcd1234')
    prof.store.deleteSaved('abcd1234')
    prof.store.applyMove({ type: 'clear', instances: [] })
    expect(prof.sock().ofType('save')).toMatchObject([{ nome: 'Aula 1' }])
    expect(prof.sock().ofType('listSaved')).toHaveLength(1)
    expect(prof.sock().ofType('open')).toMatchObject([{ id: 'abcd1234' }])
    expect(prof.sock().ofType('deleteSaved')).toMatchObject([{ id: 'abcd1234' }])
    expect(prof.sock().ofType('reset').map((m) => m.to)).toEqual(['empty'])
  })

  it('guarda a lista de quadros salvos e o aviso quando o servidor responde', () => {
    const prof = make('token-da-admin-123456')
    prof.sock().open()
    prof.sock().receive(snapshot({ papel: 'admin', cor: '#ffc933' }))
    const q = { id: 'abcd1234', nome: 'Aula 3', em: 5, total: 2 }
    prof.sock().receive({ type: 'savedList', clientId: 'server', items: [q] })
    expect(prof.store.getMeta().saved).toEqual([q])
    prof.sock().receive({ type: 'saved', clientId: CID, meta: { ...q, nome: 'Aula 4', id: 'efgh5678' } })
    expect(prof.store.getMeta().saved?.map((x) => x.nome)).toEqual(['Aula 4', 'Aula 3'])
    expect(prof.store.getMeta().aviso).toContain('Aula 4')
  })

  it('reconecta com backoff crescente e volta ao normal depois do snapshot', () => {
    const { store, sock } = make()
    sock().open()
    sock().receive(snapshot())
    sock().drop()
    expect(store.getMeta().status).toBe('reconnecting')
    expect(FakeSocket.all).toHaveLength(1)

    vi.advanceTimersByTime(BACKOFF_BASE_MS) // 1ª tentativa: espera entre 50% e 100% da base
    expect(FakeSocket.all).toHaveLength(2)
    sock().drop() // falhou de novo (nunca abriu)

    vi.advanceTimersByTime(BACKOFF_BASE_MS * 2) // 2ª espera: até 2x a base
    expect(FakeSocket.all).toHaveLength(3)
    sock().open()
    expect(sock().sent[0]).toMatchObject({ type: 'join', nome: 'Ana' })
    sock().receive(snapshot())
    expect(store.getMeta().status).toBe('open')

    // depois de um snapshot o contador zera: a próxima espera volta a ser curta
    sock().drop()
    vi.advanceTimersByTime(BACKOFF_BASE_MS)
    expect(FakeSocket.all).toHaveLength(4)
  })

  it('não reconecta se outra aba assumiu o clientId (4000) nem depois de disconnect()', () => {
    const a = make()
    a.sock().open()
    a.sock().drop(4000)
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.all).toHaveLength(1)
    expect(a.store.getMeta().status).toBe('closed')

    FakeSocket.all = []
    const b = make()
    b.sock().open()
    b.store.disconnect()
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.all).toHaveLength(1)
  })

  it('trocar o nome manda um novo join', () => {
    const { store, sock } = make()
    sock().open()
    sock().receive(snapshot())
    store.setNome('Bia')
    expect(sock().ofType('join').pop()).toMatchObject({ nome: 'Bia' })
  })

  it('preferências locais (pinyin, tradução, legenda, frase, barra) não geram mensagens no WebSocket', () => {
    localStorage.clear()
    const { sock } = make()
    sock().open()
    sock().receive(snapshot())
    const antes = sock().sent.length
    savePrefs({ ...loadPrefs(), pinyin: 'oculto', showTraducao: false, showLegenda: true, pinFrase: true, pinToolbar: true })
    expect(sock().sent).toHaveLength(antes)
    expect(loadPrefs().showLegenda).toBe(true)
  })

  it('guarda as palavras extras do snapshot e atualiza quando chega a lista nova', () => {
    const extra = { id: 'e_abcd1234', hanzi: '电脑', pinyin: 'diànnǎo', traducao: 'computador', classe: 'substantivo', hsk: null, extra: true }
    const a = make()
    a.sock().open()
    a.sock().receive(snapshot({ palavras: [extra] }))
    expect(a.store.getMeta().extras).toEqual([extra])
    a.sock().receive({ type: 'palavras', clientId: 'server', items: [] })
    expect(a.store.getMeta().extras).toEqual([])
  })

  it('aluno não envia addPalavra, editPalavra nem removePalavra; admin envia', () => {
    const palavra = { hanzi: '电脑', pinyin: 'diànnǎo', traducao: 'computador', classe: 'substantivo' as const }
    const aluno = make()
    aluno.sock().open()
    aluno.sock().receive(snapshot())
    aluno.store.addPalavra(palavra)
    aluno.store.editPalavra('e_abcd1234', palavra)
    aluno.store.removePalavra('e_abcd1234')
    for (const t of ['addPalavra', 'editPalavra', 'removePalavra']) expect(aluno.sock().ofType(t)).toHaveLength(0)

    const adm = make('token-da-admin-123456')
    adm.sock().open()
    adm.sock().receive(snapshot({ papel: 'admin', cor: '#ffc933' }))
    adm.store.addPalavra(palavra)
    adm.store.editPalavra('e_abcd1234', palavra)
    adm.store.removePalavra('e_abcd1234')
    for (const t of ['addPalavra', 'editPalavra', 'removePalavra']) expect(adm.sock().ofType(t)).toHaveLength(1)
  })

  // --- caneta ---------------------------------------------------------------

  const traco = (id: string, over: Record<string, unknown> = {}) => ({ id, cor: 'azul', w: 4, pts: [10, 10, 60, 60], ...over })
  const adminAberto = () => {
    const a = make('token-da-admin-123456')
    a.sock().open()
    a.sock().receive(snapshot({ papel: 'admin', cor: '#ffc933' }))
    return a
  }

  it('aluno não envia stroke_add, stroke_remove, strokes_clear nem stroke_preview', () => {
    const aluno = make()
    aluno.sock().open()
    aluno.sock().receive(snapshot({ strokes: [traco('s-um00001')] }))
    expect(aluno.store.addStroke(traco('s-novo0001') as never)).toBe(false)
    aluno.store.removeStroke('s-um00001')
    aluno.store.clearStrokes()
    aluno.store.previewStroke(traco('s-novo0001') as never)
    vi.advanceTimersByTime(1000)
    for (const t of ['stroke_add', 'stroke_remove', 'strokes_clear', 'stroke_preview']) expect(aluno.sock().ofType(t), t).toHaveLength(0)
    expect(aluno.store.getDrawing().strokes).toHaveLength(1) // nada mudou
  })

  it('admin: o traço aparece na hora e é enviado inteiro, uma vez, ao soltar', () => {
    const a = adminAberto()
    expect(a.store.addStroke(traco('s-um00001') as never)).toBe(true)
    expect(a.store.getDrawing().strokes.map((x) => x.id)).toEqual(['s-um00001'])
    expect(a.sock().ofType('stroke_add')).toMatchObject([{ stroke: { id: 's-um00001', cor: 'azul', pts: [10, 10, 60, 60] } }])
  })

  it('admin: apagar um traço e apagar todos aplicam aqui e avisam o servidor', () => {
    const a = adminAberto()
    a.store.addStroke(traco('s-um00001') as never)
    a.store.addStroke(traco('s-dois0001') as never)
    a.store.removeStroke('s-um00001')
    expect(a.store.getDrawing().strokes.map((x) => x.id)).toEqual(['s-dois0001'])
    expect(a.sock().ofType('stroke_remove')).toMatchObject([{ id: 's-um00001' }])
    a.store.clearStrokes()
    expect(a.store.getDrawing().strokes).toEqual([])
    expect(a.sock().ofType('strokes_clear')).toHaveLength(1)
  })

  it('a prévia vai no máximo a cada ~200 ms e some quando o traço final é enviado', () => {
    const a = adminAberto()
    for (let i = 0; i < 20; i++) {
      a.store.previewStroke(traco('s-um00001', { pts: [0, 0, i, i] }) as never)
      vi.advanceTimersByTime(10) // 200 ms no total
    }
    vi.advanceTimersByTime(500)
    expect(a.sock().ofType('stroke_preview').length).toBeLessThanOrEqual(3)
    expect(a.sock().ofType('stroke_preview').length).toBeGreaterThanOrEqual(1)

    // prévia pendente + traço final: a pendente é descartada, só o final sai
    const antes = a.sock().ofType('stroke_preview').length
    a.store.previewStroke(traco('s-um00001') as never)
    a.store.previewStroke(traco('s-um00001') as never)
    a.store.addStroke(traco('s-um00001') as never)
    vi.advanceTimersByTime(1000)
    expect(a.sock().ofType('stroke_add')).toHaveLength(1)
    expect(a.sock().ofType('stroke_preview').length - antes).toBeLessThanOrEqual(1)
  })

  it('no limite de traços o admin não envia mais um e vê o aviso', () => {
    const cheio = Array.from({ length: 600 }, (_, i) => traco(`s-id${String(i).padStart(5, '0')}`))
    const a = make('token-da-admin-123456')
    a.sock().open()
    a.sock().receive(snapshot({ papel: 'admin', cor: '#ffc933', strokes: cheio }))
    expect(a.store.addStroke(traco('s-novo0001') as never)).toBe(false)
    expect(a.sock().ofType('stroke_add')).toHaveLength(0)
    expect(a.store.getMeta().error).toMatch(/600 traços/)
  })

  it('traços de outra pessoa: snapshot, stroke_add, stroke_remove, strokes_clear e reset', () => {
    const a = make()
    a.sock().open()
    a.sock().receive(snapshot({ strokes: [traco('s-um00001')] }))
    expect(a.store.getDrawing().strokes.map((x) => x.id)).toEqual(['s-um00001'])
    a.sock().receive({ type: 'stroke_add', clientId: 'prof-cliente-1', stroke: traco('s-dois0001') })
    a.sock().receive({ type: 'stroke_add', clientId: 'prof-cliente-1', stroke: traco('s-dois0001') }) // repetido: ignora
    expect(a.store.getDrawing().strokes.map((x) => x.id)).toEqual(['s-um00001', 's-dois0001'])
    a.sock().receive({ type: 'stroke_remove', clientId: 'prof-cliente-1', id: 's-um00001' })
    expect(a.store.getDrawing().strokes.map((x) => x.id)).toEqual(['s-dois0001'])
    a.sock().receive({ type: 'reset', clientId: 'prof-cliente-1', to: 'saved', state: {}, strokes: [traco('s-salvo001')] })
    expect(a.store.getDrawing().strokes.map((x) => x.id)).toEqual(['s-salvo001'])
    a.sock().receive({ type: 'strokes_clear', clientId: 'prof-cliente-1' })
    expect(a.store.getDrawing().strokes).toEqual([])
  })

  it('a prévia de quem está desenhando aparece e some com o traço final, com stroke_clear ou quando a pessoa sai', () => {
    const a = make()
    a.sock().open()
    a.sock().receive(snapshot())
    a.sock().receive({ type: 'stroke_preview', clientId: 'prof-cliente-1', stroke: traco('s-um00001') })
    expect(Object.keys(a.store.getDrawing().previews)).toEqual(['prof-cliente-1'])
    expect(a.store.getDrawing().strokes).toEqual([]) // a prévia não vira traço
    a.sock().receive({ type: 'stroke_add', clientId: 'prof-cliente-1', stroke: traco('s-um00001') })
    expect(a.store.getDrawing().previews).toEqual({})
    a.sock().receive({ type: 'stroke_preview', clientId: 'prof-cliente-1', stroke: traco('s-dois0001') })
    a.sock().receive({ type: 'leave', clientId: 'prof-cliente-1' })
    expect(a.store.getDrawing().previews).toEqual({})
  })

  it('Limpar quadro (admin) também esvazia os desenhos aqui e envia só o reset', () => {
    const a = adminAberto()
    a.store.addStroke(traco('s-um00001') as never)
    a.store.applyMove({ type: 'clear', instances: [] })
    expect(a.store.getDrawing().strokes).toEqual([])
    expect(a.sock().ofType('reset')).toHaveLength(1)
    expect(a.sock().ofType('strokes_clear')).toHaveLength(0)
  })

  it('ao perder a conexão a prévia dos outros some (os traços ficam)', () => {
    const a = make()
    a.sock().open()
    a.sock().receive(snapshot({ strokes: [traco('s-um00001')] }))
    a.sock().receive({ type: 'stroke_preview', clientId: 'prof-cliente-1', stroke: traco('s-dois0001') })
    a.sock().drop(1006)
    expect(a.store.getDrawing().previews).toEqual({})
    expect(a.store.getDrawing().strokes).toHaveLength(1)
  })

  it('a prévia de quem parou de desenhar some sozinha depois de alguns segundos', () => {
    const a = make()
    a.sock().open()
    a.sock().receive(snapshot())
    a.sock().receive({ type: 'stroke_preview', clientId: 'prof-cliente-1', stroke: traco('s-um00001') })
    vi.advanceTimersByTime(2500)
    expect(Object.keys(a.store.getDrawing().previews)).toHaveLength(1)
    vi.advanceTimersByTime(1000)
    expect(a.store.getDrawing().previews).toEqual({})
  })

  // --- seleção em grupo -------------------------------------------------------

  it('mover um grupo: aplica aqui na hora e envia UMA única mensagem move_many', () => {
    const a = make()
    a.sock().open()
    const i1 = { instanceId: 'i-aaaa1111', palavraId: 'p001', pos: { x: 0, y: 0 } }
    const i2 = { instanceId: 'i-bbbb2222', palavraId: 'p001', pos: { x: 100, y: 0 } }
    a.sock().receive(snapshot({ state: { [i1.instanceId]: i1, [i2.instanceId]: i2 } }))
    a.store.applyMove({ type: 'moveMany', moves: [{ instanceId: i1.instanceId, to: { x: 10, y: 10 } }, { instanceId: i2.instanceId, to: { x: 110, y: 10 } }] })
    expect(a.store.getState()[i1.instanceId].pos).toEqual({ x: 10, y: 10 })
    expect(a.store.getState()[i2.instanceId].pos).toEqual({ x: 110, y: 10 })
    expect(a.sock().ofType('move_many')).toHaveLength(1)
    expect(a.sock().ofType('move')).toHaveLength(0)
  })

  it('o grupo movido por outra pessoa chega de uma vez', () => {
    const a = make()
    a.sock().open()
    const i1 = { instanceId: 'i-aaaa1111', palavraId: 'p001', pos: { x: 0, y: 0 } }
    const i2 = { instanceId: 'i-bbbb2222', palavraId: 'p001', pos: { x: 100, y: 0 } }
    a.sock().receive(snapshot({ state: { [i1.instanceId]: i1, [i2.instanceId]: i2 } }))
    a.sock().receive({ type: 'move_many', clientId: 'outro-cliente-1', moves: [{ instanceId: i1.instanceId, to: { x: 7, y: 8 } }, { instanceId: i2.instanceId, to: { x: 107, y: 8 } }] })
    expect(a.store.getState()[i1.instanceId].pos).toEqual({ x: 7, y: 8 })
    expect(a.store.getState()[i2.instanceId].pos).toEqual({ x: 107, y: 8 })
  })

  it('apagar o grupo: uma única mensagem remove todos (e some aqui na hora)', () => {
    const a = make()
    a.sock().open()
    const i1 = { instanceId: 'i-aaaa1111', palavraId: 'p001', pos: { x: 0, y: 0 } }
    const i2 = { instanceId: 'i-bbbb2222', palavraId: 'p001', pos: { x: 100, y: 0 } }
    const i3 = { instanceId: 'i-cccc3333', palavraId: 'p001', pos: { x: 200, y: 0 } }
    a.sock().receive(snapshot({ state: { [i1.instanceId]: i1, [i2.instanceId]: i2, [i3.instanceId]: i3 } }))
    a.store.applyMove({ type: 'removeMany', instances: [i1, i2] })
    expect(Object.keys(a.store.getState())).toEqual([i3.instanceId])
    expect(a.sock().ofType('remove')).toMatchObject([{ instanceIds: [i1.instanceId, i2.instanceId] }])
  })

  it('duplicar o grupo: uma única mensagem add com todas as cópias', () => {
    const a = make()
    a.sock().open()
    a.sock().receive(snapshot())
    const copias = [
      { instanceId: 'i-novo0001', palavraId: 'p001', pos: { x: 24, y: 24 } },
      { instanceId: 'i-novo0002', palavraId: 'p002', pos: { x: 124, y: 24 } },
    ]
    a.store.applyMove({ type: 'restore', instances: copias })
    expect(a.sock().ofType('add')).toHaveLength(1)
    expect(a.sock().ofType('add')[0].instances).toHaveLength(2)
    expect(Object.keys(a.store.getState())).toHaveLength(2)
  })

  // --- desenho dos alunos (rascunho confirmado) -------------------------------

  const ANA = 'a-ana0000000000001'
  const alunoAberto = (liberado: boolean, strokes: unknown[] = []) => {
    const a = make()
    a.sock().open()
    a.sock().receive(snapshot({ config: { alunosDesenham: liberado }, autor: ANA, strokes }))
    return a
  }

  it('o snapshot e o aviso "config" informam se os alunos podem desenhar', () => {
    const a = alunoAberto(false)
    expect(a.store.getMeta()).toMatchObject({ alunosDesenham: false, autor: ANA })
    a.sock().receive({ type: 'config', clientId: 'prof-cliente-1', alunosDesenham: true })
    expect(a.store.getMeta().alunosDesenham).toBe(true)
  })

  it('aluno com a chave desligada não envia rascunho', () => {
    const a = alunoAberto(false)
    const r = a.store.addStrokes([traco('s-um00001') as never])
    expect(r.ok).toBe(false)
    expect(a.sock().ofType('strokes_add')).toHaveLength(0)
    expect(a.store.getDrawing().strokes).toEqual([])
  })

  it('aluno com a chave ligada: o rascunho inteiro vai numa única mensagem e aparece aqui na hora, com o meu autor', () => {
    const a = alunoAberto(true)
    const r = a.store.addStrokes([traco('s-um00001') as never, traco('s-dois0001') as never, traco('s-tres0001') as never])
    expect(r).toEqual({ ok: true })
    expect(a.sock().ofType('strokes_add')).toHaveLength(1)
    expect(a.sock().ofType('strokes_add')[0].strokes).toHaveLength(3)
    expect(a.store.getDrawing().strokes.map((x) => x.autor)).toEqual([ANA, ANA, ANA])
    expect(a.store.meusTracos()).toBe(3)
    // nada de prévia nem de envio traço a traço
    expect(a.sock().ofType('stroke_add')).toHaveLength(0)
    expect(a.sock().ofType('stroke_preview')).toHaveLength(0)
  })

  it('o aluno não usa o envio direto de um traço (isso é da professora) nem apaga todos', () => {
    const a = alunoAberto(true)
    expect(a.store.addStroke(traco('s-um00001') as never)).toBe(false)
    a.store.clearStrokes()
    a.store.previewStroke(traco('s-um00001') as never)
    vi.advanceTimersByTime(1000)
    for (const t of ['stroke_add', 'strokes_clear', 'stroke_preview']) expect(a.sock().ofType(t), t).toHaveLength(0)
  })

  it('limite por aluno: passando de 100 traços enviados, o envio é recusado antes de sair', () => {
    const meus = Array.from({ length: 99 }, (_, i) => traco(`s-ana${String(i).padStart(5, '0')}`, { autor: ANA }))
    const a = alunoAberto(true, meus)
    const r = a.store.addStrokes([traco('s-x0000001') as never, traco('s-x0000002') as never])
    expect(r.ok).toBe(false)
    expect(a.sock().ofType('strokes_add')).toHaveLength(0)
    expect(a.store.addStrokes([traco('s-x0000003') as never]).ok).toBe(true) // o 100º cabe
  })

  it('cada aluno apaga só o que enviou: o dos outros e o da professora ficam, sem mensagem', () => {
    const a = alunoAberto(true, [traco('s-ana00001', { autor: ANA }), traco('s-bia00001', { autor: 'a-bia0000000000002' }), traco('s-prof0001', { autor: 'admin' })])
    a.store.removeStroke('s-bia00001')
    a.store.removeStroke('s-prof0001')
    expect(a.sock().ofType('stroke_remove')).toHaveLength(0)
    expect(a.store.getDrawing().strokes).toHaveLength(3)
    a.store.removeStroke('s-ana00001')
    expect(a.sock().ofType('stroke_remove')).toMatchObject([{ id: 's-ana00001' }])
    expect(a.store.getDrawing().strokes.map((x) => x.id)).toEqual(['s-bia00001', 's-prof0001'])
  })

  it('a professora apaga o traço de qualquer aluno', () => {
    const adm = make('token-da-admin-123456')
    adm.sock().open()
    adm.sock().receive(snapshot({ papel: 'admin', cor: '#ffc933', autor: 'admin', strokes: [traco('s-ana00001', { autor: ANA })] }))
    adm.store.removeStroke('s-ana00001')
    expect(adm.sock().ofType('stroke_remove')).toHaveLength(1)
    expect(adm.store.getDrawing().strokes).toEqual([])
  })

  it('só a professora liga e desliga a chave; vale na hora na tela dela e vai ao servidor', () => {
    const aluno = alunoAberto(false)
    aluno.store.setAlunosDesenham(true)
    expect(aluno.sock().ofType('set_alunos_desenham')).toHaveLength(0)
    expect(aluno.store.getMeta().alunosDesenham).toBe(false)

    const adm = make('token-da-admin-123456')
    adm.sock().open()
    adm.sock().receive(snapshot({ papel: 'admin', cor: '#ffc933', autor: 'admin' }))
    adm.store.setAlunosDesenham(true)
    expect(adm.store.getMeta().alunosDesenham).toBe(true)
    expect(adm.sock().ofType('set_alunos_desenham')).toMatchObject([{ ativo: true }])
  })

  it('o rascunho enviado por outro aluno chega de uma vez, sem repetir o que já existe', () => {
    const a = alunoAberto(true, [traco('s-um00001', { autor: 'a-bia0000000000002' })])
    a.sock().receive({
      type: 'strokes_add',
      clientId: 'outro-cliente-1',
      strokes: [traco('s-um00001', { autor: 'a-bia0000000000002' }), traco('s-dois0001', { autor: 'a-bia0000000000002' })],
    })
    expect(a.store.getDrawing().strokes.map((x) => x.id)).toEqual(['s-um00001', 's-dois0001'])
  })

  // --- pinyin dos alunos (a professora define) ---------------------------------

  it('o snapshot e o aviso "config" trazem o pinyin dos alunos; os alunos seguem', () => {
    const a = make()
    a.sock().open()
    a.sock().receive(snapshot({ config: { alunosDesenham: false, pinyinAlunos: 'hover' } }))
    expect(a.store.getMeta().pinyinAlunos).toBe('hover')
    a.sock().receive({ type: 'config', clientId: 'prof-cliente-1', alunosDesenham: false, pinyinAlunos: 'oculto' })
    expect(a.store.getMeta().pinyinAlunos).toBe('oculto')
  })

  it('aluno não muda o pinyin da sala (nada é enviado)', () => {
    const a = make()
    a.sock().open()
    a.sock().receive(snapshot())
    a.store.setPinyinAlunos('oculto')
    expect(a.sock().ofType('set_pinyin_alunos')).toHaveLength(0)
    expect(a.store.getMeta().pinyinAlunos).toBe('sempre')
  })

  it('a professora muda: vale na hora na tela dela e vai ao servidor', () => {
    const adm = make('token-da-admin-123456')
    adm.sock().open()
    adm.sock().receive(snapshot({ papel: 'admin', cor: '#ffc933', autor: 'admin' }))
    adm.store.setPinyinAlunos('hover')
    expect(adm.store.getMeta().pinyinAlunos).toBe('hover')
    expect(adm.sock().ofType('set_pinyin_alunos')).toMatchObject([{ modo: 'hover' }])
  })
})
