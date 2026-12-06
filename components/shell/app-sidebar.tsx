'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Bell,
  Boxes,
  Building2,
  ClipboardList,
  FileText,
  Hash,
  KeyRound,
  LayoutDashboard,
  Layers,
  MapPin,
  Package,
  PackageOpen,
  Receipt,
  RotateCcw,
  ScrollText,
  Truck,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { BrandMark } from '@/components/brand-mark'
import type { NavGroup } from '@/lib/navigation'

const ICONS: Record<string, LucideIcon> = {
  '/': LayoutDashboard,
  '/branches': Building2,
  '/departments': Layers,
  '/locations': MapPin,
  '/users': Users,
  '/items': Package,
  '/stock': Boxes,
  '/requests': ClipboardList,
  '/adjustments': Wrench,
  '/returns': RotateCcw,
  '/notifications': Bell,
  '/suppliers': Truck,
  '/purchases': Receipt,
  '/grv': PackageOpen,
  '/giv': FileText,
  '/serials': Hash,
  '/roles': KeyRound,
  '/audit': ScrollText,
}

export function AppSidebar({ groups, roleName }: { groups: NavGroup[]; roleName: string }) {
  const pathname = usePathname()
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href))

  return (
    <Sidebar>
      <SidebarHeader className="bg-deep px-4 py-4">
        <BrandMark inverted />
      </SidebarHeader>
      <SidebarContent className="pt-2">
        {groups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const Icon = ICONS[item.href]
                  const active = isActive(item.href)
                  if (!Icon) {
                    console.warn(`Missing icon for ${item.href}`)
                    return null
                  }
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        isActive={active}
                        render={<Link href={item.href} aria-current={active ? 'page' : undefined} />}
                        className="text-sidebar-foreground data-active:bg-primary data-active:font-medium data-active:text-primary-foreground data-active:hover:bg-brand-hover data-active:hover:text-primary-foreground"
                      >
                        <Icon aria-hidden="true" />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="border-t px-4 py-3">
        <p className="text-xs text-muted-foreground">
          Signed in as <span className="font-medium text-foreground">{roleName}</span>
        </p>
      </SidebarFooter>
    </Sidebar>
  )
}
