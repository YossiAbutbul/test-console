/**
 * LTE and BLE Voltage Sweep: each radio's CW sweep at the nominal supply and
 * either side of it. The page around VoltageSweepPanel: the header and Run,
 * and what the radio's editor needs from its page (LTE's modem, channel
 * unit and bands; BLE's link and channel unit), as its CW page provides.
 */
import { useState, type ReactNode } from 'react'
import { Box } from '@mui/material'
import { PageHeader } from '../../components/PageHeader'
import type { BleChannelUnit } from '../../store/bleCwPageStore'
import {
  bleSupplyCwPageSnapshot, lteSupplyCwPageSnapshot, persistBleSupplyCwPage, persistLteSupplyCwPage,
} from '../../store/voltageSweepStores'
import { RunControls } from '../../ui'
import { BleAutomationPanel } from '../bleCw/BleAutomationPanel'
import { BleGraphModal } from '../bleCw/LazyBleGraphModal'
import { useBleLink } from '../ble/useBleLink'
import type { AutomationControls } from '../engine/useAutomationRun'
import { BandsModal } from '../lte/BandsModal'
import { useLteBands, useLteChannelUnit } from '../lte/channel'
import { useLteModem } from '../lte/useLteModem'
import { LteAutomationPanel } from '../lteCw/LteAutomationPanel'
import { ResultsGraphModal } from '../power/LazyResultsGraphModal'
import { lteChannelPoint } from '../power/graphSeries'
import type { TestPageProps } from '../types'
import { bleSupplyTest, lteSupplyTest, parseBleSupplyCsv, parseLteSupplyCsv } from './radioSupplyTests'
import { VoltageSweepPanel } from './VoltageSweepPanel'

/** Each page's settings live under `automation`, created on first use. */
function storeOf(snapshot: { automation?: Record<string, unknown> }, persist: () => void) {
  return {
    snap: () => {
      if (!snapshot.automation) snapshot.automation = {}
      return snapshot.automation
    },
    persist,
  }
}
const LTE_STORE = storeOf(lteSupplyCwPageSnapshot, persistLteSupplyCwPage)
const BLE_STORE = storeOf(bleSupplyCwPageSnapshot, persistBleSupplyCwPage)

/** A graph line's name: the voltage the row ran at. */
const voltsOf = (r: { supply_v: number }) => `${r.supply_v} V`

function Shell({ protocol, group, ctl, children }: {
  protocol: string
  group?: string
  ctl: AutomationControls | null
  children: ReactNode
}) {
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
      {/* As the LoRa Voltage Sweep: scrolls itself, ending on the shell's
          gutter like every other page. */}
      <Box sx={{ mt: 1, flexGrow: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        {children}
      </Box>
    </Box>
  )
}

export function LteVoltageSweepPage({ protocol, group }: TestPageProps) {
  const [ctl, setCtl] = useState<AutomationControls | null>(null)
  // Rig-wide, as on every LTE page (tests/lte/channel).
  const [unit, setUnit] = useLteChannelUnit()
  const [bands, setBands] = useLteBands()
  const [bandsOpen, setBandsOpen] = useState(false)
  const modem = useLteModem({ pageId: 'lte-supply-cw' })
  return (
    <Shell protocol={protocol} group={group} ctl={ctl}>
      <VoltageSweepPanel
        test={lteSupplyTest}
        store={LTE_STORE}
        extraRaw={{ unit, bands }}
        pageId="lte-supply-cw"
        parseCsv={parseLteSupplyCsv}
        // The backend cycles the modem for the run and leaves it off.
        onEnd={() => modem.markOff()}
        onControlsChange={setCtl}
        // A line per supply voltage, as on the LoRa Voltage Sweep; points
        // named by band and EARFCN, as on the LTE CW page.
        renderGraph={(results, open, onClose) => (
          <ResultsGraphModal
            open={open} onClose={onClose}
            results={results.map((r) => ({
              ...r, point: lteChannelPoint(r.band, r.earfcn, r.freq_mhz), series: voltsOf(r),
            }))}
          />
        )}
        renderEditor={(store, view) => (
          <LteAutomationPanel
            modem={modem} unit={unit} bands={bands}
            onUnitChange={setUnit} onEditBands={() => setBandsOpen(true)}
            store={store} editor editorView={view}
          />
        )}
      />
      {modem.dialog}
      <BandsModal open={bandsOpen} onClose={() => setBandsOpen(false)} bands={bands} onSave={setBands} />
    </Shell>
  )
}

export function BleVoltageSweepPage({ protocol, group }: TestPageProps) {
  const [ctl, setCtl] = useState<AutomationControls | null>(null)
  const [unit, setUnitState] = useState<BleChannelUnit>(() => bleSupplyCwPageSnapshot.unit ?? 'channel')
  const setUnit = (u: BleChannelUnit) => { bleSupplyCwPageSnapshot.unit = u; persistBleSupplyCwPage(); setUnitState(u) }
  const link = useBleLink({ pageId: 'ble-supply-cw' })
  return (
    <Shell protocol={protocol} group={group} ctl={ctl}>
      <VoltageSweepPanel
        test={bleSupplyTest}
        store={BLE_STORE}
        extraRaw={{ unit }}
        pageId="ble-supply-cw"
        parseCsv={parseBleSupplyCsv}
        blocked={link.busy}
        // The backend sets the tone power for the run; the page reads it again.
        onEnd={() => link.forget()}
        onControlsChange={setCtl}
        renderGraph={(results, open, onClose) => (
          <BleGraphModal open={open} onClose={onClose} results={results}
            // The rows handed in are these results, so each has its voltage.
            seriesOf={(r) => voltsOf(r as (typeof results)[number])}
          />
        )}
        renderEditor={(store, view) => (
          <BleAutomationPanel link={link} unit={unit} onUnitChange={setUnit} store={store} editor editorView={view} />
        )}
      />
    </Shell>
  )
}
