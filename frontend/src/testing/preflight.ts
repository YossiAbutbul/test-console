/**
 * Answering the run preflight from a component test.
 *
 * A test rig starts with an empty path-loss table, so every sweep's first Run
 * stops at the preflight's "Path loss not calibrated" question before anything
 * reaches the backend. A test about what the run sends answers it as the
 * operator would, rather than seeding a table, which would also change the
 * `path_loss` the run carries and so every body the tests pin.
 */
import { act, screen } from '@testing-library/react'

/** Wait for the preflight's Run anyway and press it. */
export async function runAnyway(): Promise<void> {
  const key = await screen.findByRole('button', { name: /run anyway/i }, { timeout: 5000 })
  act(() => key.click())
}
