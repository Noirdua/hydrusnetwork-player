import React, { useEffect, useState } from 'react'
import { Alert, Box, Button, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'

type FormatRow = { id: string; ext: string; resolution: string; size: number; vcodec: string; acodec: string }
type Probe = { title: string; extractor: string; uploader: string; duration: number; url: string; playlist: boolean; entries: number; formats: FormatRow[] }
type ResultTable = { title?: string; columns: string[]; rows: string[][] }

const STORAGE_KEY = 'medeia_api_url'

function defaultApiUrl() {
  const host = window.location.hostname || '127.0.0.1'
  return `http://${host}:8765`
}

function formatBytes(size: number) {
  if (!size) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let value = size
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`
}

function formatDuration(seconds: number) {
  if (!seconds) return ''
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours) return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

async function postApi(base: string, path: string, body: unknown, token: string) {
  const response = await fetch(`${base.replace(/\/+$/, '')}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'X-Medeia-Token': token } : {}),
    },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.ok === false) throw new Error(data.error || `Request failed (${response.status})`)
  return data
}

export default function MedeiaPage() {
  const [apiUrl, setApiUrl] = useState(() => localStorage.getItem(STORAGE_KEY) || defaultApiUrl())
  const [token, setToken] = useState(() => localStorage.getItem('medeia_api_token') || '')
  const [online, setOnline] = useState(false)
  const [instance, setInstance] = useState('rpi')
  const [instances, setInstances] = useState<string[]>([])
  const [url, setUrl] = useState('')
  const [probe, setProbe] = useState<Probe | null>(null)
  const [command, setCommand] = useState('')
  const [table, setTable] = useState<ResultTable | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  async function refresh(base = apiUrl) {
    const response = await fetch(`${base.replace(/\/+$/, '')}/status`, {
      headers: token ? { 'X-Medeia-Token': token } : {},
    })
    const data = await response.json()
    if (!response.ok || data.ok === false) throw new Error(data.error || 'API is not reachable')
    setOnline(true)
    setInstance(data.instance || 'rpi')
    setInstances(Array.isArray(data.instances) ? data.instances : [])
  }

  useEffect(() => { void refresh().catch(() => setOnline(false)) }, [])

  function saveConnection() {
    localStorage.setItem(STORAGE_KEY, apiUrl.trim())
    localStorage.setItem('medeia_api_token', token)
    setError('')
    void refresh(apiUrl.trim()).catch((err) => {
      setOnline(false)
      setError(err instanceof Error ? err.message : String(err))
    })
  }

  function downloadCommand(target = url) {
    return `file -download -url "${target.replace(/"/g, '')}" | file -add -plugin hydrusnetwork -instance ${instance || 'rpi'}`
  }

  async function runProbe() {
    setBusy('probe')
    setError('')
    setTable(null)
    try {
      const data = await postApi(apiUrl, '/probe', { url }, token)
      setProbe(data)
      setCommand(downloadCommand(data.url || url))
    } catch (err) {
      setProbe(null)
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  async function runCommand() {
    setBusy('run')
    setError('')
    try {
      const data = await postApi(apiUrl, '/run', { command }, token)
      setTable({ title: data.title, columns: data.columns || [], rows: data.rows || [] })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  const details = probe ? [
    ['Title', probe.title],
    ['Extractor', probe.extractor],
    ['Uploader', probe.uploader],
    ['Duration', formatDuration(Number(probe.duration) || 0)],
    ['Playlist', probe.playlist ? `${probe.entries} entries` : 'no'],
    ['URL', probe.url],
  ] : []

  return (
    <Box sx={{ p: 2, maxWidth: 1100 }}>
      <Typography variant="h5" sx={{ mb: 1 }}>Medeia</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Talks to the Medeia API plugin. Enable it on the server with plugin.api.enabled, then use the host and port here.
      </Typography>
      {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
          <TextField size="small" label="API URL" value={apiUrl} onChange={(event) => setApiUrl(event.target.value)} fullWidth />
          <TextField size="small" label="Token" value={token} onChange={(event) => setToken(event.target.value)} sx={{ minWidth: 180 }} />
          <Button variant="outlined" onClick={saveConnection}>Connect</Button>
        </Stack>
        <Typography variant="caption" color={online ? 'success.main' : 'text.secondary'}>
          {online ? `Connected. Instances: ${instances.join(', ') || instance}` : 'Not connected. Start Medeia with the API plugin enabled, then Connect.'}
        </Typography>
      </Paper>
      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
          <TextField size="small" label="URL" value={url} onChange={(event) => setUrl(event.target.value)} fullWidth />
          <Button variant="contained" onClick={runProbe} disabled={!online || !url || busy === 'probe'}>Probe</Button>
        </Stack>
      </Paper>
      {probe ? (
        <Paper sx={{ p: 2, mb: 2 }}>
          <Table size="small">
            <TableBody>
              {details.map(([key, value]) => (
                <TableRow key={key}>
                  <TableCell sx={{ width: 140, fontWeight: 600 }}>{key}</TableCell>
                  <TableCell>{value || '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {probe.formats?.length ? (
            <Table size="small" sx={{ mt: 2 }}>
              <TableHead>
                <TableRow>
                  <TableCell>Format</TableCell>
                  <TableCell>Ext</TableCell>
                  <TableCell>Resolution</TableCell>
                  <TableCell>Size</TableCell>
                  <TableCell>Video</TableCell>
                  <TableCell>Audio</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {probe.formats.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{row.id}</TableCell>
                    <TableCell>{row.ext}</TableCell>
                    <TableCell>{row.resolution}</TableCell>
                    <TableCell>{formatBytes(Number(row.size) || 0)}</TableCell>
                    <TableCell>{row.vcodec}</TableCell>
                    <TableCell>{row.acodec}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </Paper>
      ) : null}
      <Paper sx={{ p: 2 }}>
        <TextField label="CLI pipeline" value={command} onChange={(event) => setCommand(event.target.value)} fullWidth multiline minRows={2} sx={{ mb: 1 }} />
        <Button variant="contained" onClick={runCommand} disabled={!online || !command || busy === 'run'}>
          {busy === 'run' ? 'Running…' : 'Run on Medeia'}
        </Button>
        {table?.columns?.length ? (
          <Table size="small" sx={{ mt: 2 }}>
            <TableHead>
              <TableRow>{table.columns.map((column) => <TableCell key={column}>{column}</TableCell>)}</TableRow>
            </TableHead>
            <TableBody>
              {table.rows.map((row, index) => (
                <TableRow key={index}>{row.map((cell, cellIndex) => <TableCell key={cellIndex}>{cell}</TableCell>)}</TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </Paper>
    </Box>
  )
}
