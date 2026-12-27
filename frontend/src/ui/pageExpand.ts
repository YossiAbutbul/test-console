import { createContext, useContext } from 'react'

/** The page on screen over the room of both side panels (App). */
export interface PageExpand {
  expanded: boolean
  setExpanded: (on: boolean) => void
}

export const PageExpandContext = createContext<PageExpand>({ expanded: false, setExpanded: () => {} })

export const usePageExpand = () => useContext(PageExpandContext)
