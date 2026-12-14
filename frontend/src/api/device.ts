import { http } from './client'
import { stopped, transmitting } from '../lib/txState'
import type {
  CommandResponse, LoraCwRequest, LoraModulatedRequest, LoraPowerRequest,
  AppModesResponse, BleToneRequest, BleToneResponse, BleTxPowerRead, BleTxPowerRequest, BleTxTestRequest,
  BleTxPowerResponse, ChannelOptionsResponse, LteCwRequest, LteModulatedRequest,
  MeterInfoResponse, SaveResetResponse, SetAppModeResponse, SetChannelsResponse,
} from '../types/models'

/** Passed by sweeps so Stop cancels the request in flight, not just after it. */
type Cancel = { signal?: AbortSignal }

const mhz = (hz: number) => `${+(hz / 1e6).toFixed(4)} MHz`

export const device = {
  /** Read-only identity read; nine queries, so it is slower than one command. */
  info: (opts?: Cancel) =>
    http<MeterInfoResponse>('/device/info', { signal: opts?.signal }),

  /** The mode list. Fixed for a given backend, so it is cached indefinitely. */
  appModes: () => http<AppModesResponse>('/device/app-modes'),

  /** Writes the mode and reboots the unit — see SetAppModeResponse. */
  setAppMode: (mode: number, timeout = 5) =>
    http<SetAppModeResponse>('/device/app-mode', {
      method: 'POST',
      body: JSON.stringify({ mode, timeout }),
    }),

  /** Primary/secondary channel options. Fixed per backend, cached like modes. */
  channelOptions: () => http<ChannelOptionsResponse>('/device/channel-options'),

  /** Both channels go together — the command takes the pair, not one of them. */
  setChannels: (primary: number, secondary: number, timeout = 5) =>
    http<SetChannelsResponse>('/device/channels', {
      method: 'POST',
      body: JSON.stringify({ primary, secondary, timeout }),
    }),

  /** Persists staged settings and reboots the unit — the link drops after. */
  saveReset: (timeout = 5) =>
    http<SaveResetResponse>('/device/save-reset', {
      method: 'POST',
      body: JSON.stringify({ timeout }),
    }),

  // Every transmit and stop goes through `transmitting` / `stopped`, which keep
  // the app-wide "on air" indicator (lib/txState) in step with what was sent.
  loraCw: (req: LoraCwRequest, opts?: Cancel) =>
    transmitting(http<CommandResponse>('/device/lora-cw', {
      method: 'POST',
      body: JSON.stringify({ timeout: 5, ...req }),
      signal: opts?.signal,
    }), { what: 'LoRa CW', detail: `${mhz(req.freq_hz)} · ${req.power_dbm} dBm` }),
  loraPower: (req: LoraPowerRequest, opts?: Cancel) =>
    transmitting(http<CommandResponse>('/device/lora-power', {
      method: 'POST',
      body: JSON.stringify({ timeout: 5, ...req }),
      signal: opts?.signal,
    }), { what: 'LoRa CW', detail: `${mhz(req.freq_hz)} · ${req.power_dbm} dBm` }),
  loraModulated: (req: LoraModulatedRequest, opts?: Cancel) =>
    transmitting(http<CommandResponse>('/device/lora-modulated', {
      method: 'POST',
      body: JSON.stringify({ timeout: 5, ...req }),
      signal: opts?.signal,
    }), { what: 'LoRa modulated', detail: `${mhz(req.freq_hz)} · ${req.power_dbm} dBm` }),
  // Deliberately takes no signal: stop is what runs *because* of an abort, so
  // cancelling it with the same signal would leave the DUT transmitting.
  stop: (timeout = 5) =>
    stopped(http<CommandResponse>('/device/stop', {
      method: 'POST',
      body: JSON.stringify({ timeout }),
    })),

  // --- LTE ---
  //
  // Modem power is held by the operator rather than bracketed around each
  // command: it stays up across several sends instead of paying its ~10 s boot
  // every time, and only comes down when they ask. So there is no composite
  // here — aborting a test never powers the modem down.

  /** Slow on purpose — powering the modem up is a radio boot, not a register
   *  write, and the 5 s used elsewhere times out on a cold modem. */
  lteModemOn: (timeout = 10) =>
    http<CommandResponse>('/device/lte/modem-on', {
      method: 'POST',
      body: JSON.stringify({ timeout }),
    }),
  // No signal, for the same reason as `stop`: this is the operator's way out.
  lteModemOff: (timeout = 5) =>
    stopped(http<CommandResponse>('/device/lte/modem-off', {
      method: 'POST',
      body: JSON.stringify({ timeout }),
    })),
  // `start: false` is the LTE abort: it clears the belief like a stop.
  lteCw: (req: LteCwRequest, opts?: Cancel) => {
    const r = http<CommandResponse>('/device/lte/cw', {
      method: 'POST',
      body: JSON.stringify({ timeout: 5, start: true, ...req }),
      signal: opts?.signal,
    })
    return req.start === false ? stopped(r) : transmitting(r, {
      what: 'LTE CW', detail: `EARFCN ${req.earfcn} · ${req.tx_power_dbm} dBm`,
      untilMs: req.time_ms > 0 ? Date.now() + req.time_ms : undefined, lte: true,
    })
  },
  lteModulated: (req: LteModulatedRequest, opts?: Cancel) => {
    const r = http<CommandResponse>('/device/lte/modulated', {
      method: 'POST',
      body: JSON.stringify({ timeout: 5, start: true, ...req }),
      signal: opts?.signal,
    })
    return req.start === false ? stopped(r) : transmitting(r, {
      what: 'LTE modulated', detail: `EARFCN ${req.earfcn} · ${req.tx_power_dbm} dBm`,
      untilMs: req.time_ms > 0 ? Date.now() + req.time_ms : undefined, lte: true,
    })
  },

  /** Read the BLE tone power back. A plain read: the DUT stays on the link. */
  bleTxPowerRead: (opts?: Cancel) =>
    http<BleTxPowerRead>('/device/ble/tx-power', { signal: opts?.signal }),

  /**
   * BLE tone power: set, then save-and-reset so it takes. The DUT reboots and
   * the backend lets go of the link; follow with `ble.relink`.
   */
  bleTxPower: (req: BleTxPowerRequest, opts?: Cancel) =>
    http<BleTxPowerResponse>('/device/ble/tx-power', {
      method: 'POST',
      body: JSON.stringify({ timeout: 5, ...req }),
      signal: opts?.signal,
    }),

  /**
   * Start a BLE test tone. The DUT drops the link for `duration_s` and cannot
   * be stopped early; relink once the duration has run out.
   */
  bleTone: (req: BleToneRequest, opts?: Cancel) =>
    transmitting(http<BleToneResponse>('/device/ble/tone', {
      method: 'POST',
      body: JSON.stringify({ timeout: 3, offset: 0, ...req }),
      signal: opts?.signal,
    }), {
      what: 'BLE tone', detail: `channel ${req.channel}`,
      untilMs: Date.now() + req.duration_s * 1000, unstoppable: true,
    }),

  /**
   * Start BLE modulated test packets. Off the link and unstoppable for
   * `duration_s`, exactly as `bleTone`; relink once it has run out.
   */
  bleTxTest: (req: BleTxTestRequest, opts?: Cancel) =>
    transmitting(http<BleToneResponse>('/device/ble/tx-test', {
      method: 'POST',
      body: JSON.stringify({ timeout: 3, ...req }),
      signal: opts?.signal,
    }), {
      what: 'BLE modulated', detail: `channel ${req.channel}`,
      untilMs: Date.now() + req.duration_s * 1000, unstoppable: true,
    }),
}
