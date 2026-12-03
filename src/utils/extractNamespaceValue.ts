import { normalizeHydrusTag } from '../api/hydrusMetadata'

export function extractNamespaceValue(tags: string[] | null | undefined, namespace: string): string | null {
  if (!tags || !Array.isArray(tags)) return null
  const prefix = `${namespace.toLowerCase()}:`
  let bestValue = ''

  for (const rawTag of tags) {
    if (typeof rawTag !== 'string') continue
    const tag = normalizeHydrusTag(rawTag)
    if (!tag.toLowerCase().startsWith(prefix)) continue

    const value = tag.slice(prefix.length).replace(/_/g, ' ').trim()
    if (value.length > bestValue.length) bestValue = value
  }

  return bestValue || null
}
