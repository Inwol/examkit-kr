import { $, esc, save, when, api, html, link, on, submit, boot } from './common.js'
let chosen = ''
const score = (g) => (g.total === null ? '채점 중' : g.total + ' / ' + g.maximum + '점')
function result(g, a) {
  return (
    '<h3>' +
    score(g) +
    '</h3>' +
    g.items
      .map(
        (q, i) =>
          '<div class="line"><b>' +
          (i + 1) +
          '. ' +
          esc(q.prompt) +
          '</b><p>답안 · ' +
          esc(q.value) +
          '<br> ' +
          (q.type === '서술' ? '기준 · ' + esc(q.rubric) : '정답 · ' + esc(q.answer)) +
          '</p><span class="pill">' +
          (q.earned ?? '대기') +
          ' / ' +
          q.points +
          '</span> ' +
          esc(q.feedback) +
          (a && q.type === '서술'
            ? '<form class="mark" data-id="' +
              a.id +
              '" data-item="' +
              q.id +
              '"><div class="two"><label>점수<input name="score" type="number" min="0" max="' +
              q.points +
              '" required value="' +
              (q.earned ?? '') +
              '"></label><label>피드백<input name="feedback" maxlength="500" value="' +
              esc(q.feedback) +
              '"></label></div><button>채점 저장</button></form>'
            : '') +
          '</div>',
      )
      .join('')
  )
}
async function take() {
  const a = await api('take')
  html(
    '<div class="compact"><div class="banner"><small>' +
      esc(a.name) +
      ' 님</small><h1>' +
      esc(a.title) +
      '</h1><small>' +
      (a.deadline ? '마감 ' + when(a.deadline) + ' KST' : '별도 마감 없음') +
      '</small></div>' +
      (a.submitted
        ? '<section><h2>제출 완료</h2>' +
          (a.grade ? result(a.grade) : '<p>결과 공개 후 이 링크에서 점수를 확인하세요.</p>') +
          '<button id="refresh">결과 확인</button></section>'
        : '<form id="answers" data-id="' +
          a.id +
          '">' +
          a.questions
            .map(
              (q, i) =>
                '<section><small>' +
                (i + 1) +
                '번 · ' +
                q.type +
                ' · ' +
                q.points +
                '점</small><h3>' +
                esc(q.prompt) +
                '</h3>' +
                (q.options.length
                  ? q.options
                      .map(
                        (v) =>
                          '<label><input type="radio" required name="' +
                          q.id +
                          '" value="' +
                          esc(v) +
                          '"> ' +
                          esc(v) +
                          '</label>',
                      )
                      .join('')
                  : '<textarea placeholder="답을 입력하세요" required name="' +
                    q.id +
                    '" maxlength="' +
                    (q.type === '서술' ? 2000 : 300) +
                    '"></textarea>') +
                '</section>',
            )
            .join('') +
          '<p>제출 후 답안을 수정할 수 없습니다.</p><button class="wide primary">답안 제출</button></form>') +
      '</div>',
  )
}
submit('#answers', async (answers, f) => {
  await api('submit', { id: f.dataset.id, answers })
  await take()
})
on('#refresh', take)
function exam(e) {
  return (
    '<section><div class="row spread"><div><small>' +
    e.questions.length +
    '문항 · ' +
    (e.deadline ? when(e.deadline) + ' KST' : '마감 없음') +
    '</small><h2>' +
    esc(e.title) +
    '</h2></div><button id="release" data-show="' +
    !e.published +
    '">' +
    (e.published ? '결과 숨기기' : '결과 공개하기') +
    '</button></div><p>개인별 링크를 해당 응시자에게만 전달하세요. 결과를 공개하면 제출자가 정답과 채점 기준을 볼 수 있습니다.</p>' +
    e.attempts
      .map(
        (a) =>
          '<div class="line"><div class="row spread"><b>' +
          esc(a.name) +
          '</b><span class="pill">' +
          (a.grade ? score(a.grade) : '제출 전') +
          '</span>' +
          link(a.link, '응시 화면') +
          '</div>' +
          (a.grade
            ? '<details><summary>답안 보기 · 채점</summary>' +
              result(a.grade, a) +
              (a.next
                ? '<p>재응시 링크 발급됨</p>'
                : '<button data-retry="' + a.id + '">재응시 발급</button>') +
              '</details>'
            : '') +
          '</div>',
      )
      .join('') +
    '<details><summary>정답 정정 · 일괄 재채점</summary><p>이 시험에만 적용하며 기존 답안과 문제은행은 유지됩니다.</p>' +
    e.questions
      .filter((q) => q.type !== '서술')
      .map(
        (q) =>
          '<form class="correct" data-item="' +
          q.id +
          '"><b>' +
          esc(q.prompt) +
          '</b><p>기존 정답 · ' +
          esc(q.answer) +
          '</p><label>새 정답<input required name="answer"></label><label>변경 사유<input required name="reason"></label><button>전체 재채점</button></form>',
      )
      .join('') +
    '</details><details><summary>변경 기록</summary>' +
    e.history
      .map(
        (h) =>
          '<div class="line"><small>' +
          when(h.at) +
          '</small>' +
          h.event +
          ' · ' +
          esc(h.reason) +
          (h.changes
            ? '<p>' +
              esc(h.old) +
              ' → ' +
              esc(h.answer) +
              ' · ' +
              h.changes.length +
              '건 변경</p>' +
              h.changes.map((c) => esc(c.name) + ' ' + c.from + ' → ' + c.to + '점').join('<br>')
            : '') +
          '</div>',
      )
      .join('') +
    '</details></section>'
  )
}
async function admin() {
  const { exams, bank } = await api('admin/list')
  const selected = exams.find((e) => e.id === chosen)
  html(
    '<div class="banner row spread"><div><small>평가 관리 &nbsp; / &nbsp; 출제자</small><h1>시험 작업실</h1><small>보유 문항 ' +
      bank.length +
      '개 &nbsp; · &nbsp; 발행한 시험 ' +
      exams.length +
      '개</small></div><button data-exam="">＋ 새 시험</button></div><nav>' +
      exams
        .map(
          (e) =>
            '<button class="' +
            (e === selected ? 'selected' : '') +
            '" data-exam="' +
            e.id +
            '">' +
            esc(e.title) +
            '</button>',
        )
        .join('') +
      '</nav>' +
      (selected
        ? exam(selected)
        : '<div class="two"><section><div class="row spread"><h2>문제은행</h2><button id="sample">엑셀 양식 받기</button></div><p>이번 시험에 넣을 문항을 선택하세요.</p>' +
          bank
            .map(
              (q) =>
                '<div class="line"><small>' +
                q.type +
                '형 · ' +
                q.points +
                '점</small><label><input type="checkbox" form="create" value="' +
                q.id +
                '" name="ids" checked> ' +
                esc(q.prompt) +
                '</label><small>' +
                (q.options.length ? esc(q.options.join(' / ')) + ' · ' : '') +
                esc(q.answer || q.rubric) +
                '</small></div>',
            )
            .join('') +
          '<details><summary>＋ 직접 문항 추가</summary><form id="add"><label>유형<select name="type"><option>선택</option><option>단답</option><option>서술</option></select></label><label>문제<input required name="prompt"></label><label>보기 (선택형만, | 로 구분)<input name="choices" placeholder="가|나|다"></label><label>정답 (선택형은 보기와 같은 값)<input name="answer"></label><label>배점<input required name="points" type="number" value="5" min="1" max="100"></label><label>채점 기준 (서술형 필수)<textarea name="rubric"></textarea></label><button>문항 저장</button></form></details><details><summary>엑셀로 일괄 추가</summary><label>양식 파일 선택<input id="upload" type="file" accept=".xlsx"></label></details></section>' +
          '<section><h2>새 시험 만들기</h2><form id="create"><label>시험 이름<input required name="title" placeholder="웹 기초 확인 시험"></label><label>응시자 · 한 줄에 한 명<textarea name="names" required placeholder="참가자 A&#10;참가자 B"></textarea></label><label>마감 시각 · 선택 (이 기기의 시간대)<input type="datetime-local" name="deadline"></label><p>응시자마다 별도의 링크를 발급합니다. 처음에는 결과가 비공개입니다.</p><button class="primary wide">시험 만들고 링크 발급</button></form></section></div>'),
  )
  const file = $('#upload')
  if (file)
    file.onchange = async () => {
      try {
        const f = file.files[0]
        if (!f) return
        if (f.size > 4194304) throw Error('4 MiB 이하 파일을 선택하세요.')
        const data = new Uint8Array(await f.arrayBuffer())
        let encoded = ''
        for (let i = 0; i < data.length; i += 8192)
          encoded += String.fromCharCode(...data.subarray(i, i + 8192))
        await api('admin/import', { file: btoa(encoded) })
        await admin()
      } catch (e) {
        $('#error').textContent = e.message
        file.value = ''
      }
    }
}
on('#sample', async () =>
  save(
    Uint8Array.from(atob((await api('admin/sample')).base64), (c) => c.charCodeAt(0)),
    'questions.xlsx',
  ),
)
submit('#add', async (v) => {
  await api('admin/add', v)
  await admin()
})
submit('#create', async (v, f) => {
  const r = await api('admin/create', {
    title: v.title,
    ids: new FormData(f).getAll('ids'),
    names: v.names
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean),
    deadline: v.deadline ? Date.parse(v.deadline) : null,
  })
  chosen = r.id
  await admin()
})
on('[data-exam]', async (el) => {
  chosen = el.dataset.exam
  await admin()
})
on('[data-retry]', async (el) => {
  await api('admin/retake', { attempt: el.dataset.retry, exam: chosen })
  await admin()
})
on('#release', async (el) => {
  await api('admin/release', { exam: chosen, published: el.dataset.show === 'true' })
  await admin()
})
submit('.mark', async (v, f) => {
  await api('admin/mark', {
    exam: chosen,
    ...f.dataset,
    attempt: f.dataset.id,
    score: +v.score,
    feedback: v.feedback,
  })
  await admin()
})
submit('.correct', async (v, f) => {
  await api('admin/correct', { exam: chosen, item: f.dataset.item, ...v })
  await admin()
})
boot(location.pathname === '/take' ? take : admin)
