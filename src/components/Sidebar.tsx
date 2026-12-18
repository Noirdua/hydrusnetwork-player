import React from 'react'
import { Box, Drawer, List, ListItemButton, ListItemIcon, ListItemText, Typography, Divider, useMediaQuery } from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { useOverlayZoomLock } from '../hooks/useOverlayZoomLock'
import AudiotrackIcon from '@mui/icons-material/Audiotrack'
import MovieIcon from '@mui/icons-material/Movie'
import ImageIcon from '@mui/icons-material/Image'
import AppsIcon from '@mui/icons-material/Apps'
import MenuBookIcon from '@mui/icons-material/MenuBook'
import DownloadIcon from '@mui/icons-material/Download'
import LibraryMusicIcon from '@mui/icons-material/LibraryMusic'
import SettingsIcon from '@mui/icons-material/Settings'
import HubIcon from '@mui/icons-material/Hub'
import type { MediaSection } from '../types'
import { browsePageId, getSectionSubgroups } from '../pages/library/libraryConfig'

export const drawerWidth = 240
export const MEDEIA_GUI_URL = import.meta.env.VITE_MEDEIA_GUI_URL || `${window.location.protocol}//${window.location.hostname}:5174`

type NavItem = {
  id: MediaSection | 'downloads' | 'medeia'
  label: string
  icon: React.ReactNode
  children?: Array<{ id: string; label: string; icon: React.ReactNode }>
}

const ITEMS: NavItem[] = [
  { id: 'all', label: 'All', icon: <LibraryMusicIcon /> },
  {
    id: 'audio',
    label: 'Audio',
    icon: <AudiotrackIcon />,
    children: getSectionSubgroups('audio').map((item) => ({
      id: browsePageId('audio', item.id),
      label: item.label,
      icon: item.typeTag ? <MenuBookIcon fontSize="small" /> : <LibraryMusicIcon fontSize="small" />,
    })),
  },
  { id: 'video', label: 'Video', icon: <MovieIcon /> },
  { id: 'image', label: 'Image', icon: <ImageIcon /> },
  { id: 'books', label: 'Books', icon: <MenuBookIcon /> },
  { id: 'application', label: 'Applications', icon: <AppsIcon /> },
  { id: 'downloads', label: 'Downloads', icon: <DownloadIcon /> },
  { id: 'medeia', label: 'Medeia', icon: <HubIcon /> },
]

