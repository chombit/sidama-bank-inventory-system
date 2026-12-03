'use client'

import { useEffect, useRef, useState } from 'react'
import { keepAlive, signOutIdle } from '@/app/actions/auth'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { IDLE_TIMEOUT_MS, IDLE_WARNING_MS } from '@/lib/security-config'

const HEARTBEAT_MS = 2 * 60 * 1000
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll', 'pointermove'] as const

export function InactivityGuard() {
  const lastActivity = useRef(Date.now())
  const lastHeartbeat = useRef(Date.now())
  const warningRef = useRef(false)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)

  useEffect(() => {
    const markActive = () => {
      if (!warningRef.current) lastActivity.current = Date.now()
    }
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, markActive, { passive: true }))

    const timer = window.setInterval(async () => {
      const t = Date.now()
      const idle = t - lastActivity.current

      if (idle >= IDLE_TIMEOUT_MS) {
        window.clearInterval(timer)
        await signOutIdle()
        return
      }

      if (idle >= IDLE_TIMEOUT_MS - IDLE_WARNING_MS) {
        warningRef.current = true
        setSecondsLeft(Math.ceil((IDLE_TIMEOUT_MS - idle) / 1000))
        return
      }

      // Server sessions only see requests; ping while the user is active so they stay in sync.
      if (lastActivity.current > lastHeartbeat.current && t - lastHeartbeat.current >= HEARTBEAT_MS) {
        lastHeartbeat.current = t
        const { active } = await keepAlive()
        if (!active) window.location.assign('/login?reason=expired')
      }
    }, 1000)

    return () => {
      window.clearInterval(timer)
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, markActive))
    }
  }, [])

  const stayActive = async () => {
    warningRef.current = false
    lastActivity.current = Date.now()
    lastHeartbeat.current = Date.now()
    setSecondsLeft(null)
    const { active } = await keepAlive()
    if (!active) window.location.assign('/login?reason=expired')
  }

  return (
    <Dialog open={secondsLeft !== null} onOpenChange={(open) => !open && void stayActive()}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-deep">Session about to expire</DialogTitle>
          <DialogDescription>
            For security, you will be signed out after {IDLE_TIMEOUT_MS / 60000} minutes of inactivity. Signing out
            in <span className="font-semibold tabular-nums text-foreground">{secondsLeft}s</span>.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => void signOutIdle()}>
            Sign out now
          </Button>
          <Button onClick={() => void stayActive()}>Stay signed in</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
