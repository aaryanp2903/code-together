const { spawn } = require('child_process')
const crypto = require('crypto')

const TIME_LIMIT_MS = 5000
const OUTPUT_LIMIT = 100_000

const LANGS = {
  python: { image: 'python:3.12-alpine', cmd: ['python', '-u', '-'] },
  javascript: { image: 'node:20-alpine', cmd: ['node', '-'] },
}

function runCode(language, code, onOutput) {
  const { image, cmd } = LANGS[language]
  const name = 'ct-' + crypto.randomBytes(6).toString('hex')
  const start = Date.now()

  const args = [
    'run', '--rm', '-i', '--name', name,
    '--network', 'none',              // no internet, no access to your LAN
    '--memory', '128m',               // memory limit
    '--memory-swap', '128m',          // no swap
    '--cpus', '0.5',                  // CPU limit
    '--pids-limit', '64',             // blocks fork bombs
    '--read-only',                    // root filesystem is read-only
    '--tmpfs', '/tmp:rw,noexec,size=16m',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '--user', '65534:65534',          // nobody
    '--ulimit', 'fsize=10000000',
    '--ulimit', 'nofile=64',
    image, ...cmd,
  ]

  return new Promise((resolve, reject) => {
    const child = spawn('docker', args)
    let timedOut = false
    let sent = 0

    const kill = () => spawn('docker', ['kill', name]).on('error', () => {})

    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, TIME_LIMIT_MS)

    const onData = (buf) => {
      const s = buf.toString()
      sent += s.length
      onOutput(s)
      if (sent > OUTPUT_LIMIT) kill() // output flood
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)

    child.stdin.on('error', () => {})
    child.stdin.end(code) // code goes in via stdin, nothing is mounted

    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (exitCode) => {
      clearTimeout(timer)
      resolve({
        code: exitCode,
        timedOut,
        oom: !timedOut && exitCode === 137,
        ms: Date.now() - start,
      })
    })
  })
}

module.exports = { runCode, LANGS }