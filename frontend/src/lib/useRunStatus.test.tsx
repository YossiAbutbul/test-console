// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { SEQUENCE_STATUS_KEY, useBackendDown } from './useRunStatus'
import { sequenceApi } from '../api/sequence'

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const seen: boolean[] = []
  const hook = renderHook(() => {
    const down = useBackendDown()
    seen.push(down)
    return down
  }, { wrapper })
  const refetch = () => act(() => client.refetchQueries({ queryKey: SEQUENCE_STATUS_KEY }))
  return { hook, seen, refetch }
}

afterEach(() => vi.restoreAllMocks())

/** A failure that takes a moment, as a 502 through the dev proxy does: long
 *  enough for the pending state between polls to be rendered. */
const slowFail = () => new Promise<never>((_, reject) => setTimeout(() => reject(new Error('502 Bad Gateway')), 20))

describe('useBackendDown', () => {
  it('stays down across polls when the backend never answered', async () => {
    // The app opened with the backend away: no status has ever arrived, which
    // is when react-query resets the query to pending on every refetch.
    vi.spyOn(sequenceApi, 'status').mockImplementation(slowFail)
    const { hook, seen, refetch } = setup()
    await waitFor(() => expect(hook.result.current).toBe(true))
    const from = seen.indexOf(true)
    await refetch()
    await refetch()
    expect(seen.slice(from)).not.toContain(false)
  })

  it('goes down when the backend stops answering, and up when it answers', async () => {
    const status = vi.spyOn(sequenceApi, 'status')
      .mockResolvedValueOnce({ state: 'idle' } as never)
      .mockImplementationOnce(slowFail)
      .mockResolvedValueOnce({ state: 'idle' } as never)
    const { hook, refetch } = setup()
    await waitFor(() => expect(status).toHaveBeenCalledTimes(1))
    expect(hook.result.current).toBe(false)
    await refetch()
    await waitFor(() => expect(hook.result.current).toBe(true))
    await refetch()
    await waitFor(() => expect(hook.result.current).toBe(false))
  })
})
