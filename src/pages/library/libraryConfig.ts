import type { MediaSection } from '../../types'

export type LibraryView = 'tracks' | 'albums' | 'artists' | 'text' | 'data'
export type LibraryLayoutId = 'grid' | 'table' | 'nested-catalog'

export type SectionSubgroup = {
  id: string
  label: string
  typeTag?: string
}

export const SECTION_SUBGROUPS: Partial<Record<MediaSection, SectionSubgroup[]>> = {
  audio: [
    { id: 'music', label: 'Music' },
    { id: 'audiobooks', label: 'Books', typeTag: 'audiobook' },
  ],
}

export function getSectionSubgroups(section: MediaSection) {
  return SECTION_SUBGROUPS[section] || []
}

export function getDefaultSubsection(section: MediaSection) {
  const groups = getSectionSubgroups(section)
  return groups.find((item) => !item.typeTag) || groups[0]
}

export function getSubsection(section: MediaSection, subsectionId?: string) {
  const groups = getSectionSubgroups(section)
  if (!groups.length) return undefined
  return groups.find((item) => item.id === subsectionId) || getDefaultSubsection(section)
}

export function browsePageId(section: MediaSection, subsectionId?: string) {
  const subsection = getSubsection(section, subsectionId)
  const fallback = getDefaultSubsection(section)
  if (!subsection || !fallback || subsection.id === fallback.id) return section
  return `${section}:${subsection.id}`
}

export function parseBrowsePage(id: string): { section: MediaSection; subsectionId?: string } | null {
  const [sectionId, subsectionId] = id.split(':')
  if (!sectionId || !(sectionId in SECTION_CONFIG)) return null
  const section = sectionId as MediaSection
  const subsection = getSubsection(section, subsectionId)
  return { section, subsectionId: subsection?.id }
}

export const SECTION_CONFIG: Record<MediaSection, { label: string; systemPredicate?: string; views: Array<{ id: LibraryView; label: string; layout?: LibraryLayoutId }> }> = {
  all: {
    label: 'All Files',
    views: [
      { id: 'tracks', label: 'All Files' },
    ],
  },
  audio: {
    label: 'Audio',
    systemPredicate: 'system:filetype = audio',
    views: [
      { id: 'tracks', label: 'Tracks', layout: 'nested-catalog' },
      { id: 'albums', label: 'Albums' },
      { id: 'artists', label: 'Artists' },
    ],
  },
  video: {
    label: 'Video',
    systemPredicate: 'system:filetype = video',
    views: [
      { id: 'artists', label: 'Series' },
      { id: 'albums', label: 'Season' },
      { id: 'tracks', label: 'Episode', layout: 'nested-catalog' },
    ],
  },
  image: {
    label: 'Image',
    systemPredicate: 'system:filetype = image',
    views: [
      { id: 'tracks', label: 'Images' },
      { id: 'albums', label: 'Albums' },
    ],
  },
  application: {
    label: 'Applications',
    systemPredicate: 'system:filetype = application',
    views: [
      { id: 'tracks', label: 'Applications' },
      { id: 'text', label: 'Text' },
      { id: 'data', label: 'Data' },
    ],
  },
  books: {
    label: 'Books',
    views: [
      { id: 'tracks', label: 'Title' },
      { id: 'albums', label: 'Series' },
      { id: 'artists', label: 'Author' },
    ],
  },
}
