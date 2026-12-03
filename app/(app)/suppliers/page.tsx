import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { StatusBadge } from '@/components/data/status-badge'
import { CreateTrigger, EditTrigger } from '@/components/data/triggers'
import { SupplierForm } from '@/components/forms/supplier-form'
import { can, requirePermission } from '@/lib/server/access'
import { listSuppliers } from '@/lib/server/queries-suppliers'

export const metadata: Metadata = { title: 'Suppliers' }

interface SearchParams {
  status?: string
  search?: string
}

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePermission('suppliers.view', 'suppliers')
  const canManage = can(ctx, 'suppliers.manage')

  const params = await searchParams
  const filters = {
    status: params.status,
    search: params.search,
  }

  const suppliers = await listSuppliers(filters)

  const statusOptions = [
    { value: 'active', label: 'Active' },
    { value: 'inactive', label: 'Inactive' },
  ]

  return (
    <>
      <PageHeader
        title="Suppliers"
        description="Manage suppliers and vendors who provide goods to the bank."
        actions={
          canManage && (
            <SupplierForm trigger={<CreateTrigger label="New supplier" />} />
          )
        }
      />

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search suppliers..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: statusOptions,
            },
          ]}
        />

        {suppliers.length === 0 ? (
          <EmptyState
            filtered={Boolean(filters.status || filters.search)}
            title="No suppliers found"
            description={
              filters.status || filters.search
                ? 'Try adjusting your filters.'
                : 'Get started by adding your first supplier.'
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Supplier name</TableHead>
                <TableHead>TIN number</TableHead>
                <TableHead>Contact person</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Status</TableHead>
                {canManage && (
                  <TableHead className="w-12 pr-4">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {suppliers.map((supplier) => (
                <TableRow key={supplier.id}>
                  <TableCell className="pl-4">
                    <div className="flex flex-col">
                      <span className="font-medium">{supplier.name}</span>
                      {supplier.address && (
                        <span className="text-xs text-muted-foreground">{supplier.address}</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className="font-mono text-sm">{supplier.tinNumber || '—'}</span>
                  </TableCell>
                  <TableCell>{supplier.contactPerson || '—'}</TableCell>
                  <TableCell>
                    {supplier.phone ? (
                      <a href={`tel:${supplier.phone}`} className="text-sm text-brand hover:underline">
                        {supplier.phone}
                      </a>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell>
                    {supplier.email ? (
                      <a href={`mailto:${supplier.email}`} className="text-sm text-brand hover:underline">
                        {supplier.email}
                      </a>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={supplier.status} />
                  </TableCell>
                  {canManage && (
                    <TableCell className="pr-4">
                      <SupplierForm
                        supplier={supplier}
                        trigger={<EditTrigger label={`Edit ${supplier.name}`} />}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DataCard>
    </>
  )
}
