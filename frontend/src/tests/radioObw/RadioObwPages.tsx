/**
 * LTE and BLE Occupied BW: the page around RadioObwPanel -- the header and
 * Run, and what the radio's editor needs from its page (LTE's modem, channel
 * unit and bands; BLE's link and channel unit), as its Modulated page
 * provides.
 */
import { useState, type ReactNode } from 'react'
import { Box } from '@mui/material'
import { PageHeader } from '../../components/PageHeader'
import { useChatSource } from '../../context/ChatContext'
import { statusOf } from '../../lib/chatRows'
import type { BleChannelUnit } from '../../store/bleCwPageStore'
import type { ObwMeasured } from '../../store/obwPageStore'
import {
  bleObwPageSnapshot, lteObwPageSnapshot, persistBleObwPage, persistLteObwPage, type RadioObwSnapshot,
} from '../../store/radioObwStores'
import { RunControls } from '../../ui'
import { BleAutomationPanel } from '../bleCw/BleAutomationPanel'
import { useBleLink } from '../ble/useBleLink'
import type { AutomationControls } from '../engine/useAutomationRun'
import { BandsModal } from '../lte/BandsModal'
import { useLteBands, useLteChannelUnit } from '../lte/channel'
import { useLteModem } from '../lte/useLteModem'
import { AutomationPanel as LteModulatedPanel } from '../lteModulated/AutomationPanel'
import type { TestPageProps } from '../types'
import { RadioObwPanel } from './RadioObwPanel'
import {
  bleObwRows, bleObwTest, lteObwRows, lteObwTest, parseBleObwCsv, parseLteObwCsv,
} from './radioObwTests'

/** Each page's settings live under `automation`, created on first use with
 *  the rows it opens on: the radio's editor would open on its own page's. */
function storeOf(snapshot: RadioObwSnapshot, persist: () => void) {
  return {
    snap: () => {
      if (!snapshot.automation) snapshot.automation = {}
      return snapshot.automation
    },
    persist,
  }
}
const LTE_STORE = storeOf(lteObwPageSnapshot, persistLteObwPage)
const BLE_STORE = storeOf(bleObwPageSnapshot, persistBleObwPage)

function seedRows(store: ReturnType<typeof storeOf>, rows: unknown[]) {
  const s = store.snap()
  if (!(s.rows as unknown[] | undefined)?.length) s.rows = rows
}

function Shell({ protocol, group, active, ctl, snapshot, children }: {
  protocol: string
  group?: string
  active?: boolean
  ctl: AutomationControls | null
  snapshot: RadioObwSnapshot
  children: ReactNode
}) {
  const kHz = (hz: number | null) => (hz == null ? null : Math.round(hz / 100) / 10)
  useChatSource(`${protocol} Occupied BW`, !!active, () => ({
    title: `${protocol} occupied bandwidth results`,
    rows: ((snapshot.automation?.results ?? []) as ObwMeasured[]).map((r, i) => ({
      '#': i + 1,
      'Freq [MHz]': r.freq_mhz,
      [`OBW ${r.percent}% [kHz]`]: kHz(r.obw_hz),
      [`${r.x_db} dB BW [kHz]`]: kHz(r.xdb_hz),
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
      {/* Scrolls as a whole, as LoRa's (loraObw/ObwPage.tsx). */}
      <Box sx={{ mt: 1, flexGrow: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        {children}
      </Box>
    </Box>
  )
}

export function LteObwPage({ protocol, group, active }: TestPageProps) {
  const [ctl, setCtl] = useState<AutomationControls | null>(null)
  // Rig-wide, as on every LTE page (tests/lte/channel).
  const [unit, setUnit] = useLteChannelUnit()
  const [bands, setBands] = useLteBands()
  const [bandsOpen, setBandsOpen] = useState(false)
  const modem = useLteModem({ pageId: 'lte-obw' })
  useState(() => seedRows(LTE_STORE, lteObwRows(unit)))
  return (
    <Shell protocol={protocol} group={group} active={active} ctl={ctl} snapshot={lteObwPageSnapshot}>
      <RadioObwPanel
        test={lteObwTest}
        store={LTE_STORE}
        extraRaw={{ unit, bands }}
        parseCsv={parseLteObwCsv}
        // The backend cycles the modem for the run and leaves it off.
        onEnd={() => modem.markOff()}
        onControlsChange={setCtl}
        renderEditor={(store) => (
          <LteModulatedPanel
            modem={modem} unit={unit} bands={bands}
            onUnitChange={setUnit} onEditBands={() => setBandsOpen(true)}
            store={store} editor signalOnly
          />
        )}
      />
      {modem.dialog}
      <BandsModal open={bandsOpen} onClose={() => setBandsOpen(false)} bands={bands} onSave={setBands} />
    </Shell>
  )
}

export function BleObwPage({ protocol, group, active }: TestPageProps) {
  const [ctl, setCtl] = useState<AutomationControls | null>(null)
  const [unit, setUnitState] = useState<BleChannelUnit>(() => bleObwPageSnapshot.unit ?? 'channel')
  const setUnit = (u: BleChannelUnit) => { bleObwPageSnapshot.unit = u; persistBleObwPage(); setUnitState(u) }
  const link = useBleLink({ pageId: 'ble-obw' })
  useState(() => seedRows(BLE_STORE, bleObwRows(unit)))
  return (
    <Shell protocol={protocol} group={group} active={active} ctl={ctl} snapshot={bleObwPageSnapshot}>
      <RadioObwPanel
        test={bleObwTest}
        store={BLE_STORE}
        extraRaw={{ unit }}
        parseCsv={parseBleObwCsv}
        blocked={link.busy}
        // The backend sets the tone power for the run; the page reads it again.
        onEnd={() => link.forget()}
        onControlsChange={setCtl}
        renderEditor={(store) => (
          <BleAutomationPanel
            variant="modulated" signalOnly link={link} unit={unit} onUnitChange={setUnit} store={store} editor
          />
        )}
      />
    </Shell>
  )
}
