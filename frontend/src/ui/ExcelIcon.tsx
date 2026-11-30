import { SvgIcon, type SvgIconProps } from '@mui/material'

/**
 * Excel's mark, in one colour: the "X" tile over a ruled sheet. For the
 * keys that export a workbook, where a generic grid or download glyph did
 * not say "this opens in Excel". In the key's own ink, not Excel green,
 * so it sits with every other icon on a key.
 */
export function ExcelIcon(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      {/* The sheet: a frame with its rows ruled, behind the tile. */}
      <path
        fillRule="evenodd"
        d="M10 3h10a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 20 21H10a1.5 1.5 0 0 1-1.5-1.5V18H10v1.5h10v-15H10V6H8.5V4.5A1.5 1.5 0 0 1 10 3Z"
      />
      <path d="M14.5 7.25h4.5v1.5h-4.5zM14.5 11.25h4.5v1.5h-4.5zM14.5 15.25h4.5v1.5h-4.5z" />
      {/* The tile, with its X cut out of it. */}
      <path
        fillRule="evenodd"
        d="M3.5 6.5h9A1.5 1.5 0 0 1 14 8v8a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 16V8a1.5 1.5 0 0 1 1.5-1.5ZM4.6 8.75h1.9L8 11.05l1.5-2.3h1.9L9 12l2.4 3.25H9.5L8 12.95l-1.5 2.3H4.6L7 12Z"
      />
    </SvgIcon>
  )
}
