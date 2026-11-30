/**
 * LoRa Voltage Sweep: LoRa CW at the nominal supply and either side of it.
 * One panel, no Manual tab: a single CW point at one voltage is what the CW
 * page's Manual tab and the sidebar's DC Supply already do.
 */
import { useState } from 'react'
import { Box } from '@mui/material'
import { PageHeader } from '../../components/PageHeader'
import { useChatSource } from '../../context/ChatContext'
import { mA, statusOf } from '../../lib/chatRows'
import { supplyCwPageSnapshot } from '../../store/supplyCwPageStore'
import { RunControls } from '../../ui'
import type { AutomationControls } from '../engine/useAutomationRun'
import type { TestPageProps } from '../types'
import { SupplyCwPanel } from './SupplyCwPanel'

export function SupplyCwPage({ protocol, group, active }: TestPageProps) {
  const [ctl, setCtl] = useState<AutomationControls | null>(null)

  useChatSource(`${protocol} Voltage Sweep`, !!active, () => ({
    title: `${protocol} Voltage Sweep results`,
    rows: (supplyCwPageSnapshot.automation?.results ?? []).map((r, i) => ({
      '#': i + 1,
      'Supply [V]': r.supply_v,
      'Freq [MHz]': r.freq_mhz,
      'Set [dBm]': r.set_power_dbm,
      PA: r.pa_mode,
      'Measured [dBm]': r.measured_dbm,
      'Current [mA]': mA(r.current_a),
      'V [V]': r.voltage_v,
      Verdict: r.verdict,
      Status: statusOf(r),
    })),
  }))

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
      <PageHeader
        protocol={protocol}
        group={group}
        label="Voltage Sweep"
        actions={ctl ? (
          <RunControls
            running={ctl.running}
            canRun={ctl.canRun}
            progress={ctl.progress}
            onRun={ctl.onRun}
            onStop={ctl.onStop}
            starting={ctl.starting}
            stopping={ctl.stopping}
          />
        ) : null}
      />
      {/* mt 1: where a tabbed page's panel starts, so the first card sits
          at the same height as on its CW sibling. Scrolls itself, as the
          Occupied BW page does: with the whole window scrolling, the results
          floor ran the last card to the window's edge instead of ending on
          the shell's 24 px gutter like every other page. */}
      <Box sx={{ mt: 1, flexGrow: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        <SupplyCwPanel onControlsChange={setCtl} />
      </Box>
    </Box>
  )
}
