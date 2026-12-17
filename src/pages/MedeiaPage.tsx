import React, { useEffect, useState } from 'react'
import { useServers, type Server } from '../context/ServersContext'
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, LinearProgress, Link, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material'

type FormatRow = { id: string; ext: string; resolution: string; size: number; vcodec: string; acodec: string }
type Probe = { title: string; extractor: string; uploader: string; duration: number; url: string; playlist: boolean; entries: number; formats: FormatRow[]; warning?: string }
type RowAction = { label: string; command: string; pipe?: boolean }
type DetailLink = { href: string; label: string }
type DetailField = { label: string; value: string; href?: string; links?: DetailLink[] }
type TagGroup = { namespace: string; values: string[] }
type JobStage = { index: number; label: string; status: string; percent: number; done: number; total: number; state: string }
type JobTransfer = { label: string; completed: number; total: number; percent: number; state: string }
type JobSnapshot = {
  job_id: string
  status: string
  command: string
  error: string
  percent: number
  status_text: string
  stages: JobStage[]
  transfers: JobTransfer[]
  result?: { title?: string; columns?: string[]; rows?: string[][]; actions?: RowAction[]; details?: ItemDetails }
}
type ItemDetails = { title?: string; fields: DetailField[]; links?: DetailLink[]; tag_groups?: TagGroup[]; tags?: string[]; namespace_tags: string[]; freeform_tags: string[]; target?: { hash: string; instance: string }; capabilities?: { tags?: boolean; select?: string } }
type ResultTable = { title?: string; columns: string[]; rows: string[][]; actions: RowAction[]; details?: ItemDetails }
type PluginInfo = { name: string; label: string; cmdlets: string[]; instances: string[] }
type ActionInfo = { id: string; flag: string; label: string; needs: string[] }
type CommandArg = { name: string; type: string; required: boolean; description: string; choices: string[]; alias: string; variadic: boolean; usage: string; query_only?: boolean }
type CommandInfo = { name: string; group: string; summary: string; usage: string; aliases: string[]; args: CommandArg[]; examples: string[] }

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

function resultTable(data: { title?: string; columns?: string[]; rows?: string[][]; actions?: RowAction[]; details?: ItemDetails }): ResultTable {
  return {
    title: data.title,
    columns: data.columns || [],
    rows: data.rows || [],
    actions: data.actions || [],
    details: data.details,
  }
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
  if (!response.ok || data.ok === false) throw new Error(data.error || data.command || `Request failed (${response.status})`)
  return data
}

function serverBase(server: Server) {
  const port = server.port ? `:${server.port}` : ''
  return `${server.ssl ? 'https' : 'http'}://${server.host}${port}`
}

function matchingServer(url: string, servers: Server[]) {
  try {
    const target = new URL(url)
    const matches = servers.filter((server) => {
      const base = new URL(serverBase(server))
      return base.hostname === target.hostname && String(base.port || '') === String(target.port || '')
    })
    if (matches.length) return matches[0]
  } catch {
    return undefined
  }
  return servers.length === 1 ? servers[0] : undefined
}

async function openHydrusFile(url: string, servers: Server[]) {
  const server = matchingServer(url, servers)
  if (!server?.apiKey) {
    window.open(url, '_blank', 'noopener,noreferrer')
    return
  }
  const pending = window.open('about:blank', '_blank')
  let credential = `Hydrus-Client-API-Access-Key=${encodeURIComponent(server.apiKey)}`
  try {
    const response = await fetch(`${serverBase(server)}/session_key`, {
      headers: { 'Hydrus-Client-API-Access-Key': server.apiKey },
    })
    const data = await response.json().catch(() => ({}))
    if (response.ok && data.session_key) {
      credential = `Hydrus-Client-API-Session-Key=${encodeURIComponent(data.session_key)}`
    }
  } catch {
    // The access key query is the fallback when a session key cannot be issued.
  }
  const href = `${url}${url.includes('?') ? '&' : '?'}${credential}`
  if (pending) {
    pending.opener = null
    pending.location.href = href
  } else {
    window.open(href, '_blank', 'noopener,noreferrer')
  }
}

