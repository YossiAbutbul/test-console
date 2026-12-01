/**
 * Compare runs, from the Reports page: the comparison of its report's runs
 * in a dialog. The Compare Units page shows the same (CompareView.tsx), with
 * the overview of every test type and the workbook export beside it.
 *
 * The report's sheet sets runs of a test side by side, but as rows one after
 * another: a unit reading 0.6 dB high at one frequency was there to be found
 * only by reading two tables at once. Here each point is one row, each unit
 * one column with its difference from the reference beside it, and the
 * graph shows which unit strays, and where.
 */
import { Button, Typography } from '@mui/material'
import DownloadIcon from '@mui/icons-material/DownloadRounded'
import type { ReportEntry } from '../../api/reports'
import { ChartToolbar, ModalShell, SegmentedChoice, TEXT, useChart } from '../../ui'
import { CompareChart, CompareControls, ComparePointTable, CompareRunChips } from './CompareView'
import { downloadComparePng, useCompare, type CompareMode } from './useCompare'

export function CompareDialog({ open, entries, reportName, onClose }: {
  open: boolean
  entries: ReportEntry[]
  reportName: string
  onClose: () => void
}) {
  return open ? <Body entries={entries} reportName={reportName} onClose={onClose} /> : null
}

function Body({ entries, reportName, onClose }: { entries: ReportEntry[]; reportName: string; onClose: () => void }) {
  const chart = useChart()
  const c = useCompare(entries)
  return (
    <ModalShell
      open
      onClose={onClose}
      maxWidth="lg"
      title="Compare runs"
      subtitle={c.group ? `${reportName} · ${c.group.title} · ${c.shown.length} of ${c.runs.length} runs` : reportName}
      headerActions={c.group && (
        <>
          <SegmentedChoice<CompareMode>
            value={c.mode}
            text
            options={[{ value: 'values', label: 'Values' }, { value: 'delta', label: 'Difference' }]}
            onChange={c.setMode}
          />
          <ChartToolbar chart={chart} disabled={c.points.length === 0} onDownload={() => downloadComparePng(c, chart)} />
        </>
      )}
      paperSx={{ height: 760, maxHeight: '92vh' }}
      contentSx={{ display: 'flex', flexDirection: 'column', minHeight: 0, gap: 1.5 }}
      footer={{
        leading: c.group && (
          <Button variant="text" color="inherit" startIcon={<DownloadIcon />} onClick={c.exportCsv} disabled={c.points.length === 0}>
            Export CSV
          </Button>
        ),
        primary: <Button variant="contained" disableElevation onClick={onClose}>Done</Button>,
      }}
    >
      {!c.group ? (
        <Typography sx={{ ...TEXT.label, color: 'text.secondary', m: 'auto', textAlign: 'center', maxWidth: 360 }}>
          Nothing to compare yet. Add two or more runs of the same test to this report, from different units or
          the same one.
        </Typography>
      ) : (
        <>
          <CompareControls c={c} />
          <CompareRunChips c={c} chart={chart} />
          <CompareChart c={c} chart={chart} height={260} />
          <ComparePointTable c={c} chart={chart} />
        </>
      )}
    </ModalShell>
  )
}
