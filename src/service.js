import { check, str, token, uuid } from './core.js'
import { workbook, readSheet } from './xlsx.js'
const columns = ['유형', '문제', '보기', '정답', '배점', '채점기준']
const sample = [
  ['선택', '웹 문서의 구조를 표현하는 언어는?', 'HTML|CSS|SQL', 'HTML', 5, ''],
  ['단답', '웹 페이지의 스타일을 지정하는 언어의 약자는?', '', 'CSS', 5, ''],
  [
    '서술',
    '대체 텍스트가 필요한 이유를 한 가지 쓰세요.',
    '',
    '',
    10,
    '시각 정보에 대한 접근성 또는 이미지 표시 실패 상황을 설명하면 인정',
  ],
]
const normalized = (s) => s.trim().normalize('NFC').toLowerCase()
function question({ type, prompt, choices = '', answer = '', points, rubric = '' }) {
  check(['선택', '단답', '서술'].includes(type), '유형은 선택, 단답, 서술 중 하나입니다.')
  prompt = str(prompt, 800)
  answer = str(answer, 300, type === '서술' ? 0 : 1)
  rubric = str(rubric, 800, type === '서술' ? 1 : 0)
  const options =
    type === '선택'
      ? str(choices, 1600)
          .split('|')
          .map((v) => str(v, 300))
      : []
  if (type === '선택')
    check(
      options.length >= 2 &&
        options.length <= 8 &&
        new Set(options.map(normalized)).size === options.length &&
        options.includes(answer),
      '서로 다른 보기 2~8개와 보기 중 정답 하나가 필요합니다.',
    )
  check(/^\d{1,3}$/.test(String(points)) && +points > 0 && +points <= 100, '배점은 1~100 사이 정수입니다.')
  return { id: uuid(), type, prompt, options, answer: type === '서술' ? '' : answer, points: +points, rubric }
}
function fromRow({ row, values: [type, prompt, choices, answer, points, rubric, ...extra] }) {
  try {
    check(!extra.some(Boolean))
    return question({ type, prompt, choices, answer, points, rubric })
  } catch (e) {
    check(false, row + '행 · ' + e.message)
  }
}
function grade(exam, attempt) {
  const items = exam.questions.map((q) => {
    const value = attempt.answers[q.id],
      manual = attempt.manual[q.id]
    const earned =
      q.type === '서술' ? (manual?.score ?? null) : normalized(value) === normalized(q.answer) ? q.points : 0
    return { ...q, value, earned, feedback: manual?.feedback ?? '' }
  })
  return {
    items,
    total: items.some((i) => i.earned === null) ? null : items.reduce((sum, i) => sum + i.earned, 0),
    maximum: items.reduce((sum, i) => sum + i.points, 0),
  }
}
export function create({ db, demo, origin }) {
  function insert(items) {
    const known = new Set(db.all('bank').map((q) => normalized(q.prompt)))
    for (const q of items) {
      check(!known.has(normalized(q.prompt)), '같은 문제가 이미 있습니다.', 409)
      known.add(normalized(q.prompt))
      db.put('bank', q.id, q)
    }
    return { added: items.length }
  }
  if (demo)
    insert(
      [
        ['선택', '문단을 나타내는 HTML 요소는?', 'p|img|ul', 'p', 5, ''],
        ['단답', '웹 주소를 가리키는 영문 약자는?', '', 'URL', 5, ''],
      ].map((values) => fromRow({ values })),
    )
  function audit(exam, event, detail) {
    exam.history.unshift({ at: Date.now(), event, ...detail })
    db.put('exam', exam.id, exam)
  }
  function invite(exam, name) {
    const key = token()
    const item = {
      id: uuid(),
      exam: exam.id,
      name,
      link: origin + '/take#' + key,
      manual: {},
      submitted: null,
    }
    db.put('ticket', key, { id: item.id })
    return db.put('attempt', item.id, item)
  }
  return {
    handle({ path, post, body: b, key, now }) {
      return db.tx(() => {
        if (path === 'admin/list' && !post) {
          const attempts = db.all('attempt')
          return {
            bank: db.all('bank'),
            exams: db
              .all('exam')
              .map((e) => ({
                ...e,
                attempts: attempts
                  .filter((a) => a.exam === e.id)
                  .map((a) => ({ ...a, grade: a.submitted ? grade(e, a) : null })),
              })),
          }
        }
        if (path === 'admin/sample' && !post)
          return { base64: Buffer.from(workbook([columns, ...sample])).toString('base64') }
        if (path === 'admin/add' && post) return insert([question(b)])
        if (path === 'admin/import' && post) {
          let sheet
          try {
            sheet = readSheet(Uint8Array.from(Buffer.from(str(b.file, 5600000), 'base64')))
          } catch {
            check(false, '허용된 XLSX 양식을 확인하세요.')
          }
          check(
            JSON.stringify(sheet[0].values) === JSON.stringify(columns) &&
              sheet.length >= 2 &&
              sheet.length <= 201,
            '양식의 열 제목과 데이터 1~200행을 확인하세요.',
          )
          return insert(sheet.slice(1).map(fromRow))
        }
        if (path === 'admin/create' && post) {
          const title = str(b.title),
            ids = b.ids,
            names = b.names
          check(
            Array.isArray(ids) && ids.length > 0 && ids.length <= 100 && new Set(ids).size === ids.length,
            '문제를 1~100개 선택하세요.',
          )
          check(Array.isArray(names) && names.length > 0 && names.length <= 200, '응시자는 1~200명입니다.')
          const recipients = names.map((n) => str(n, 60))
          check(new Set(recipients).size === names.length, '동명이인은 구분할 수 있게 입력하세요.')
          const deadline = b.deadline ?? null
          check(
            deadline === null ||
              (Number.isSafeInteger(deadline) && deadline > now && deadline < 8640000000000000),
            '마감 시간을 확인하세요.',
          )
          const exam = {
            id: uuid(),
            title,
            questions: ids.map((id) => db.get('bank', str(id))),
            deadline,
            published: false,
            history: [],
          }
          audit(exam, '시험 생성', { reason: recipients.length + '명' })
          const attempts = recipients.map((n) => invite(exam, n))
          return { id: exam.id, attempts }
        }
        if (post && ['admin/mark', 'admin/correct', 'admin/release', 'admin/retake'].includes(path)) {
          const e = db.get('exam', str(b.exam))
          if (path === 'admin/release') {
            check(typeof b.published === 'boolean')
            e.published = b.published
            audit(e, b.published ? '결과 공개' : '결과 숨김', {})
            return { published: e.published }
          }
          if (path === 'admin/correct') {
            const q = e.questions.find((q) => q.id === b.item)
            const answer = str(b.answer, 300),
              reason = str(b.reason, 500)
            check(
              q &&
                q.type !== '서술' &&
                answer !== q.answer &&
                (q.type !== '선택' || q.options.includes(answer)),
              '변경할 정답을 확인하세요.',
            )
            const entries = db.all('attempt').filter((a) => a.exam === e.id && a.submitted)
            const before = entries.map((a) => grade(e, a).items.find((x) => x.id === q.id).earned)
            const old = q.answer
            q.answer = answer
            const changes = entries
              .map((a, i) => ({
                name: a.name,
                from: before[i],
                to: grade(e, a).items.find((x) => x.id === q.id).earned,
              }))
              .filter((c) => c.from !== c.to)
            audit(e, '정답 정정', { item: q.id, reason, old, answer, changes })
            return { changes }
          }
          const a = db.get('attempt', str(b.attempt))
          check(a.exam === e.id && a.submitted, '제출된 응시 기록을 확인하세요.')
          if (path === 'admin/retake') {
            check(!e.deadline || now < e.deadline, '마감된 시험입니다.', 410)
            check(!a.next, '이미 재응시 링크를 발급했습니다.', 409)
            const next = invite(e, a.name)
            a.next = next.id
            db.put('attempt', a.id, a)
            audit(e, '재응시 발급', { reason: a.name, attempt: a.id })
            return next
          }
          const q = e.questions.find((q) => q.id === b.item)
          check(
            q?.type === '서술' && Number.isInteger(b.score) && b.score >= 0 && b.score <= q.points,
            '서술형 점수를 확인하세요.',
          )
          const old = a.manual[q.id] ?? null
          const mark = { score: b.score, feedback: str(b.feedback ?? '', 500, 0) }
          a.manual[q.id] = mark
          db.put('attempt', a.id, a)
          audit(e, '서술형 채점', {
            item: q.id,
            attempt: a.id,
            old,
            mark,
            reason: a.name + ' · ' + mark.score + '점',
          })
          return grade(e, a)
        }
        if ((path === 'take' && !post) || (path === 'submit' && post)) {
          const a = db.get('attempt', db.get('ticket', key).id)
          const e = db.get('exam', a.exam)
          const info = { id: a.id, name: a.name, title: e.title, deadline: e.deadline }
          if (post) {
            check(!a.submitted, '이미 제출했습니다.', 409)
            check(
              b.id === a.id &&
                b.answers &&
                typeof b.answers === 'object' &&
                !Array.isArray(b.answers) &&
                Object.keys(b.answers).length === e.questions.length,
              '모든 답을 입력하세요.',
            )
            check(!e.deadline || Date.now() < e.deadline, '마감된 시험입니다.', 410)
            const answers = {}
            for (const q of e.questions) {
              const value = str(b.answers[q.id], q.type === '서술' ? 2000 : 300)
              check(q.type !== '선택' || q.options.includes(value), '보기 중 하나를 선택하세요.')
              answers[q.id] = value
            }
            a.answers = answers
            a.submitted = Date.now()
            db.put('attempt', a.id, a)
          }
          if (a.submitted) return { ...info, submitted: a.submitted, grade: e.published ? grade(e, a) : null }
          check(!e.deadline || now < e.deadline, '마감된 시험입니다.', 410)
          return { ...info, questions: e.questions.map(({ answer, rubric, ...q }) => q) }
        }
        check(false, '경로를 확인하세요.', 404)
      })
    },
  }
}
