'use client'

import { ChevronDown, LogOut } from 'lucide-react'
import { signOut } from '@/app/actions/auth'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { Separator } from '@/components/ui/separator'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface TopBarProps {
  fullName: string
  username: string
  roleName: string
  branchName: string
}

export function TopBar({ fullName, username, roleName, branchName }: TopBarProps) {
  const initials = fullName
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-card px-4">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="h-5" />
      <p className="hidden text-sm text-muted-foreground sm:block">
        <span className="font-medium text-foreground">{branchName}</span>
      </p>
      <div className="ml-auto">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
            <span className="flex size-8 items-center justify-center rounded-full bg-brand-light text-xs font-semibold text-brand-hover">
              {initials}
            </span>
            <span className="hidden flex-col leading-tight md:flex">
              <span className="text-sm font-medium">{fullName}</span>
              <span className="text-xs text-muted-foreground">{roleName}</span>
            </span>
            <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-foreground">{fullName}</span>
                <span className="font-mono text-xs font-normal">@{username}</span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void signOut()} className="text-deep">
              <LogOut aria-hidden="true" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
