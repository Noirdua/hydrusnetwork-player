import React, { Suspense, lazy, useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { type UiPreferences, loadUiPreferences, saveUiPreferences } from './appPreferences'
import Library from './pages/Library'
import Header from './components/Header'
import Sidebar from './components/Sidebar'
import DownloadsOverlay from './components/DownloadsOverlay'
import MediaPlayerOverlay from './components/MediaPlayerOverlay'
import DownloadsPage from './pages/DownloadsPage'
import ErrorBoundary from './components/ErrorBoundary'
import StartupLibraryCacheSync from './components/StartupLibraryCacheSync'
import { Box, CssBaseline, useMediaQuery } from '@mui/material'
import { ThemeProvider } from '@mui/material/styles'
import { ACTIVE_KEY, STORAGE_KEY, ServersProvider, useServers } from './context/ServersContext'
import { getEnvHydrusDefaults } from './envDefaults'
import { useDownloadManager } from './hooks/useDownloadManager'
import { useExternalPlayback } from './hooks/useExternalPlayback'
import { createAppTheme } from './themes'
import type { MediaSection, Track } from './types'
import { parseBrowsePage } from './pages/library/libraryConfig'
import { getDevicePlatform } from './utils/devicePlatform'

const devicePlatform = getDevicePlatform()

const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const MedeiaPage = lazy(() => import('./pages/MedeiaPage'))
const DevErrorPanel = lazy(() => import('./components/DevErrorPanel'))

function getInitialActivePage(): MediaSection | 'settings' | 'downloads' {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) && parsed.length > 0 ? 'all' : 'settings'
    }
  } catch {
    // fall through to env defaults
  }

  // A server seeded from Vite env is not in localStorage yet, so don't force Settings.
  return getEnvHydrusDefaults().host ? 'all' : 'settings'
}

function ServerPresenceGuard({ activePage, onRequireSettings }: { activePage: string; onRequireSettings: () => void }) {
  const { servers } = useServers()
  const hasServers = servers.length > 0

  useEffect(() => {
    if (!hasServers && activePage !== 'settings' && activePage !== 'medeia') {
      onRequireSettings()
    }
    if (!hasServers) {
      try { localStorage.removeItem(ACTIVE_KEY) } catch { /* ignore */ }
    }
  }, [hasServers, activePage, onRequireSettings])

  return null
}

