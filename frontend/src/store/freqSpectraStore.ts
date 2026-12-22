/**
 * The spectra of the Frequency Accuracy pages' results, by the id each result
 * carries (AutoResult.spectrumId). Apart from the pages' own snapshot, which
 * is in localStorage: a trace per point there would fill its ~5 MB, after
 * which nothing is saved (see makePageStore). A page's run replaces its own.
 */
import type { RowSpectrum } from '../types/models'
import { STORAGE_KEYS } from './keys'
import { makePageStore } from './makePageStore'

type Radio = 'LoRa' | 'LTE'

const store = makePageStore<{ spectra?: Partial<Record<Radio, Record<string, RowSpectrum>>> }>(
  STORAGE_KEYS.freqSpectra, {}, { bulk: ['spectra'] },
)

/** Kept as a new object: the store writes what changed by identity. */
export function keepFreqSpectra(radio: Radio, spectra: Record<string, RowSpectrum>): void {
  store.snapshot.spectra = { ...store.snapshot.spectra, [radio]: spectra }
  store.persist()
}

export const freqSpectrumOf = (radio: Radio, id: string | undefined): RowSpectrum | null =>
  (id ? store.snapshot.spectra?.[radio]?.[id] : null) ?? null
