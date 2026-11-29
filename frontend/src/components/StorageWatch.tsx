/**
 * A standing notice when browser storage is full.
 *
 * Settings, plans and every page's last results live in localStorage. When
 * it filled, each save failed without a word: plan edits, path loss and the
 * theme stopped sticking, and a reload brought back an older state. This says
 * so once, with what to do. Renders nothing itself.
 */
import { useEffect } from 'react'
import { useNotify } from '../context/NotifyContext'
import { STORAGE_FULL_EVENT } from '../store/persistent'

export function StorageWatch() {
  const notify = useNotify()
  useEffect(() => {
    const onFull = () => notify.notice('storage-full', 'warning',
      'Settings and results are no longer being saved in this browser. Export or add the results '
      + 'you need to a report, then Clear old results on the sweep pages to make room.',
      'Browser storage is full')
    window.addEventListener(STORAGE_FULL_EVENT, onFull)
    return () => window.removeEventListener(STORAGE_FULL_EVENT, onFull)
  }, [notify])
  return null
}
