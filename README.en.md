# ExamKit KR

[한국어](README.md) · **English** · [MIT](LICENSE)

Create an exam from a reusable question bank, issue individual links and review scores. Correct an answer key after submission and see whose scores changed. The original bank and responses stay intact.

![ExamKit KR demo](docs/preview.png)

## Quick start

Use Node.js 24.12+ and npm. The interface is in Korean. The sample uses fictional data.

```sh
git clone https://github.com/Inwol/examkit-kr.git
cd examkit-kr
npm ci
npm run demo
```

Open the full **DEMO** URL printed in the terminal, including the fragment. Keep this link private.

## Walk through an exam

1. Keep both default questions selected. Enter a title and one alias per line. Choose **시험 만들고 링크 발급** to generate individual links. Each exam supports up to 100 questions and 200 people.
2. Open **응시 화면**. Enter URL for the short answer, choose p for the multiple-choice item and submit. The answer key is initially hidden.
3. Click **결과 공개하기** as the operator and **결과 확인** as the participant. Expect 10 points. Wait until everyone has finished before releasing answers in a real session.
4. Use **정답 정정** to correct a key and record why. Check the before and after scores in **변경 기록**. Under **답안 보기**, grade essays against the rubric, leave feedback or issue a separate retake link.

## Question bank and API

- Download **엑셀 양식 받기** and keep the six column labels in order. Import up to 200 questions from one XLSX sheet (4 MiB). Use 선택 for multiple choice with pipe-separated options and the exact correct option, 단답 for a short answer, 서술 for an essay with a required rubric. Any duplicate or invalid question cancels the entire import.
- The default port is 3411. Send `Authorization: Bearer <admin key>` to `GET /api/admin/list` for questions and exams. The key after # in a participant URL grants access to `GET /api/take` and `POST /api/submit`. See [request examples](test/service.test.js).
- Automatic grading ignores surrounding whitespace and letter case. Deadlines use the device time zone on input and show Korean time on review. There is no identity verification, proctoring or tamper-proof audit log.

## Self-hosting

Run `npm start` to initialize `data/app.sqlite` and `data/admin.key`. Open the printed address and paste the key from the file. Demo mode uses memory and discards changes on exit.

- Configure `PORT` and `DATA_DIR` as needed. A securely generated `ADMIN_TOKEN` of 40–128 letters, digits, underscores or hyphens overrides the file.
- The server binds to 127.0.0.1. For remote access, put an HTTPS reverse proxy on the same machine, preserve the Host header and set an origin without a path, e.g. `PUBLIC_ORIGIN=https://example.org`. Set this before generating links.
- Intended for one operator. Possession of the admin key or a guest link grants access. Keys are stored in the browser tab. Avoid shared devices. Files are plaintext. Restrict admin access, protect backups, define a retention and deletion policy and rate-limit requests at the proxy before using real records.

## Tests

```sh
npx playwright install chromium
npm test
npm run test:ui
```

On a minimal Linux host, use `npx playwright install --with-deps chromium` to install browser dependencies.
