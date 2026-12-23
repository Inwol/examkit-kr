import { start } from './core.js'
import { create } from './service.js'
await start({ name: 'ExamKit KR', port: 3411, paths: ['/take'], create })
