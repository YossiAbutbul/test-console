export interface ScannedDevice {
  address: string
  name?: string | null
  rssi?: number | null
  metadata: Record<string, unknown>
}

export interface ScanRequest {
  duration: number
}

export interface ConnectRequest {
  address: string
  timeout?: number
}

export interface ConnectionStatus {
  connected: boolean
  address?: string | null
  name?: string | null
  transport_ready: boolean
  transport_error?: string | null
  write_uuid?: string | null
  notify_uuid?: string | null
}

export interface LoraCwRequest {
  freq_hz: number
  power_dbm: number
  pa_duty_cycle: number
  hp_max: number
  pa_mode?: number
  timeout?: number
}

/**
 * HWTP_MODEM_TEST_RF_CW.
 *
 * Units match the wire: `time_ms` in milliseconds, `offset_hz` in Hz. The page
 * takes the duration in seconds because a test runs for tens of them, and
 * converts on the way out. `tx_power_dbm` is real dBm — the backend scales it
 * to the 0.01 dBm the wire carries, and caps it at the modem's 23 dBm.
 */
export interface LteCwRequest {
  earfcn: number
  time_ms: number
  tx_power_dbm: number
  offset_hz?: number
  /** true = START_TX_TEST, false = ABORT_TEST */
  start?: boolean
  timeout?: number
}

export interface LteModulatedRequest {
  earfcn: number
  time_ms: number
  tx_power_dbm: number
  /** 0=1.4, 1=3, 2=5, 3=10, 4=15, 5=20 MHz */
  bandwidth: number
  mcs: number
  rb_count: number
  /** Both default to 0 on the backend, and the automation never sends
   *  anything else — the byte order of these two is the one part of the frame
   *  the captures do not pin. */
  rb_start?: number
  nb_index?: number
  /** true = START_TX_TEST, false = ABORT_TEST */
  start?: boolean
  timeout?: number
}

export interface LoraPowerRequest {
  freq_hz: number
  power_dbm: number
  pa_mode?: number
  timeout?: number
}

export interface LoraModulatedRequest {
  bandwidth: number
  freq_hz: number
  power_dbm: number
  modem: number
  datarate: number
  timeout?: number
}

export interface StopRequest {
  timeout?: number
}

export interface CommandResponse {
  ok: boolean
  status: number
  tx_hex: string
  rx_hex: string
  reply_opcode_hex: string
  reply_payload_hex: string
}

/** One group of combinations in a multi-range plan. Mirrors `SweepBlock` in
 *  backend/sweep/models.py. */
export interface SweepBlock {
  power_values: number[]
  duty_values: number[]
  hp_values: number[]
  /** This range's own PA mode; absent, the run's `pa_mode`. */
  pa_mode?: number
}

export interface SweepConfig {
  freq_hz: number
  power_values: number[]
  duty_values: number[]
  hp_values: number[]
  /** Multi-range plan. Omitted or empty means the three lists above are run as
   *  a single cross-product, which is what the simple form sends. */
  blocks?: SweepBlock[]
  settle_ms: number
  cmd_timeout_s: number
  pa_mode?: number
  path_loss_db?: number
  /** Off skips the DC analyzer entirely -- not opened, not read. Defaults to
   *  on in backend/sweep/models.py, so an older client still measures CC. */
  measure_current?: boolean
  /** What reads TX power. Defaults to the sensor in backend/sweep/models.py. */
  power_source?: PowerSource
  spectrum?: SpectrumSweepSettings
  /** Set when the run re-measures part of an earlier one: the measured-power
   *  tabs it took and where the configurations came from. */
  remeasure?: { from_dbm: number; to_dbm: number; source?: string | null }
}

export type PowerSource = 'sensor' | 'spectrum'

/** Mirrors SpectrumSettings in backend/sweep/models.py. Centred on the
 *  sweep's frequency; the analyzer's reference offset is zeroed by the run. */
export interface SpectrumSweepSettings {
  span_hz: number
  rbw_hz: number
  vbw_hz: number
  detector: string
}

export interface StartRequest {
  config: SweepConfig
  power_sensor_serial?: string | null
  dc_analyzer_resource?: string | null
  dc_analyzer_channel: number
  spectrum_address?: string | null
}

export type RunState = 'idle' | 'running' | 'done' | 'cancelled' | 'error'

export interface ResultRow {
  idx: number
  freq_hz: number
  power_dbm_setting: number
  pa_duty_cycle: number
  hp_max: number
  /** PA mode the step was sent with; absent on imported rows. */
  pa_mode?: number | null
  tx_power_dbm?: number | null
  current_a?: number | null
  voltage_v?: number | null
  tx_hex: string
  rx_hex: string
  ok: boolean
  status: number
  error?: string | null
  t_ms: number
}

/** The analyzer's sweep a reading was taken from (backend/spectrum/snapshot.py).
 *  Absent when the power sensor read it, and on imported rows. */
export interface RowSpectrum {
  /** As the analyzer read it; `loss_db` is added for the level at the unit. */
  dbm: number[]
  start_hz: number
  stop_hz: number
  /** How it was captured: only traces captured alike are averaged. */
  capture: string
  loss_db: number
}

