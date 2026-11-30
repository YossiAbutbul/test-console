import type { ReactNode } from 'react'
import { Box } from '@mui/material'
import { RESULTS_MIN_H } from './tokens'

/**
 * Around a page's Results card: one fixed height on every page, the one
 * Occupied BW had (RESULTS_MIN_H), and the page scrolls past it. Filling what
 * the page left made it a different height on each page (428 to 667 px at
 * 1080), the tables had been a fixed 240 on Mode Sweep and Load Pull, and
 * squeezed to a few rows on a page whose cards above were tall (LoRa
 * Frequency Accuracy).
 */
export function ResultsFloor({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ flex: '0 0 auto', height: RESULTS_MIN_H, display: 'flex', flexDirection: 'column' }}>
      {children}
    </Box>
  )
}
