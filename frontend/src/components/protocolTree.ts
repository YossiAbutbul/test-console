/**
 * The pages as the sidebar lists them: each protocol's pages in their set
 * order, then the rig-level sections (Runs & Reports, Components).
 *
 * Its own file so the sidebar and Go to page (QuickSwitcher) read one list
 * and cannot disagree about what exists or in what order, and so Sidebar.tsx
 * exports only components, as fast refresh needs.
 */
import { useMemo } from 'react'
import { testRegistry } from '../tests/registry'
import type { TestModule } from '../tests/types'

export const PROTOCOLS: Array<'LoRa' | 'LTE' | 'BLE'> = ['LoRa', 'LTE', 'BLE']

export type ProtocolTree = Array<{
  /** `null` for rig-level pages, which render at the top with no protocol row. */
  protocol: 'LoRa' | 'LTE' | 'BLE' | null
  groups: Array<{ group: string; mods: TestModule[] }>
}>

function byGroup(mods: TestModule[]): Array<{ group: string; mods: TestModule[] }> {
  const groupMap = new Map<string, TestModule[]>()
  for (const m of mods) {
    const k = m.group ?? '_'
    if (!groupMap.has(k)) groupMap.set(k, [])
    groupMap.get(k)!.push(m)
  }
  return Array.from(groupMap.entries()).map(([group, mods]) => ({ group, mods }))
}

/** The root sections, top to bottom; a group not named goes after them. */
const ROOT_ORDER = ['Runs & Reports', 'Components']

/**
 * Each protocol's pages, top to bottom, by id: CW, Modulated, Occupied BW,
 * Frequency Accuracy, Voltage Sweep, Mode Sweep, Load Pull, then Debug. By registry order
 * Debug sat between two qualification tests, inviting the wrong click from
 * an operator scanning for the test rather than the protocol header. A page
 * not named here goes after the named ones, but still before Debug.
 */
const PAGE_ORDER = [
  'power', 'lte-cw', 'ble-cw',
  'modulated', 'lte-modulated', 'ble-modulated',
  'lora-obw', 'lte-obw', 'ble-obw',
  'freq-accuracy', 'lte-freq-accuracy',
  'supply-cw', 'lte-supply-cw', 'ble-supply-cw',
  'power-sweep',
  'load-pull', 'lte-load-pull',
]
/** Always at the bottom of their protocol: a tool, not a test. */
const DEBUG_IDS = ['cw-debug']

function pageRank(id: string): number {
  if (DEBUG_IDS.includes(id)) return Number.MAX_SAFE_INTEGER
  const i = PAGE_ORDER.indexOf(id)
  return i < 0 ? PAGE_ORDER.length : i
}

/** The sidebar's pages, in its order. Also the Go to page list (QuickSwitcher). */
export function useProtocolTree(): ProtocolTree {
  return useMemo(() => {
    // Rig-level pages sit below the protocols: they are not part of any
    // protocol's menu, and filing them under LoRa implied they were. Last
    // rather than first so the protocol a session starts from stays at the top.
    const rootMods = testRegistry.filter((m) => m.root)
    // One section per group (Components, Reports): a report is not a
    // component, and one section headed by its first group's name said so.
    // Runs & Reports before Components: a test sequence is where a session's
    // testing starts, the operator goes to the report after every run, and
    // to an instrument page far less often. Set here rather than by
    // the registry's order, which is also the order the pages mount in.
    const rank = (group: string) => {
      const i = ROOT_ORDER.indexOf(group)
      return i < 0 ? ROOT_ORDER.length : i
    }
    const rootEntry = byGroup(rootMods)
      .sort((a, b) => rank(a.group) - rank(b.group))
      .map((g) => ({ protocol: null, groups: [g] }))
    return [
      ...PROTOCOLS.map((protocol) => {
        // One list per protocol in PAGE_ORDER, not its TX and Other groups
        // one after the other: the sections render flat anyway, and grouping
        // first put Debug (TX) above Load Pull (Other). Sorted here, like the
        // root sections, so the registry -- the mount order -- is left alone.
        // The sort is stable: unnamed pages keep their registry order.
        const mods = testRegistry
          .filter((m) => !m.root && m.protocol === protocol)
          .sort((a, b) => pageRank(a.id) - pageRank(b.id))
        return { protocol, groups: mods.length ? [{ group: protocol, mods }] : [] }
      }),
      ...rootEntry,
    ] as ProtocolTree
  }, [])
}
