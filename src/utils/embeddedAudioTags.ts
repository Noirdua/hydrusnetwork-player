export type EmbeddedAudioTags = {
  title?: string
  artist?: string
  album?: string
  trackNumber?: string
}

function decodeText(bytes: Uint8Array, encoding: number) {
  if (bytes.length === 0) return ''
  try {
    if (encoding === 1 || encoding === 2) {
      const littleEndian = encoding === 1 && bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe
      const bigEndianBom = encoding === 1 && bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff
      const start = encoding === 1 && (littleEndian || bigEndianBom) ? 2 : 0
      const view = new DataView(bytes.buffer, bytes.byteOffset + start, bytes.byteLength - start)
      let text = ''
      for (let index = 0; index + 1 < view.byteLength; index += 2) {
        const code = encoding === 2 || bigEndianBom ? view.getUint16(index, false) : view.getUint16(index, true)
        if (code === 0) break
        text += String.fromCharCode(code)
      }
      return text.trim()
    }

    const decoder = new TextDecoder(encoding === 3 ? 'utf-8' : 'iso-8859-1')
    return decoder.decode(bytes).replace(/\u0000/g, '').trim()
  } catch {
    return ''
  }
}

function syncsafeSize(bytes: Uint8Array, offset: number) {
  return ((bytes[offset] & 0x7f) << 21)
    | ((bytes[offset + 1] & 0x7f) << 14)
    | ((bytes[offset + 2] & 0x7f) << 7)
    | (bytes[offset + 3] & 0x7f)
}

function uint32(bytes: Uint8Array, offset: number) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0
}

function uint24(bytes: Uint8Array, offset: number) {
  return (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2]
}

function readTextFrame(frame: Uint8Array) {
  if (frame.length < 2) return ''
  return decodeText(frame.subarray(1), frame[0])
}

function assignFrame(tags: EmbeddedAudioTags, id: string, value: string) {
  if (!value) return
  if ((id === 'TIT2' || id === 'TT2') && !tags.title) tags.title = value
  if ((id === 'TPE1' || id === 'TP1') && !tags.artist) tags.artist = value
  if ((id === 'TALB' || id === 'TAL') && !tags.album) tags.album = value
  if ((id === 'TRCK' || id === 'TRK') && !tags.trackNumber) tags.trackNumber = value.split('/')[0]
}

function readId3v2(bytes: Uint8Array, tags: EmbeddedAudioTags) {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return
  const version = bytes[3]
  if (version < 2 || version > 4) return
  const flags = bytes[5]
  let offset = 10
  const tagSize = Math.min(bytes.length, 10 + syncsafeSize(bytes, 6))
  if (flags & 0x40) {
    if (offset + 4 > tagSize) return
    const extendedSize = version === 4 ? syncsafeSize(bytes, offset) : uint32(bytes, offset)
    offset += version === 4 ? extendedSize : extendedSize + 4
  }

  const frameHeaderSize = version === 2 ? 6 : 10
  while (offset + frameHeaderSize <= tagSize) {
    if (bytes[offset] === 0) break
    const id = String.fromCharCode(...bytes.subarray(offset, offset + (version === 2 ? 3 : 4)))
    if (!/^[A-Z0-9]+$/.test(id)) break
    const size = version === 2
      ? uint24(bytes, offset + 3)
      : version === 4
        ? syncsafeSize(bytes, offset + 4)
        : uint32(bytes, offset + 4)
    const dataStart = offset + frameHeaderSize
    if (size <= 0 || dataStart + size > tagSize) break
    if (id.startsWith('T') && id !== 'TXXX') assignFrame(tags, id, readTextFrame(bytes.subarray(dataStart, dataStart + size)))
    offset = dataStart + size
  }
}

function readId3v1(bytes: Uint8Array, tags: EmbeddedAudioTags) {
  if (bytes.length < 128) return
  const start = bytes.length - 128
  if (bytes[start] !== 0x54 || bytes[start + 1] !== 0x41 || bytes[start + 2] !== 0x47) return
  const text = (offset: number, length: number) => decodeText(bytes.subarray(start + offset, start + offset + length), 0)
  if (!tags.title) tags.title = text(3, 30) || undefined
  if (!tags.artist) tags.artist = text(33, 30) || undefined
  if (!tags.album) tags.album = text(63, 30) || undefined
  if (!tags.trackNumber && bytes[start + 125] === 0 && bytes[start + 126] > 0) tags.trackNumber = String(bytes[start + 126])
}

function readFlac(bytes: Uint8Array, tags: EmbeddedAudioTags) {
  if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'fLaC') return
  let offset = 4
  while (offset + 4 <= bytes.length) {
    const header = bytes[offset]
    const isLast = (header & 0x80) !== 0
    const type = header & 0x7f
    const size = uint24(bytes, offset + 1)
    const start = offset + 4
    if (start + size > bytes.length) return
    if (type === 4) {
      const block = bytes.subarray(start, start + size)
      const view = new DataView(block.buffer, block.byteOffset, block.byteLength)
      if (block.byteLength < 8) return
      const vendorLength = view.getUint32(0, true)
      let cursor = 4 + vendorLength
      if (cursor + 4 > block.byteLength) return
      const count = view.getUint32(cursor, true)
      cursor += 4
      for (let index = 0; index < count && cursor + 4 <= block.byteLength; index += 1) {
        const length = view.getUint32(cursor, true)
        cursor += 4
        if (cursor + length > block.byteLength) return
        const comment = new TextDecoder().decode(block.subarray(cursor, cursor + length))
        cursor += length
        const separator = comment.indexOf('=')
        if (separator <= 0) continue
        const key = comment.slice(0, separator).trim().toLowerCase()
        const value = comment.slice(separator + 1).trim()
        if (key === 'title') assignFrame(tags, 'TIT2', value)
        if (key === 'artist') assignFrame(tags, 'TPE1', value)
        if (key === 'album') assignFrame(tags, 'TALB', value)
        if (key === 'tracknumber') assignFrame(tags, 'TRCK', value)
      }
    }
    offset = start + size
    if (isLast) break
  }
}

export function readEmbeddedAudioTags(bytes: Uint8Array): EmbeddedAudioTags {
  const tags: EmbeddedAudioTags = {}
  readId3v2(bytes, tags)
  readId3v1(bytes, tags)
  readFlac(bytes, tags)
  return tags
}

export function hasEmbeddedAudioTags(tags: EmbeddedAudioTags | null | undefined) {
  return Boolean(tags?.title || tags?.artist || tags?.album || tags?.trackNumber)
}

export async function fetchEmbeddedAudioTags(url: string, signal?: AbortSignal): Promise<EmbeddedAudioTags | null> {
  const response = await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-131071' }, signal })
  if (!response.ok && response.status !== 206) return null
  const contentLength = Number(response.headers.get('content-length') || '')
  if (response.status === 200 && Number.isFinite(contentLength) && contentLength > 262144) {
    try { await response.body?.cancel() } catch {}
    return null
  }

  const buffer = await response.arrayBuffer()
  const head = new Uint8Array(buffer.byteLength > 131072 ? buffer.slice(0, 131072) : buffer)
  const tags = readEmbeddedAudioTags(head)
  if (tags.title || signal?.aborted) return tags

  try {
    const tail = await fetch(url, { method: 'GET', headers: { Range: 'bytes=-128' }, signal })
    if (tail.ok || tail.status === 206) {
      readId3v1(new Uint8Array(await tail.arrayBuffer()), tags)
    }
  } catch {
    // The leading metadata is enough when the server rejects a tail range.
  }
  return tags
}
