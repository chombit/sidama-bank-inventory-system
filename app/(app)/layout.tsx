import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { AppSidebar } from '@/components/shell/app-sidebar'
import { TopBar } from '@/components/shell/top-bar'
import { InactivityGuard } from '@/components/shell/inactivity-guard'
import { requireSession } from '@/lib/server/access'
import { findBranch } from '@/lib/server/db'
import { navForPermissions } from '@/lib/navigation'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireSession()
  const branch = await findBranch(ctx.user.branchId)

  return (
    <SidebarProvider>
      <AppSidebar groups={navForPermissions(ctx.permissions)} roleName={ctx.roleName} />
      <SidebarInset className="min-w-0">
        <TopBar
          fullName={ctx.user.fullName}
          username={ctx.user.username}
          roleName={ctx.roleName}
          branchName={branch ? `${branch.name} (${branch.code})` : 'Sidama Bank'}
        />
        <div className="flex flex-1 flex-col gap-6 p-4 md:p-6 lg:p-8">{children}</div>
      </SidebarInset>
      <InactivityGuard />
    </SidebarProvider>
  )
}
