/**
 * LoRa Occupied Bandwidth: the DUT keys LoRa modulation, the spectrum
 * analyzer max-holds it, and the bandwidth -- 99 % power and x dB down -- is
 * worked out from the trace (backend/obw/calc.py), judged by the standard
 * picked (./limits.ts).
 *
 * Automation only: one point is a one-row sweep, and every point needs the
 * analyzer set up around it, which is what the run does.
 */
import { useState } from 'react'
import { Box } from '@mui/material'
import { PageHeader } from '../../components/PageHeader'
import { useChatSource } from '../../context/ChatContext'
import { statusOf } from '../../lib/chatRows'
import { obwPageSnapshot } from '../../store/obwPageStore'
import { RunControls } from '../../ui'
import type { TestPageProps } from '../types'
import { ObwPanel, type AutomationControls } from './ObwPanel'

const kHz = (hz: number | null) => (hz == null ? null : Math.round(hz / 100) / 10)

export function ObwPage({ protocol, group, active }: TestPageProps) {
  const [ctl, setCtl] = useState<AutomationControls | null>(null)

  useChatSource(`${protocol} Occupied BW`, !!active, () => ({
    title: `${protocol} occupied bandwidth results`,
    rows: (obwPageSnapshot.results ?? []).map((r, i) => ({
      '#': i + 1,
      'Freq [MHz]': r.freq_mhz,
      'BW [kHz]': [125, 250, 500][r.bandwidth] ?? r.bandwidth,
      SF: r.datarate,
      'Set [dBm]': r.set_power_dbm,
      [`OBW ${r.percent}% [kHz]`]: kHz(r.obw_hz),
      [`${r.x_db} dB BW [kHz]`]: kHz(r.xdb_hz),
      'Centre offset [kHz]': kHz(r.center_offset_hz),
      Limit: r.limit_label,
      Verdict: r.verdict,
      Note: r.note,
      Status: statusOf(r),
    })),
  }))

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
      <PageHeader
        protocol={protocol}
        group={group}
        label="Occupied BW"
        actions={ctl ? (
          <RunControls
            running={ctl.running} canRun={ctl.canRun} progress={ctl.progress}
            onRun={ctl.onRun} onStop={ctl.onStop}
            starting={ctl.starting} stopping={ctl.stopping}
          />
        ) : null}
      />
      {/* Scrolls as a whole: the Measure and Trace panels take more height
          than the other sweeps', and the results keep a usable floor under
          them rather than being squeezed to a sliver. */}
      <Box sx={{ mt: 1, flexGrow: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        <ObwPanel onControlsChange={setCtl} />
      </Box>
    </Box>
  )
}
