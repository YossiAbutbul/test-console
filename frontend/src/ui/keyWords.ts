/** A key's words, apart from its icon: see MiniAction (controls.tsx). */

/** Wraps a key's words, so a narrow layout can drop them to the icon. */
export const KEY_WORDS_CLASS = 'key-words'

/**
 * For a row of keys that has run out of room: each shows its icon alone. The
 * words are hidden from sight but stay the key's accessible name (not
 * display: none), and each key keeps its tooltip.
 */
export const ICON_ONLY_KEYS_SX = {
  [`& .${KEY_WORDS_CLASS}`]: {
    position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap',
  },
  '& .MuiButton-startIcon': { m: 0 },
  '& .MuiButton-root': { px: 0.75 },
} as const
