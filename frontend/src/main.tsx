import { createRoot } from 'react-dom/client'
import { installExpandableRows } from './lib/expandRows'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { ThemeModeProvider } from './context/ThemeModeContext'
import { CapabilitiesProvider } from './context/CapabilitiesContext'
import { ConnectionProvider } from './context/ConnectionContext'
import { LogProvider } from './context/LogContext'
import { ChatProvider } from './context/ChatContext'
import { InstrumentsProvider } from './context/InstrumentsContext'
import { NicknamesProvider } from './context/NicknamesContext'
import { PathLossProvider } from './context/PathLossContext'
import { NotifyProvider } from './context/NotifyContext'
import { LiveOutputProvider } from './context/LiveOutputContext'
import App from './App'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      // Re-using a query's cached value while it's "fresh" means re-mounting
      // a page (sidebar nav, tab switch) paints instantly with the last
      // result instead of waiting for a new HTTP round-trip.
      staleTime: 30_000,
      // Keep the cache around for 5 minutes after the last subscriber goes
      // away — covers the common "open another page, come back" pattern.
      gcTime: 5 * 60_000,
    },
  },
})

// StrictMode intentionally omitted: it double-mounts every component and
// double-fires every useEffect in dev, which made hardware-heavy pages feel
// laggy on tab switches. Re-add if you need to audit effect cleanups.
// Any table row with cut-off text opens on a click (lib/expandRows).
installExpandableRows()

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeModeProvider>
      <BrowserRouter>
        <LogProvider>
          {/* Outside the hardware providers: what this build can drive is
              settled before anything tries to drive it. */}
          <CapabilitiesProvider>
          <ConnectionProvider>
            <InstrumentsProvider>
              <NicknamesProvider>
                <PathLossProvider>
                  <NotifyProvider>
                    <ChatProvider>
                      {/* Pages publish into it and the top bar reads it; it
                          talks to no hardware itself. */}
                      <LiveOutputProvider>
                        <App />
                      </LiveOutputProvider>
                    </ChatProvider>
                  </NotifyProvider>
                </PathLossProvider>
              </NicknamesProvider>
            </InstrumentsProvider>
          </ConnectionProvider>
          </CapabilitiesProvider>
        </LogProvider>
      </BrowserRouter>
    </ThemeModeProvider>
  </QueryClientProvider>,
)