export interface RunStatus {
  state: RunState
  completed: number
  total: number
  started_at?: number | null
  finished_at?: number | null
  error?: string | null
  config?: SweepConfig | null
  last_row?: ResultRow | null
  /** Where the backend saved the finished run's workbook on its own. */
  autosave_path?: string | null
}

/** One row of the Meter Information read.
 *
 *  `ok: false` is an answer, not a transport failure — a unit that declines a
 *  query (status != 0) is what the dialog shows as "Not Supported". `raw_hex`
 *  travels even on success: these layouts were decoded from a single capture,
 *  so the bytes are worth keeping next to the value. Mirrors
 *  `MeterInfoField` in backend/api/device/info.py.
 */
export interface MeterInfoField {
  key: string
  label: string
  ok: boolean
  status: number
  raw_hex: string
  value?: string | null
  error?: string | null
}

export interface MeterInfoResponse {
  fields: MeterInfoField[]
}

/** App mode options, served from the backend so the names have one home.
 *  Mirrors `APP_MODES` in backend/device/info.py. */
export interface AppModeOption {
  mode: number
  label: string
}

export interface AppModesResponse {
  modes: AppModeOption[]
}

/** Result of a mode change.
 *
 *  `acknowledged` and `ok` are separate questions: the unit saves the mode and
 *  resets, so a reply can go missing because the link dropped underneath it.
 *  `acknowledged: false` is neither success nor failure. Mirrors
 *  `SetAppModeResponse` in backend/api/device/info.py. */
export interface SetAppModeResponse {
  mode: number
  label: string
  acknowledged: boolean
  ok: boolean
  status: number
  tx_hex: string
  rx_hex: string
  error?: string | null
}

/** Primary/secondary channel options. Same {mode,label} shape as app modes.
 *  Mirrors `ChannelOptionsResponse` in backend/api/device/info.py. */
export interface ChannelOptionsResponse {
  primary: AppModeOption[]
  secondary: AppModeOption[]
}

/** Result of a channel change. Same three-way shape as SetAppModeResponse:
 *  whether the unit answered is a separate question from whether it agreed. */
export interface SetChannelsResponse {
  primary: number
  secondary: number
  primary_label: string
  secondary_label: string
  acknowledged: boolean
  ok: boolean
  status: number
  tx_hex: string
  rx_hex: string
  error?: string | null
}

/** Outcome of `POST /device/save-reset`.
 *
 *  Success means the meter accepted the command and is going down — the BLE
 *  link drops and stays down until something reconnects. That is the expected
 *  result, not an error. Mirrors `SaveResetResponse` in
 *  backend/api/device/info.py. */
export interface SaveResetResponse {
  acknowledged: boolean
  ok: boolean
  status: number
  tx_hex: string
  rx_hex: string
  error?: string | null
}

/**
 * One BLE radio test frame's outcome. Mirrors `BleWrite` in
 * backend/api/device/ble.py.
 *
 * `acknowledged` and `ok` are different questions: both BLE test commands
 * take the DUT off the link, so a reply can go missing because the DUT did
 * what it was asked. `acknowledged: false` is doubtful, not failed -- the
 * relink after it is how the page finds out.
 */
export interface BleWrite {
  acknowledged: boolean
  ok: boolean
  status: number
  tx_hex: string
  rx_hex: string
  error?: string | null
}

/** Set the tone power and save-and-reset so it takes. `param` is the
 *  firmware's own unit (6-31), not dBm. */
export interface BleTxPowerRequest {
  param: number
  timeout?: number
}

/** `reset` is absent when the set was refused -- nothing was reset. */
export interface BleTxPowerResponse {
  set: BleWrite
  reset?: BleWrite | null
  /** The backend let go of the link; the page relinks next. */
  released: boolean
}

/** The tone power read back. `param` is null when it cannot be trusted --
 *  no reply, a refusal, or a value that does not decode -- and `error` says
 *  which. Mirrors `BleTxPowerReadResponse`. */
export interface BleTxPowerRead {
  ok: boolean
  status: number
  param: number | null
  tx_hex: string
  rx_hex: string
  data_hex: string
  error?: string | null
}

export interface BleToneRequest {
  /** BLE RF channel 0-39, at 2402 + 2*channel MHz. */
  channel: number
  /** 1-255 s. The DUT is off the link, and cannot be stopped, for all of it. */
  duration_s: number
  /** Offset from the channel centre, raw firmware value. */
  offset?: number
  timeout?: number
}

/** Modulated test packets (HWTP_BleTxTestParams_t). Mirrors
 *  `BleTxTestRequest` in backend/api/device/ble.py; answered with a
 *  `BleToneResponse`, since the DUT leaves the link the same way. */
export interface BleTxTestRequest {
  channel: number
  /** 1-255 s, as the tone. */
  duration_s: number
  /** Payload bytes, 0-37. */
  data_length?: number
  /** HWTP_BlePayloadPattern_e, raw. */
  payload_pattern?: number
  /** HWTP_BlePhyType_e, raw. */
  phy_type?: number
  timeout?: number
}

export interface BleToneResponse extends BleWrite {
  freq_hz: number
  duration_s: number
  released: boolean
}
