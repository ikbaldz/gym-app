import { lazy, Suspense, useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router'
import { Licensed } from './screens/Activate'
import { AddMember } from './screens/AddMember'
import { Home } from './screens/Home'
import { Locked } from './screens/Locked'
import { Member } from './screens/Member'
import { Members } from './screens/Members'
import { Prices } from './screens/Prices'

// Dev only: the build drops this branch, so the kit never ships.
const Kit = import.meta.env.DEV ? lazy(() => import('./kit/Kit')) : null
const Dashboard = import.meta.env.DEV ? lazy(async () => ({ default: (await import('./screens/Dashboard')).Dashboard })) : null

/**
 * Keeps the old screen up until both can be pictured, so that one pushes the other out (screens.css).
 * A tapped row has its own transition (morph.ts), and a screen that only rewrites its URL does not move.
 */
function Pages() {
  const location = useLocation()
  const type = useNavigationType()
  const [shown, setShown] = useState(location)
  useLayoutEffect(() => {
    if (location === shown) return
    // A filter or a search rewrites the URL of the same screen: nothing enters again.
    const same = location.pathname === shown.pathname
    if (same) document.documentElement.dataset.entered = ''
    const moved = type !== 'REPLACE' && location.pathname !== shown.pathname
    const grows = type !== 'POP' && location.state?.grows
    // Set before the old screen is pictured: the direction decides what is pictured.
    if (moved) document.documentElement.dataset.nav = type === 'POP' ? 'back' : grows ? 'grow' : 'forward'
    const show = () => {
      flushSync(() => setShown(location))
      // Cleared only now, with the old screen gone, so that it does not enter a second time.
      if (!same) delete document.documentElement.dataset.entered
    }
    // Still before the next paint.
    if (!moved || grows || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return queueMicrotask(show)
    // Skipped (the app went to the background): the page has changed all the same.
    document.startViewTransition(show).ready.catch(() => {})
  }, [location, shown, type])

  return (
    <Routes location={shown}>
      <Route path="/" element={<Home />} />
      <Route path="/members" element={<Members />} />
      {Dashboard && <Route path="/dashboard" element={<Suspense><Dashboard /></Suspense>} />}
      <Route path="/prices" element={<Prices />} />
      <Route path="/members/:id" element={<Member />} />
      <Route path="/add" element={<AddMember />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export function App() {
  if (Kit && location.pathname === '/kit') {
    return (
      <Suspense>
        <Kit />
      </Suspense>
    )
  }
  const app = (
    <BrowserRouter>
      <Pages />
    </BrowserRouter>
  )
  // Development runs without a key or a PIN.
  return import.meta.env.DEV ? app : (
    <Licensed>
      <Locked>{app}</Locked>
    </Licensed>
  )
}