function App() {
  const [uiPreferences, setUiPreferences] = useState(() => loadUiPreferences())
  const [activePage, setActivePage] = useState<string>(() => getInitialActivePage())
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true)
  const [libraryQuery, setLibraryQuery] = useState('')
  const [playingTrack, setPlayingTrack] = useState<Track | null>(null)
  const [libraryItemCount, setLibraryItemCount] = useState<number | null>(null)

  const theme = useMemo(() => createAppTheme(uiPreferences.appTheme), [uiPreferences.appTheme])
  const { isAppleMobileOrTablet, isAndroidMobileOrTablet } = devicePlatform

  const lastBrowsePageRef = useRef<string>(activePage === 'settings' || activePage === 'downloads' || activePage === 'medeia' ? 'all' : activePage)
  const isDesktopLayout = useMediaQuery(theme.breakpoints.up('md'))

  const { playNow } = useExternalPlayback({
    isAppleMobileOrTablet,
    isAndroidMobileOrTablet,
    mpvLauncherPath: uiPreferences.mpvLauncherPath,
  })
  const {
    downloads,
    activeDownloads,
    isTrackDownloading,
    queueDownload,
    cancelDownload,
    saveDownloadAgain,
    dismissDownload,
    clearFinishedDownloads,
  } = useDownloadManager({ isAppleMobileOrTablet })

  const commitUiPreferences = useCallback((patch: Partial<UiPreferences>) => {
    setUiPreferences((prev) => ({ ...prev, ...patch }))
    saveUiPreferences(patch)
  }, [])

  useEffect(() => {
    if (activePage !== 'settings' && activePage !== 'downloads') {
      lastBrowsePageRef.current = activePage
    }
  }, [activePage])

  const toggleSidebar = useCallback(() => {
    if (isDesktopLayout) {
      setDesktopSidebarOpen((open) => !open)
      return
    }
    setMobileSidebarOpen((open) => !open)
  }, [isDesktopLayout])

  const closeSidebar = useCallback(() => setMobileSidebarOpen(false), [])
  const closeSettings = useCallback(() => setActivePage(lastBrowsePageRef.current), [])
  const handleOpenInAppPlayer = useCallback((track: Track) => setPlayingTrack(track), [])
  const handleClosePlayer = useCallback(() => setPlayingTrack(null), [])
  const handleSidebarNavigate = useCallback((id: string) => {
    if (id === 'settings') setActivePage('settings')
    else if (id === 'downloads') setActivePage('downloads')
    else if (id === 'medeia') setActivePage('medeia')
    else if (parseBrowsePage(id)) setActivePage(id)

    if (!isDesktopLayout) {
      setMobileSidebarOpen(false)
    }
  }, [isDesktopLayout])

  return (
    <ServersProvider>
      <StartupLibraryCacheSync />
      <ServerPresenceGuard activePage={activePage} onRequireSettings={() => setActivePage('settings')} />
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <ErrorBoundary>
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100dvh', overflow: 'hidden', pl: 'env(safe-area-inset-left)', pr: 'env(safe-area-inset-right)' }}>
          <Header
            onToggleSidebar={toggleSidebar}
            searchQuery={libraryQuery}
            onSearchQueryChange={setLibraryQuery}
            searchDisabled={activePage === 'settings' || activePage === 'downloads' || activePage === 'medeia'}
            itemCount={activePage === 'settings' || activePage === 'downloads' || activePage === 'medeia' ? null : libraryItemCount}
          />

          <Box sx={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
            <Sidebar
              mobileOpen={mobileSidebarOpen}
              desktopOpen={desktopSidebarOpen}
              onMobileClose={closeSidebar}
              onNavigate={handleSidebarNavigate}
              activeId={activePage}
              showLogo={uiPreferences.showSidebarLogo}
            />

            <Box sx={{ flex: 1, overflow: 'auto', pb: 2, minWidth: 0, WebkitOverflowScrolling: 'touch' }}>
              {activePage === 'settings'
                ? (
                  <Suspense fallback={null}>
                    <SettingsPage
                      onClose={closeSettings}
                      preferences={uiPreferences}
                      onSavePreferences={commitUiPreferences}
                    />
                  </Suspense>
                )
                : activePage === 'medeia'
                  ? (
                    <Suspense fallback={null}>
                      <MedeiaPage />
                    </Suspense>
                  )
                : activePage === 'downloads'
                  ? (
                    <DownloadsPage
                      downloads={downloads}
                      onCancel={cancelDownload}
                      onSaveAgain={saveDownloadAgain}
                      onDismiss={dismissDownload}
                      onClearFinished={clearFinishedDownloads}
                    />
                  )
                  : (
                  <Library
                    mediaSection={parseBrowsePage(activePage)?.section || 'all'}
                    subsectionId={parseBrowsePage(activePage)?.subsectionId}
                    onPlayNow={playNow}
                    onOpenInAppPlayer={handleOpenInAppPlayer}
                    onDownloadTrack={queueDownload}
                    isTrackDownloading={isTrackDownloading}
                    primaryTapAction={uiPreferences.libraryPrimaryAction}
                    query={libraryQuery}
                    onQueryChange={setLibraryQuery}
                    displayModePreference={uiPreferences.libraryDisplayMode}
                    onItemCountChange={setLibraryItemCount}
                    viewLayouts={uiPreferences.libraryViewLayouts}
                  />
                  )}
            </Box>
          </Box>

          {uiPreferences.devOverlayEnabled ? (
            <Suspense fallback={null}>
              <DevErrorPanel />
            </Suspense>
          ) : null}

          {activePage !== 'downloads' ? (
            <DownloadsOverlay
              downloads={activeDownloads}
              onCancel={cancelDownload}
              onSaveAgain={saveDownloadAgain}
              onDismiss={dismissDownload}
              onClearFinished={clearFinishedDownloads}
            />
          ) : null}

          <MediaPlayerOverlay
            track={playingTrack}
            onClose={handleClosePlayer}
            lifted={activePage !== 'downloads' && activeDownloads.length > 0}
          />
        </Box>
        </ErrorBoundary>
      </ThemeProvider>
    </ServersProvider>
  )
}

export default App
