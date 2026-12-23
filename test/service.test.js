import test from 'node:test'
import assert from 'node:assert/strict'
import { launch } from './harness.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
const suite = (name, fn) =>
  test(name, async (t) => {
    const app = await launch()
    t.after(() => app.close())
    await fn(app)
  })
suite('Protect admin routes and check request origin', async ({ call }) => {
  await call('admin/list', undefined, '', 401)
  await call('admin/list', undefined, undefined, 403, { Origin: 'https://other.invalid' })
  await call('admin/list', {}, undefined, 415, { 'Content-Type': 'text/plain' })
})
const keyOf = (url) => new URL(url).hash.slice(1)
async function restart(save, verify) {
  const DATA_DIR = mkdtempSync(join(tmpdir(), 'oss-db-'))
  const env = { DATA_DIR, ADMIN_TOKEN: randomBytes(32).toString('base64url') }
  let app
  try {
    app = await launch(env)
    const value = await save(app)
    await app.close()
    app = await launch(env)
    await verify(app, value)
  } finally {
    await app?.close()
    rmSync(DATA_DIR, { recursive: true, force: true })
  }
}
const item = { type: '단답', prompt: '1+1', points: 5, answer: '2' }
test('SQLite retains questions after restart', () =>
  restart(
    ({ call }) => call('admin/add', item),
    async ({ call }) => assert.equal((await call('admin/list')).bank[0].answer, '2'),
  ))
suite('XLSX imports include essays and reject duplicates atomically', async ({ call }) => {
  const { base64: file } = await call('admin/sample')
  assert.equal((await call('admin/import', { file })).added, 3)
  await call('admin/import', { file }, undefined, 409)
  await call('admin/import', { file: 'invalid' }, undefined, 400)
  assert.equal((await call('admin/list')).bank.length, 5)
})
suite(
  'Answer privacy, per-ticket isolation, immutable submissions, release and scoped regrading',
  async ({ call }) => {
    await call('admin/add', item)
    const id = (await call('admin/list')).bank[0].id
    const exam = await call('admin/create', { ids: [id], title: '덧셈', names: ['A', 'B'] })
    const [a, b] = exam.attempts.map((x) => keyOf(x.link))
    const view = await call('take', undefined, a)
    assert.ok(!('answer' in view.questions[0]))
    await call('admin/list', undefined, a, 401)
    const data = { id: view.id, answers: { [id]: '2' } }
    await call('submit', data, b, 400)
    assert.equal((await call('submit', data, a)).grade, null)
    await call('submit', data, a, 409)
    await call('submit', { id: exam.attempts[1].id, answers: { [id]: '3' } }, b)
    await call('admin/release', { exam: exam.id, published: true })
    assert.equal((await call('take', undefined, a)).grade.total, 5)
    const r = await call('admin/correct', { exam: exam.id, item: id, answer: '3', reason: '테스트' })
    assert.equal(r.changes.length, 2)
    assert.equal((await call('take', undefined, a)).grade.total, 0)
    assert.equal((await call('take', undefined, b)).grade.total, 5)
    const snapshot = await call('admin/list')
    assert.equal(snapshot.bank[0].answer, '2')
    assert.equal(snapshot.exams[0].history[0].reason, '테스트')
    const retry = { exam: exam.id, attempt: view.id }
    const next = await call('admin/retake', retry)
    assert.notEqual(keyOf(next.link), a)
    await call('admin/retake', retry, undefined, 409)
  },
)
suite('Manual rubric scores and closed exams', async ({ call }) => {
  await call('admin/add', { ...item, type: '서술', rubric: '풀이' })
  const id = (await call('admin/list')).bank[0].id
  const req = { title: '점검', ids: [id], names: ['A'] }
  await call('admin/create', { ...req, deadline: 1 }, undefined, 400)
  const e = await call('admin/create', req)
  const a = e.attempts[0]
  await call('submit', { id: a.id, answers: { [id]: '풀이' } }, keyOf(a.link))
  const args = { exam: e.id, attempt: a.id, item: id, feedback: '좋습니다' }
  await call('admin/mark', { ...args, score: 6 }, undefined, 400)
  assert.equal((await call('admin/mark', { ...args, score: 4 })).total, 4)
  const late = await call('admin/create', { ...req, deadline: Date.now() + 200 })
  await new Promise((r) => setTimeout(r, 220))
  await call('take', undefined, keyOf(late.attempts[0].link), 410)
})
