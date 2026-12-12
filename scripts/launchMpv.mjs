import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ALLOWED_EXTENSIONS = new Set(['.py', '.pyw', '.cmd', '.bat', '.exe', '.com'])

export function isLoopbackAddress(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8')
        resolve(raw ? JSON.parse(raw) : {})
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

function spawnDetached(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env,
    })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

export async function launchCustomMpv({ launcherPath, mediaUrl, title }) {
  const resolved = path.resolve(String(launcherPath || '').trim())
  if (!resolved || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error('Custom mpv launcher was not found.')
  }

  const extension = path.extname(resolved).toLowerCase()
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    throw new Error('Custom mpv launcher must be a .py, .pyw, .cmd, .bat, .exe, or .com file.')
  }
  if (!mediaUrl || typeof mediaUrl !== 'string') {
    throw new Error('Missing media URL.')
  }

  const mediaTitle = typeof title === 'string' ? title : ''
  const env = {
    ...process.env,
    MPV_MEDIA_URL: mediaUrl,
    MPV_MEDIA_TITLE: mediaTitle,
  }
  const scriptArgs = mediaTitle ? [mediaUrl, mediaTitle] : [mediaUrl]

  if (extension === '.py' || extension === '.pyw') {
    const python = process.platform === 'win32' ? 'py' : 'python3'
    const pythonArgs = process.platform === 'win32' ? ['-3', resolved, ...scriptArgs] : [resolved, ...scriptArgs]
    await spawnDetached(python, pythonArgs, env)
    return
  }

  if (extension === '.cmd' || extension === '.bat') {
    await spawnDetached('cmd.exe', ['/d', '/c', resolved, ...scriptArgs], env)
    return
  }

  const executableArgs = []
  if (mediaTitle) executableArgs.push(`--force-media-title=${mediaTitle}`)
  executableArgs.push(mediaUrl)
  await spawnDetached(resolved, executableArgs, env)
}

export async function handleLaunchMpvRequest(req, res, sendJson) {
  if (!isLoopbackAddress(req.socket?.remoteAddress || '')) {
    sendJson(res, 403, { error: 'Custom mpv launch is only allowed from this computer.' })
    return
  }

  try {
    const body = await readJsonBody(req)
    await launchCustomMpv(body)
    sendJson(res, 200, { ok: true })
  } catch (error) {
    sendJson(res, 400, { error: error instanceof Error ? error.message : 'Failed to launch mpv.' })
  }
}

export function createLaunchMpvMiddleware() {
  return (req, res, next) => {
    const pathname = (req.url || '/').split('?')[0]
    if (pathname !== '/api/launch-mpv') {
      next()
      return
    }
    if (req.method !== 'POST') {
      res.statusCode = 405
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: 'Method not allowed' }))
      return
    }

    void handleLaunchMpvRequest(req, res, (_response, status, body) => {
      res.statusCode = status
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(body))
    })
  }
}
