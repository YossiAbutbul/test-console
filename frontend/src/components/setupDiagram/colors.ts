/** The drawing's colours, theme-aware; the legend beside it shares them. */
import { useTheme } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useAppPalette } from '../../context/ThemeModeContext'

export function useSetupColors() {
  const theme = useTheme()
  const p = useAppPalette()
  const light = theme.palette.mode === 'light'
  return {
    canvas: light ? '#F7F7F9' : alpha('#FFFFFF', 0.03),
    dots: light ? 'rgba(60,60,67,0.16)' : 'rgba(255,255,255,0.10)',
    body: p.paper,
    bodyStroke: light ? '#C7C7CC' : 'rgba(255,255,255,0.22)',
    bodyShade: light ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.04)',
    key: light ? '#E5E5EA' : 'rgba(255,255,255,0.12)',
    ink: theme.palette.text.primary,
    label: theme.palette.text.secondary,
    port: light ? '#3A3A3C' : '#AEAEB2',
    rf: theme.palette.primary.main,
    // The DC supply in the system orange, apart from RF's blue in either mode.
    dc: light ? '#C93400' : '#FF9F0A',
    halo: light ? '#F7F7F9' : theme.palette.background.paper,
    // Instrument screens are dark in every mode, as the real ones are.
    screen: '#0E141B',
    screenGrid: 'rgba(255,255,255,0.08)',
    green: '#7FE0A0',
    amber: '#F2C94C',
    blue: '#64B5FF',
    pcb: '#1F5A36',
    pcbEdge: '#2F8A55',
    pcbTrace: '#6FCF97',
  }
}