export default function MedeiaPage() {
  const { servers } = useServers()
  const [apiUrl, setApiUrl] = useState(() => localStorage.getItem(STORAGE_KEY) || defaultApiUrl())
  const [token, setToken] = useState(() => localStorage.getItem('medeia_api_token') || '')
  const [online, setOnline] = useState(false)
  const [authRequired, setAuthRequired] = useState(false)
  const [instance, setInstance] = useState('rpi')
  const [plugins, setPlugins] = useState<PluginInfo[]>([])
  const [actions, setActions] = useState<ActionInfo[]>([])
  const [commands, setCommands] = useState<CommandInfo[]>([])
  const [builderName, setBuilderName] = useState('')
  const [builderValues, setBuilderValues] = useState<Record<string, string>>({})
  const [builderFlags, setBuilderFlags] = useState<Record<string, boolean>>({})
  const [builderExtra, setBuilderExtra] = useState('')
  const [builderSelection, setBuilderSelection] = useState('')
  const [action, setAction] = useState('search')
  const [plugin, setPlugin] = useState('hydrusnetwork')
  const [query, setQuery] = useState('')
  const [url, setUrl] = useState('')
  const [probe, setProbe] = useState<Probe | null>(null)
  const [command, setCommand] = useState('')
  const [table, setTable] = useState<ResultTable | null>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [editingTag, setEditingTag] = useState('')
  const [pipeIndex, setPipeIndex] = useState<number | null>(null)
  const [pipePlugin, setPipePlugin] = useState('hydrusnetwork')
  const [pipeInstance, setPipeInstance] = useState('rpi')
  const [job, setJob] = useState<JobSnapshot | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  async function refresh(base = apiUrl) {
    const response = await fetch(`${base.replace(/\/+$/, '')}/status`, {
      headers: token ? { 'X-Medeia-Token': token } : {},
    })
    const data = await response.json()
    if (!response.ok || data.ok === false) throw new Error(data.error || 'API is not reachable')
    setOnline(true)
    setAuthRequired(Boolean(data.auth))
    const catalog = await fetch(`${base.replace(/\/+$/, '')}/catalog`, {
      headers: token ? { 'X-Medeia-Token': token } : {},
    }).then((response) => response.json())
    const pluginList: PluginInfo[] = Array.isArray(catalog.plugins) ? catalog.plugins : []
    setPlugins(pluginList)
    setActions(Array.isArray(catalog.actions) ? catalog.actions : [])
    setCommands(Array.isArray(catalog.commands) ? catalog.commands : [])
    const findInstances = (name: string) => pluginList.find((item) => item.name === name)?.instances || []
    setInstance((current) => {
      const list = findInstances(plugin)
      if (current && list.includes(current)) return current
      return list[0] || data.instance || current || 'rpi'
    })
    setPipePlugin((current) => {
      if (pluginList.some((item) => item.name === current)) return current
      if (pluginList.some((item) => item.name === 'hydrusnetwork')) return 'hydrusnetwork'
      return pluginList[0]?.name || current
    })
    setPipeInstance((current) => {
      const list = findInstances(pipePlugin)
      if (current && list.includes(current)) return current
      return list[0] || current || data.instance || 'rpi'
    })
  }

  useEffect(() => { void refresh().catch(() => setOnline(false)) }, [])
  useEffect(() => { setCommand('') }, [action, plugin, instance, query, url])

  function saveConnection() {
    localStorage.setItem(STORAGE_KEY, apiUrl.trim())
    localStorage.setItem('medeia_api_token', token)
    setError('')
    void refresh(apiUrl.trim()).catch((err) => {
      setOnline(false)
      setError(err instanceof Error ? err.message : String(err))
    })
  }

  async function stopApi() {
    if (!window.confirm('Stop the Medeia API server?')) return
    setError('')
    try {
      const response = await fetch(`${apiUrl.replace(/\/+$/, '')}/shutdown`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { 'X-Medeia-Token': token } : {}),
        },
        body: '{}',
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || data.ok === false) {
        throw new Error(data.error || `Stop failed (${response.status})`)
      }
      setOnline(false)
      setJob(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  function instancesFor(name: string) {
    return plugins.find((item) => item.name === name)?.instances || []
  }

  function handlePluginChange(name: string) {
    setPlugin(name)
    const list = instancesFor(name)
    setInstance(list[0] || '')
  }

  function handlePipePluginChange(name: string) {
    setPipePlugin(name)
    const list = instancesFor(name)
    setPipeInstance(list[0] || '')
  }

  const instanceChoices = instancesFor(plugin)

  function builtCommand() {
    const quoted = (value: string) => `"${value.replace(/"/g, '')}"`
    if (action === 'search') {
      return `file -search ${quoted(query)}${plugin ? ` -plugin ${plugin}` : ''}${instance ? ` -instance ${quoted(instance)}` : ''}`
    }
    if (action === 'download') {
      return `file -download -url ${quoted(url)}${plugin ? ` -plugin ${plugin}` : ''}${instance ? ` -instance ${quoted(instance)}` : ''}`
    }
    return `file -download -url ${quoted(url)} | file -add -plugin ${plugin || 'hydrusnetwork'}${instance ? ` -instance ${quoted(instance)}` : ''}`
  }

  async function runProbe() {
    setBusy('probe')
    setError('')
    setTable(null)
    setPipeIndex(null)
    try {
      const data = await postApi(apiUrl, '/probe', { url }, token)
      setProbe(data)
      setUrl(data.url || url)
      setCommand(builtCommand())
    } catch (err) {
      setProbe(null)
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  function detailTarget() {
    const target = table?.details?.target
    if (target?.hash && target.instance) return target
    const hash = table?.details?.fields.find((field) => field.label === 'Hash')?.value || ''
    const instanceName = table?.details?.fields.find((field) => field.label === 'Instance')?.value || instance
    return { hash, instance: instanceName }
  }

  async function editTags(action: 'add' | 'delete' | 'replace', tags: string[], oldTag = '') {
    const target = detailTarget()
    setBusy('tags')
    setError('')
    try {
      const data = await postApi(apiUrl, '/tags', {
        action,
        hash: target.hash,
        instance: target.instance,
        tags,
        old: oldTag,
        new: tags[0] || '',
      }, token)
      setTable(resultTable(data))
      setTagDraft('')
      setEditingTag('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  async function awaitJob(start: JobSnapshot) {
    setJob(start)
    let snapshot = start
    while (snapshot.status === 'queued' || snapshot.status === 'running') {
      await new Promise((resolve) => window.setTimeout(resolve, 400))
      let response: Response
      try {
        response = await fetch(`${apiUrl.replace(/\/+$/, '')}/job/${snapshot.job_id}`, {
          headers: token ? { 'X-Medeia-Token': token } : {},
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        setJob({ ...snapshot, status: 'failed', error: message, status_text: message })
        throw new Error(message)
      }
      const next = await response.json().catch(() => ({}))
      if (!response.ok) {
        const message = next.error || `Job request failed (${response.status})`
        setJob({ ...snapshot, status: 'failed', error: message, status_text: message })
        throw new Error(message)
      }
      snapshot = next as JobSnapshot
      setJob(snapshot)
    }
    if (snapshot.status === 'failed') {
      throw new Error(snapshot.error || snapshot.result?.title || 'Pipeline failed')
    }
    if (snapshot.result) {
      setTable(resultTable(snapshot.result))
      setPipeIndex(null)
    }
    return snapshot
  }

  async function runPipe() {
    if (!pipeIndex) return
    setBusy('run')
    setError('')
    try {
      const start = await postApi(apiUrl, '/pipe', {
        index: pipeIndex,
        action: 'add',
        plugin: pipePlugin,
        instance: pipeInstance,
      }, token)
      setPipeIndex(null)
      await awaitJob(start as JobSnapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  async function selectRow(index: number) {
    setBusy('run')
    setError('')
    try {
      const data = await postApi(apiUrl, '/select', { index }, token)
      setTable(resultTable(data))
      setPipeIndex(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  const builderInfo = commands.find((item) => item.name === builderName) || null
  const builderArgs = (builderInfo?.args || []).filter((arg) => !arg.query_only)

  function selectBuilderCommand(name: string) {
    setBuilderName(name)
    setBuilderValues({})
    setBuilderFlags({})
    setBuilderExtra('')
  }

  function builtFromBuilder() {
    if (!builderInfo) return ''
    const quoted = (value: string) => `"${value.replace(/"/g, '')}"`
    const parts: string[] = [builderInfo.name]
    for (const arg of builderArgs) {
      const token = `-${String(arg.name).replace(/^-+/, '')}`
      if (String(arg.type).toLowerCase() === 'flag') {
        if (builderFlags[arg.name]) parts.push(token)
        continue
      }
      const value = String(builderValues[arg.name] || '').trim()
      if (value) parts.push(token, quoted(value))
    }
    if (builderExtra.trim()) parts.push(builderExtra.trim())
    const body = parts.join(' ')
    const selection = builderSelection.trim()
    if (!selection) return body
    return selection.endsWith('|') ? `${selection} ${body}` : `${selection} | ${body}`
  }

  async function runBuilt() {
    const built = builtFromBuilder()
    if (!built) return
    setCommand(built)
    setBusy('run')
    setError('')
    try {
      const start = await postApi(apiUrl, '/run', { command: built }, token)
      await awaitJob(start as JobSnapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }

  async function runCommand() {
    setBusy('run')
    setError('')
    try {
      const start = await postApi(apiUrl, '/run', { command: command || builtCommand() }, token)
      await awaitJob(start as JobSnapshot)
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
        Talks to the Medeia API plugin. Enable it on the server with plugin.api.enabled and keep it running with <code>python -m plugins.api</code> (no REPL window needed), then use the host and port here.
      </Typography>
      {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
          <TextField size="small" label="API URL" value={apiUrl} onChange={(event) => setApiUrl(event.target.value)} fullWidth />
          <TextField size="small" label="Token" value={token} onChange={(event) => setToken(event.target.value)} sx={{ minWidth: 180 }} />
          <Button variant="outlined" onClick={saveConnection}>Connect</Button>
          <Button variant="outlined" color="error" onClick={stopApi} disabled={!online}>Stop API</Button>
        </Stack>
        <Typography variant="caption" color={online ? 'success.main' : 'text.secondary'}>
          {online ? `Connected. ${plugins.length} plugins.${authRequired ? ' Token required.' : ''}` : 'Not connected. Start Medeia with the API plugin enabled, then Connect.'}
        </Typography>
      </Paper>
      <Paper sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mb: 1 }}>
          <TextField select size="small" label="Action" value={action} onChange={(event) => setAction(event.target.value)} sx={{ minWidth: 180 }}>
            {(actions.length ? actions : [{ id: 'search', flag: '-search', label: 'Search' }, { id: 'download', flag: '-download', label: 'Download' }, { id: 'add', flag: '-add', label: 'Add to store' }]).map((item) => (
              <MenuItem key={item.id} value={item.id}>{item.label} ({item.flag})</MenuItem>
            ))}
          </TextField>
          <TextField select size="small" label="Plugin" value={plugin} onChange={(event) => handlePluginChange(event.target.value)} sx={{ minWidth: 220 }}>
            <MenuItem value="">Any</MenuItem>
            {plugins.map((item) => <MenuItem key={item.name} value={item.name}>{item.name}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Instance" value={instance} onChange={(event) => setInstance(event.target.value)} sx={{ minWidth: 180 }}>
            <MenuItem value="">None</MenuItem>
            {instanceChoices.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
          </TextField>
        </Stack>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
          <TextField size="small" label="Query" value={query} onChange={(event) => setQuery(event.target.value)} fullWidth disabled={action !== 'search'} />
          <TextField size="small" label="URL" value={url} onChange={(event) => setUrl(event.target.value)} fullWidth />
          <Button variant="outlined" onClick={runProbe} disabled={!online || !url || busy === 'probe'}>
            {busy === 'probe' ? 'Probing…' : 'Probe'}
          </Button>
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
          {probe.warning ? <Alert severity="warning" sx={{ mt: 1.5 }}>{probe.warning}</Alert> : null}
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
      <Paper sx={{ p: 2, mb: 2 }}>
        <Typography variant="subtitle1" sx={{ mb: 0.5 }}>Command builder</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Build any CLI cmdlet with its options; Use command copies it into the pipeline box.
        </Typography>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
          <TextField select size="small" label="Command" value={builderName} onChange={(event) => selectBuilderCommand(event.target.value)} sx={{ minWidth: 280 }}>
            <MenuItem value="">Choose a command…</MenuItem>
            {commands.map((item) => (
              <MenuItem key={item.name} value={item.name}>
                {item.name}{item.summary ? ` — ${item.summary}` : ''}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            label="Pipe selection (optional)"
            placeholder="@1 |"
            value={builderSelection}
            onChange={(event) => setBuilderSelection(event.target.value)}
            sx={{ minWidth: 180 }}
          />
        </Stack>
        {builderInfo ? (
          <>
            <Typography variant="body2" sx={{ mt: 1.5 }}>{builderInfo.summary}</Typography>
            {builderInfo.usage ? (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontFamily: 'monospace', wordBreak: 'break-all' }}>
                {builderInfo.usage}
              </Typography>
            ) : null}
            {builderArgs.length ? (
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5, mt: 1.5 }}>
                {builderArgs.map((arg) => {
                  const key = arg.name
                  const label = `${String(key).replace(/^-+/, '')}${arg.required ? ' *' : ''}${arg.variadic ? ' (list)' : ''}`
                  if (String(arg.type).toLowerCase() === 'flag') {
                    return (
                      <FormControlLabel
                        key={key}
                        control={
                          <Checkbox
                            size="small"
                            checked={Boolean(builderFlags[key])}
                            onChange={(event) => setBuilderFlags((prev) => ({ ...prev, [key]: event.target.checked }))}
                          />
                        }
                        label={label}
                      />
                    )
                  }
                  if (arg.choices?.length) {
                    return (
                      <TextField
                        key={key}
                        select
                        size="small"
                        label={label}
                        value={builderValues[key] || ''}
                        onChange={(event) => setBuilderValues((prev) => ({ ...prev, [key]: event.target.value }))}
                        helperText={arg.description}
                      >
                        <MenuItem value="">(none)</MenuItem>
                        {arg.choices.map((choice) => <MenuItem key={choice} value={choice}>{choice}</MenuItem>)}
                      </TextField>
                    )
                  }
                  return (
                    <TextField
                      key={key}
                      size="small"
                      label={label}
                      value={builderValues[key] || ''}
                      onChange={(event) => setBuilderValues((prev) => ({ ...prev, [key]: event.target.value }))}
                      helperText={arg.description}
                      multiline={key === 'query'}
                      minRows={key === 'query' ? 2 : undefined}
                    />
                  )
                })}
              </Box>
            ) : null}
            <TextField
              size="small"
              label="Extra arguments"
              placeholder='quoted positional values or flags'
              value={builderExtra}
              onChange={(event) => setBuilderExtra(event.target.value)}
              sx={{ mt: 1.5 }}
              fullWidth
              helperText="Appended verbatim, e.g. a tag list or leaf command value."
            />
            {builderInfo.examples?.length ? (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1, wordBreak: 'break-all' }}>
                Examples: {builderInfo.examples.slice(0, 3).join('   •   ')}
              </Typography>
            ) : null}
            <Box component="pre" sx={{ mt: 1.5, mb: 0, p: 1, bgcolor: 'action.hover', fontSize: 12, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
              {builtFromBuilder()}
            </Box>
            <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
              <Button variant="outlined" onClick={() => setCommand(builtFromBuilder())} disabled={!builtFromBuilder()}>Use command</Button>
              <Button variant="contained" onClick={() => void runBuilt()} disabled={!online || !builtFromBuilder() || busy === 'run'}>Run</Button>
            </Stack>
          </>
        ) : null}
      </Paper>
      <Paper sx={{ p: 2 }}>
        <TextField label="CLI pipeline" value={command || builtCommand()} onChange={(event) => setCommand(event.target.value)} fullWidth multiline minRows={2} sx={{ mb: 1 }} />
        <Button variant="contained" onClick={runCommand} disabled={!online || !(command || builtCommand()) || busy === 'run'}>
          {busy === 'run' ? 'Running…' : 'Run on Medeia'}
        </Button>
        {job ? (
          <Box sx={{ mt: 2 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {job.status === 'completed' ? 'Pipeline complete' : job.status === 'failed' ? 'Pipeline failed' : `Pipeline: ${job.status_text || job.status}`}
              </Typography>
              <Typography variant="caption" color="text.secondary">{job.percent}%</Typography>
            </Stack>
            <LinearProgress
              variant="determinate"
              value={job.percent}
              color={job.status === 'failed' ? 'error' : job.status === 'completed' ? 'success' : 'primary'}
              sx={{ my: 1 }}
            />
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: job.stages.length ? 1.5 : 0, wordBreak: 'break-all' }}>
              {job.command}
            </Typography>
            {job.stages.map((stage) => (
              <Box key={stage.index} sx={{ mb: 1 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Chip
                    size="small"
                    label={stage.label}
                    color={stage.state === 'done' ? 'success' : stage.state === 'failed' ? 'error' : stage.state === 'running' ? 'primary' : 'default'}
                    variant={stage.state === 'running' ? 'filled' : 'outlined'}
                  />
                  <Typography variant="caption" color="text.secondary">
                    {stage.status || stage.state}
                    {stage.state === 'running' && !stage.status ? ` ${stage.percent}%` : ''}
                  </Typography>
                </Stack>
                {stage.state === 'running' ? <LinearProgress variant="determinate" value={stage.percent} sx={{ mt: 0.5 }} /> : null}
              </Box>
            ))}
            {job.transfers.map((transfer) => (
              <Typography key={transfer.label} variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                {transfer.label}: {transfer.percent}%{transfer.total ? ` (${transfer.completed}/${transfer.total})` : ''}
              </Typography>
            ))}
            {job.status === 'failed' && job.error ? <Alert severity="error" sx={{ mt: 1 }}>{job.error}</Alert> : null}
          </Box>
        ) : null}
        {table?.details?.fields?.length || table?.details?.namespace_tags?.length || table?.details?.freeform_tags?.length ? (
          <Paper variant="outlined" sx={{ mt: 2, p: 2 }}>
            <Typography variant="subtitle1" sx={{ mb: 1 }}>{table.details.title || 'Item Details'}</Typography>
            <Table size="small">
              <TableBody>
                {table.details.fields.map((field) => (
                  <TableRow key={field.label}>
                    <TableCell sx={{ width: 140, fontWeight: 600 }}>{field.label}</TableCell>
                    <TableCell>
                      {field.links?.length ? field.links.map((link) => (
                        <Link key={link.href} href={link.href} sx={{ display: 'block' }} onClick={(event) => { event.preventDefault(); void openHydrusFile(link.href, servers) }}>{link.label}</Link>
                      )) : field.href ? (
                        <Link href={field.href} onClick={(event) => { event.preventDefault(); void openHydrusFile(field.href || field.value, servers) }}>{field.value}</Link>
                      ) : field.value}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {table.details.tag_groups?.map((group) => (
              <Stack key={group.namespace} direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1.5, alignItems: 'center' }}>
                <Typography variant="caption" sx={{ minWidth: 72, fontWeight: 700 }}>{group.namespace}</Typography>
                {group.values.map((value) => {
                  const full = `${group.namespace}:${value}`
                  const editable = Boolean(table.details?.capabilities?.tags)
                  return (
                    <Chip
                      key={full}
                      size="small"
                      label={value}
                      onClick={editable ? () => { setEditingTag(full); setTagDraft(full) } : undefined}
                      onDelete={editable ? () => void editTags('delete', [full]) : undefined}
                    />
                  )
                })}
              </Stack>
            ))}
            {table.details.tags?.length ? (
              <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1.5 }}>
                {table.details.tags.map((tag) => {
                  const editable = Boolean(table.details?.capabilities?.tags)
                  return (
                    <Chip
                      key={tag}
                      size="small"
                      variant="outlined"
                      label={tag}
                      onClick={editable ? () => { setEditingTag(tag); setTagDraft(tag) } : undefined}
                      onDelete={editable ? () => void editTags('delete', [tag]) : undefined}
                    />
                  )
                })}
              </Stack>
            ) : null}
            {table.details.capabilities?.tags ? <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 2 }}>
              <TextField size="small" label={editingTag ? `Replace ${editingTag}` : 'Add tag'} placeholder="namespace:value" value={tagDraft} onChange={(event) => setTagDraft(event.target.value)} fullWidth />
              <Button variant="contained" disabled={!tagDraft || busy === 'tags'} onClick={() => void editTags(editingTag ? 'replace' : 'add', [tagDraft], editingTag)}>
                {editingTag ? 'Replace' : 'Add'}
              </Button>
              {editingTag ? <Button onClick={() => { setEditingTag(''); setTagDraft('') }}>Cancel</Button> : null}
            </Stack> : null}
          </Paper>
        ) : null}
        {table?.columns?.length && !table.details?.fields?.length ? (
          <Table size="small" sx={{ mt: 2 }}>
            <TableHead>
              <TableRow>
                {table.columns.map((column) => <TableCell key={column}>{column}</TableCell>)}
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {table.rows.map((row, index) => (
                <TableRow key={index}>
                  {row.map((cell, cellIndex) => <TableCell key={cellIndex}>{cell}</TableCell>)}
                  <TableCell>
                    <Button
                      size="small"
                      variant={table.actions[index]?.pipe ? 'contained' : 'outlined'}
                      disabled={busy === 'run'}
                      onClick={() => {
                        if (table.actions[index]?.pipe) setPipeIndex(index + 1)
                        else void selectRow(index + 1)
                      }}
                    >
                      {table.actions[index]?.label || 'Open'}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
        {table?.columns?.length && !table.details?.fields?.length && !table.rows.length ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>No rows returned.</Typography>
        ) : null}
        {pipeIndex ? (() => {
          const pipeInstances = instancesFor(pipePlugin)
          return (
            <Paper variant="outlined" sx={{ mt: 2, p: 2 }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>Add row #{pipeIndex} to store</Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <TextField select size="small" label="Plugin" value={pipePlugin} onChange={(event) => handlePipePluginChange(event.target.value)} sx={{ minWidth: 200 }}>
                  {plugins.map((item) => <MenuItem key={item.name} value={item.name}>{item.name}</MenuItem>)}
                </TextField>
                {pipeInstances.length ? (
                  <TextField select size="small" label="Instance" value={pipeInstance} onChange={(event) => setPipeInstance(event.target.value)} sx={{ minWidth: 180 }}>
                    {pipeInstances.map((name) => <MenuItem key={name} value={name}>{name}</MenuItem>)}
                  </TextField>
                ) : (
                  <TextField size="small" label="Instance" value={pipeInstance} onChange={(event) => setPipeInstance(event.target.value)} sx={{ minWidth: 180 }} />
                )}
                <Button variant="contained" disabled={busy === 'run'} onClick={() => void runPipe()}>Add</Button>
                <Button onClick={() => setPipeIndex(null)}>Cancel</Button>
              </Stack>
            </Paper>
          )
        })() : null}
      </Paper>
    </Box>
  )
}