export default function Sidebar({
  mobileOpen,
  desktopOpen = true,
  onMobileClose,
  onNavigate,
  activeId,
  showLogo = false,
}: {
  mobileOpen?: boolean
  desktopOpen?: boolean
  onMobileClose?: () => void
  onNavigate?: (id: string) => void
  activeId?: string
  showLogo?: boolean
}) {
  const theme = useTheme()
  const isMobileDrawer = useMediaQuery(theme.breakpoints.down('md'))
  useOverlayZoomLock(Boolean(mobileOpen) && isMobileDrawer)

  const handleNavigate = (id: string) => {
    onNavigate?.(id)
    onMobileClose?.()
  }

  const content = (
    <Box sx={{ width: drawerWidth, height: '100%', display: 'flex', flexDirection: 'column' }}>
      {showLogo && (
        <>
          <Box sx={{ p: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ width: 36, height: 36, borderRadius: 1, background: 'linear-gradient(135deg,#1db954,#1ed760)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 700 }}>
              H
            </Box>
            <Typography variant="h6" component="div" sx={{ fontSize: 16, fontWeight: 600 }}>
              Hydrus
            </Typography>
          </Box>
          <Divider sx={{ opacity: 0.08 }} />
        </>
      )}

      <List sx={{ p: 1, flex: 1 }}>
        {ITEMS.map((it) => {
          return (
            <Box key={it.id}>
              <ListItemButton
                selected={!it.children?.length && activeId === it.id}
                onClick={() => {
                  if (it.id === 'medeia') {
                    window.open(MEDEIA_GUI_URL, '_blank', 'noopener,noreferrer')
                    onMobileClose?.()
                    return
                  }
                  handleNavigate(it.children?.length && it.id !== 'downloads' ? browsePageId(it.id) : it.id)
                }}
                sx={{
                  borderRadius: 1.5,
                  mb: 0.5,
                  minHeight: 44,
                  transition: 'background-color 180ms ease, transform 180ms ease',
                  '&.Mui-selected': {
                    bgcolor: 'action.selected',
                    '&:hover': { bgcolor: 'action.selected' },
                  },
                }}
              >
                <ListItemIcon sx={{ color: 'inherit', minWidth: 40 }}>{it.icon}</ListItemIcon>
                <ListItemText primary={it.label} primaryTypographyProps={{ fontSize: 14 }} />
              </ListItemButton>
              {it.children?.map((child) => (
                <ListItemButton
                  key={child.id}
                  selected={activeId === child.id || (activeId === it.id && child.id === it.id)}
                  onClick={() => handleNavigate(child.id)}
                  sx={{
                    borderRadius: 1.5,
                    mb: 0.5,
                    ml: 2,
                    minHeight: 40,
                    '&.Mui-selected': {
                      bgcolor: 'action.selected',
                      '&:hover': { bgcolor: 'action.selected' },
                    },
                  }}
                >
                  <ListItemIcon sx={{ color: 'inherit', minWidth: 36 }}>{child.icon}</ListItemIcon>
                  <ListItemText primary={child.label} primaryTypographyProps={{ fontSize: 13 }} />
                </ListItemButton>
              ))}
            </Box>
          )
        })}
      </List>

      <Divider sx={{ opacity: 0.08 }} />

      <Box sx={{ p: 1 }}>
        <ListItemButton
          selected={activeId === 'settings'}
          onClick={() => handleNavigate('settings')}
          sx={{
            borderRadius: 1.5,
            minHeight: 44,
            '&.Mui-selected': {
              bgcolor: 'action.selected',
              '&:hover': { bgcolor: 'action.selected' },
            },
          }}
        >
          <ListItemIcon sx={{ color: 'inherit', minWidth: 40 }}>
            <SettingsIcon />
          </ListItemIcon>
          <ListItemText primary="Settings" primaryTypographyProps={{ fontSize: 14 }} />
        </ListItemButton>
      </Box>
    </Box>
  )

  return (
    <>
      <Box
        sx={{
          display: { xs: 'none', md: 'block' },
          width: desktopOpen ? drawerWidth : 0,
          flexShrink: 0,
          overflow: 'hidden',
          transition: (theme) => theme.transitions.create('width', {
            duration: theme.transitions.duration.standard,
            easing: theme.transitions.easing.sharp,
          }),
        }}
      >
        <Box
          sx={{
            width: drawerWidth,
            height: '100%',
            borderRight: '1px solid rgba(255,255,255,0.08)',
            bgcolor: 'background.paper',
            backgroundImage: 'none',
            transform: desktopOpen ? 'translateX(0)' : `translateX(-${drawerWidth}px)`,
            transition: (theme) => theme.transitions.create('transform', {
              duration: theme.transitions.duration.standard,
              easing: theme.transitions.easing.sharp,
            }),
          }}
        >
          {content}
        </Box>
      </Box>

      {/* Temporary drawer for mobile */}
      <Drawer
        anchor="left"
        open={Boolean(mobileOpen)}
        onClose={onMobileClose}
        ModalProps={{ keepMounted: true }}
        PaperProps={{ sx: { width: drawerWidth, touchAction: 'pan-y' } }}
        sx={{ display: { xs: 'block', md: 'none' }, '& .MuiBackdrop-root': { touchAction: 'none' } }}
      >
        {content}
      </Drawer>
    </>
  )
}
