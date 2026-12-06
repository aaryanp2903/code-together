// usage: node test/fuzz.js [seconds]   (default 300 = 5 minutes)
const Y = require('yjs')
const WebSocket = require('ws')
const { WebsocketProvider } = require('y-websocket')

const SECONDS = Number(process.argv[2] || 300)
const ROOM = 'fuzz-' + Date.now()
const URL = 'ws://localhost:3001/yjs'
const ALPHABET = 'abcdefghij \n'

function makeClient() {
  const doc = new Y.Doc()
  const provider = new WebsocketProvider(URL, ROOM, doc, { WebSocketPolyfill: WebSocket })
  return { doc, provider, text: doc.getText('code') }
}

const clients = [makeClient(), makeClient(), makeClient()]

function randomEdit({ text }) {
  const len = text.length
  if (len > 0 && Math.random() < 0.3) {
    const pos = Math.floor(Math.random() * len)
    text.delete(pos, Math.min(1 + Math.floor(Math.random() * 3), len - pos))
  } else {
    const pos = Math.floor(Math.random() * (len + 1))
    const ch = ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
    text.insert(pos, ch)
  }
}

const timers = clients.map((c) => setInterval(() => randomEdit(c), 20 + Math.random() * 40))

setTimeout(async () => {
  timers.forEach(clearInterval)
  await new Promise((r) => setTimeout(r, 3000)) // let everything sync
  const copies = clients.map((c) => c.text.toString())
  const same = copies.every((c) => c === copies[0])
  console.log(same ? `PASS: 3 identical copies (${copies[0].length} chars)` : 'FAIL: copies differ')
  clients.forEach((c) => c.provider.destroy())
  process.exit(same ? 0 : 1)
}, SECONDS * 1000)