import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PLAYER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CONFIG_PATH = path.join(PLAYER_ROOT, 'medeia.local.json')

function readConfig() {
  const envRoot = String(process.env.MEDEIA_ROOT || '').trim()
  const envPython = String(process.env.MEDEIA_PYTHON || '').trim()
  let file = {}
  try {
    file = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
  } catch {
    file = {}
  }
  const root = envRoot || String(file.root || '').trim()
  const python = envPython || String(file.python || '').trim()
  const instance = String(file.instance || 'rpi').trim() || 'rpi'
  return { root, python, instance }
}

function writeConfig(patch) {
  const current = readConfig()
  const next = {
    root: patch.root != null ? String(patch.root).trim() : current.root,
    python: patch.python != null ? String(patch.python).trim() : current.python,
    instance: patch.instance != null ? String(patch.instance).trim() : current.instance,
  }
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8')
  return next
}

function pythonFor(root, configured) {
  if (configured && fs.existsSync(configured)) return configured
  const venv = path.join(root, '.venv', 'Scripts', process.platform === 'win32' ? 'python.exe' : 'python')
  if (fs.existsSync(venv)) return venv
  return process.platform === 'win32' ? 'python' : 'python3'
}

function medeiaReady(config = readConfig()) {
  const root = config.root
  if (!root || !fs.existsSync(path.join(root, 'scripts', 'cli_entry.py'))) return null
  return { ...config, python: pythonFor(root, config.python) }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

function runProcess(command, args, options) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { ...options, windowsHide: true })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
    }, options.timeoutMs || 120000)
    child.stdout?.on('data', (chunk) => { stdout += chunk.toString() })
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString() })
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ code: 1, stdout, stderr: stderr || error.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? 1, stdout, stderr })
    })
  })
}

function statusPayload() {
  const ready = medeiaReady()
  return {
    ok: true,
    configured: Boolean(ready),
    root: ready?.root || readConfig().root || '',
    instance: ready?.instance || readConfig().instance || 'rpi',
    python: ready?.python || '',
  }
}

async function probe(url) {
  const ready = medeiaReady()
  if (!ready) return { status: 409, body: { ok: false, error: 'Medeia root is not configured.' } }
  if (!/^https?:\/\//i.test(url)) return { status: 400, body: { ok: false, error: 'URL must be http(s).' } }
  const script = `
import json, sys
sys.path.insert(0, sys.argv[1])
url = sys.argv[2]
from plugins.ytdlp.tooling import list_formats, probe_url
info = probe_url(url, no_playlist=True, timeout_seconds=40) or {}
formats = list_formats(url, no_playlist=True, timeout_seconds=25) or []
rows = []
for item in formats:
    if not isinstance(item, dict):
        continue
    rows.append({
        "id": item.get("format_id") or "",
        "ext": item.get("ext") or "",
        "resolution": item.get("resolution") or item.get("format_note") or "",
        "size": item.get("filesize") or item.get("filesize_approx") or 0,
        "vcodec": item.get("vcodec") or "",
        "acodec": item.get("acodec") or "",
        "note": item.get("format") or "",
    })
entries = info.get("entries") if isinstance(info.get("entries"), list) else []
print(json.dumps({
    "title": info.get("title") or "",
    "extractor": info.get("extractor") or "",
    "uploader": info.get("uploader") or "",
    "duration": info.get("duration") or 0,
    "url": info.get("webpage_url") or url,
    "playlist": bool(entries),
    "entries": len(entries),
    "formats": rows[:60],
}))
`
  const result = await runProcess(ready.python, ['-c', script, ready.root, url], {
    cwd: ready.root,
    timeoutMs: 50000,
  })
  if (result.code !== 0) {
    return { status: 502, body: { ok: false, error: (result.stderr || result.stdout || 'probe failed').slice(-2000) } }
  }
  try {
    return { status: 200, body: { ok: true, ...JSON.parse(result.stdout) } }
  } catch {
    return { status: 502, body: { ok: false, error: result.stdout.slice(-2000) || 'probe returned no JSON' } }
  }
}

function safeCommand(command) {
  const text = String(command || '').trim()
  if (!text) return ''
  if (/[\r\n]/.test(text)) return ''
  const head = text.split(/\s+/)[0].replace(/^\./, '')
  if (!['file', 'metadata', 'search-file', 'download-file', 'add-file'].includes(head)) return ''
  return text
}

async function runCommand(command) {
  const ready = medeiaReady()
  if (!ready) return { status: 409, body: { ok: false, error: 'Medeia root is not configured.' } }
  const pipeline = safeCommand(command)
  if (!pipeline) return { status: 400, body: { ok: false, error: 'Command must start with file, metadata, search-file, download-file, or add-file.' } }
  const entry = path.join(ready.root, 'scripts', 'cli_entry.py')
  const result = await runProcess(ready.python, [entry, 'pipeline', '--pipeline', pipeline], {
    cwd: ready.root,
    timeoutMs: 600000,
  })
  const text = `${result.stdout}\n${result.stderr}`.trim()
  const lines = text.split(/\r?\n/).filter(Boolean).slice(-80)
  return {
    status: result.code === 0 ? 200 : 502,
    body: { ok: result.code === 0, code: result.code, command: pipeline, lines },
  }
}

export async function handleMedeiaRequest(req, res, send) {
  const url = new URL(req.url || '/', 'http://localhost')
  const pathname = url.pathname
  if (!pathname.startsWith('/api/medeia')) return false
  try {
    if (req.method === 'GET' && pathname === '/api/medeia/status') {
      send(res, 200, statusPayload())
      return true
    }
    if (req.method === 'POST' && pathname === '/api/medeia/config') {
      const body = await readBody(req)
      const root = String(body.root || '').trim()
      if (root && !fs.existsSync(path.join(root, 'scripts', 'cli_entry.py'))) {
        send(res, 400, { ok: false, error: 'That folder is not a Medeia checkout.' })
        return true
      }
      writeConfig(body)
      send(res, 200, statusPayload())
      return true
    }
    if (req.method === 'POST' && pathname === '/api/medeia/probe') {
      const body = await readBody(req)
      const result = await probe(String(body.url || '').trim())
      send(res, result.status, result.body)
      return true
    }
    if (req.method === 'POST' && pathname === '/api/medeia/run') {
      const body = await readBody(req)
      const result = await runCommand(body.command)
      send(res, result.status, result.body)
      return true
    }
    send(res, 404, { ok: false, error: 'Unknown Medeia API route.' })
  } catch (error) {
    send(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
  }
  return true
}

export function createMedeiaMiddleware() {
  return function medeiaMiddleware(req, res, next) {
    const pathname = String(req.url || '').split('?')[0]
    if (!pathname.startsWith('/api/medeia')) return next()
    void handleMedeiaRequest(req, res, (response, status, body) => {
      response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify(body))
    })
  }
}
