import type { Track } from '../types'
import { isBookMimeType } from './bookDetection'
import { buildExternalPlayerMetadata } from './trackMetadata'

const NON_PLAYABLE_MEDIA_KINDS = new Set(['books', 'image', 'application'])

export const VIDEO_URL_PATTERN = /\.(m3u8|mp4|webm|ogv|mov|mkv|avi|wmv)$/i
export const AUDIO_URL_PATTERN = /\.(mp3|m4a|aac|flac|wav|ogg|opus|oga|wma)$/i

export type ExternalPlayerTarget = {
  href: string
  appName: string
}

export function normalizeMimeForPlaybackCheck(mimeType?: string) {
  return (mimeType || '').trim().toLowerCase()
}

export function isVideoMediaTrack(track: Track) {
  if (track.isVideo) return true
  const mimeType = normalizeMimeForPlaybackCheck(track.mimeType)
  if (mimeType.startsWith('video/') || mimeType.includes('mpegurl')) return true
  return VIDEO_URL_PATTERN.test(track.url)
}

export function isPlayableMediaTrack(track: Track) {
  if (track.mediaKind && NON_PLAYABLE_MEDIA_KINDS.has(track.mediaKind)) return false

  const mimeType = normalizeMimeForPlaybackCheck(track.mimeType)
  if (isBookMimeType(mimeType)) return false
  if (isVideoMediaTrack(track)) return true
  if (mimeType.startsWith('audio/') || track.isVideo === false) return true
  if (AUDIO_URL_PATTERN.test(track.url)) return true

  // Hydrus file URLs have no extension; only probe media sections, never books/images/apps.
  const kindAllowsProbe = !track.mediaKind || track.mediaKind === 'all' || track.mediaKind === 'audio' || track.mediaKind === 'video'
  if (kindAllowsProbe && /\/get_files\/file(?:\?|$)/i.test(track.url)) return true
  return false
}

function buildIntentStringExtra(key: string, value?: string) {
  const trimmed = (value || '').trim()
  if (!trimmed) return ''
  return `;S.${key}=${encodeURIComponent(trimmed)}`
}

export function buildVlcStreamUrl(track: Track) {
  const metadata = buildExternalPlayerMetadata(track)
  const url = `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(track.url)}`
  const fileName = metadata.title
  if (!fileName) return url
  return `${url}&filename=${encodeURIComponent(fileName)}`
}

export function buildAndroidMpvIntentUrl(track: Track) {
  try {
    const metadata = buildExternalPlayerMetadata(track)
    const url = new URL(track.url)
    const scheme = url.protocol.replace(':', '') || 'https'
    const intentPath = `${url.host}${url.pathname}${url.search}`
    const mimeType = track.isVideo || normalizeMimeForPlaybackCheck(track.mimeType).startsWith('video/')
      ? 'video/*'
      : normalizeMimeForPlaybackCheck(track.mimeType).startsWith('audio/')
        ? 'audio/*'
        : 'video/any'

    return `intent://${intentPath}#Intent;scheme=${scheme};package=is.xyz.mpv;action=android.intent.action.VIEW;type=${mimeType}${buildIntentStringExtra('title', metadata.title)}${buildIntentStringExtra('artist', metadata.artist)}${buildIntentStringExtra('album', metadata.album)};end`
  } catch {
    return track.url
  }
}

export const MEDEIA_EXTENSION_ID = 'mkocmimaopednlkdnfdedaaphnkhijab'

type MedeiaPlayResponse = { ok?: boolean; error?: string }

type ChromeRuntime = {
  sendMessage: (
    extensionId: string,
    message: unknown,
    callback: (response: MedeiaPlayResponse) => void,
  ) => void
  lastError?: { message?: string }
}

function medeiaRuntime(): ChromeRuntime | null {
  const runtime = (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime
  if (!runtime || typeof runtime.sendMessage !== 'function') return null
  return runtime
}

export async function playViaMedeiaExtension(track: Track, action: 'play' | 'queue' = 'play') {
  const metadata = buildExternalPlayerMetadata(track)
  const message = {
    type: action,
    url: track.url,
    title: metadata.title || track.title || '',
  }
  const runtime = medeiaRuntime()
  let response: MedeiaPlayResponse | null = null
  if (runtime) {
    try {
      response = await new Promise<MedeiaPlayResponse>((resolve, reject) => {
        runtime.sendMessage(MEDEIA_EXTENSION_ID, message, (reply) => {
          const error = runtime.lastError?.message
          if (error) {
            reject(new Error(error))
            return
          }
          resolve(reply || {})
        })
      })
    } catch {
      response = null
    }
  }
  if (response?.ok) return
  // A page hosted on another machine cannot message the extension. The protocol
  // handler runs on this computer and starts mpv here.
  const href = `medeia-macina://play?action=${encodeURIComponent(message.type)}&title=${encodeURIComponent(message.title)}&url=${encodeURIComponent(message.url)}`
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.src = href
  document.body.appendChild(frame)
  window.setTimeout(() => frame.remove(), 1500)
}

export function getPreferredExternalPlayer(
  track: Track,
  platform: { isAppleMobileOrTablet: boolean; isAndroidMobileOrTablet: boolean },
): ExternalPlayerTarget {
  if (platform.isAppleMobileOrTablet) {
    return { href: buildVlcStreamUrl(track), appName: 'VLC' }
  }

  if (platform.isAndroidMobileOrTablet) {
    return { href: buildAndroidMpvIntentUrl(track), appName: 'mpv' }
  }

  return { href: track.url, appName: 'Medeia-Macina' }
}
