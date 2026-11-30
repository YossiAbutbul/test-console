/**
 * A sidebar row's count: how many things happened on that page while it was
 * off screen, tinted by the worst (lib/tabBadges.ts).
 *
 * A soft capsule at the row's end, centred on its label, as a count sits in
 * a macOS sidebar. It was a solid circle pinned to the row's top corner,
 * notification-dot style, which floated above the label's line and shouted
 * louder than the page it named.
 *
 * Positioned over the row, not in it, so a badge appearing or going never
 * moves the label beside it.
 */
import { Box } from '@mui/material'
import { alpha, type Theme } from '@mui/material/styles'
import { TEXT } from '../ui/tokens'
import { badgeLabel, type Badge, type BadgeStatus } from '../lib/tabBadges'

const COLOR: Record<BadgeStatus, (t: Theme) => string> = {
  error: (t) => t.palette.error.main,
  attention: (t) => t.palette.warning.main,
  success: (t) => t.palette.success.main,
  info: (t) => t.palette.info.main,
}

const DARK: Record<BadgeStatus, (t: Theme) => string> = {
  error: (t) => t.palette.error.dark,
  attention: (t) => t.palette.warning.dark,
  success: (t) => t.palette.success.dark,
  info: (t) => t.palette.info.dark,
}

const MEANING: Record<BadgeStatus, string> = {
  error: 'a failure',
  attention: 'needs you',
  success: 'finished',
  info: 'new',
}

export function TabBadge({ badge, sx }: { badge: Badge; sx?: object }) {
  const label = badgeLabel(badge.count)
  return (
    <Box
      component="span"
      role="status"
      aria-label={`${badge.count} new on this page, ${MEANING[badge.status]}`}
      title={`${badge.count} new · ${MEANING[badge.status]}`}
      sx={[
        (t: Theme) => ({
          position: 'absolute', top: '50%', right: 8, transform: 'translateY(-50%)', zIndex: 1,
          minWidth: 20, height: 18, px: '6px', boxSizing: 'border-box',
          borderRadius: '9px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          // Tinted, its ink the status colour: a count beside a name, not an
          // alarm. Light mode takes the darker shade, which reads on the tint.
          bgcolor: alpha(COLOR[badge.status](t), t.palette.mode === 'light' ? 0.14 : 0.22),
          color: t.palette.mode === 'light' ? DARK[badge.status](t) : COLOR[badge.status](t),
          fontSize: TEXT.micro.fontSize, fontWeight: 600, lineHeight: 1, fontVariantNumeric: 'tabular-nums',
          pointerEvents: 'none',
        }),
        ...(sx ? [sx] : []),
      ]}
    >
      {label}
    </Box>
  )
}
