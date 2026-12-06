const http = require('http')
const path = require('path')
const express = require('express')
const { WebSocketServer } = require('ws')
const { setupWSConnection, getYDoc } = require('y-websocket/bin/utils')
const { runCode, LANGS } = require('./runner')

const PORT = process.env.PORT || 3001
const MAX_OUTPUT = 100_000 // chars shown to the room
const MAX_ACTIVE_RUNS = 4 // global concurrent containers
const ROOM_RE = /^[\w-]{1,64}$/

const app = express()
app.use(express.json({ limit: '200kb' }))

const busyRooms = new Set()
let activeRuns = 0

// Run the shared code of a room. The server reads the code from the
// shared doc itself, so everyone runs exactly what everyone sees.
app.post('/api/run', (req, res) => {
  const { room, language } = req.body || {}
  if (!ROOM_RE.test(room || '') || !LANGS[language]) {
    return res.status(400).json({ error: 'bad request' })
  }
  if (busyRooms.has(room)) return res.status(409).json({ error: 'already running' })
  if (activeRuns >= MAX_ACTIVE_RUNS) return res.status(429).json({ error: 'server busy, try again' })

  busyRooms.add(room)
  activeRuns++
  res.json({ ok: true })

  const doc = getYDoc(room)
  const code = doc.getText('code').toString()
  const out = doc.getText('output')
  const run = doc.getMap('run')

  doc.transact(() => {
    out.delete(0, out.length)
    run.set('running', true)
  })

  const push = (s) => {
    if (out.length >= MAX_OUTPUT) return
    out.insert(out.length, s.slice(0, MAX_OUTPUT - out.length))
  }

  runCode(language, code, push)
    .then((r) => {
      const note = r.timedOut
        ? 'time limit exceeded'
        : r.oom
        ? 'killed (out of memory?)'
        : `exit ${r.code}`
      push(`\n[${note}] ${r.ms}ms\n`)
    })
    .catch((e) => push(`\n[runner error] ${e.message}\n`))
    .finally(() => {
      run.set('running', false)
      busyRooms.delete(room)
      activeRuns--
    })
})

// Serve the built client in production
app.use(express.static(path.join(__dirname, '../client/dist')))

const server = http.createServer(app)
const wss = new WebSocketServer({ noServer: true })

server.on('upgrade', (req, socket, head) => {
  const m = /^\/yjs\/([\w-]{1,64})/.exec(req.url || '')
  if (!m) return socket.destroy()
  wss.handleUpgrade(req, socket, head, (ws) => {
    setupWSConnection(ws, req, { docName: m[1] })
  })
})

server.listen(PORT, () => console.log(`Code Together on http://localhost:${PORT}`))