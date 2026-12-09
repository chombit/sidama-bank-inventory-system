import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { REPORT_FILTER_LABELS, REPORT_STATUS_OPTIONS, type ReportFilterKey } from '@/lib/reports'
import type { ReportOptions } from '@/lib/server/queries-reports'
import { NativeSelect } from './native-select'

export interface ReportFilterValues {
  q?: string
  branch?: string
  department?: string
  location?: string
  category?: string
  status?: string
  from?: string
  to?: string
  user?: string
  method?: string
  vendor?: string
  asset?: string
  item?: string
  round?: string
  age?: string
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex min-w-40 flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

const DISPOSAL_METHODS = [
  { value: 'scrap', label: 'Scrap' },
  { value: 'sale', label: 'Sale' },
  { value: 'donation', label: 'Donation' },
  { value: 'transfer_out', label: 'Transfer out' },
]

export function ReportFilters({
  basePath,
  filters,
  options,
  values,
}: {
  basePath: string
  filters: ReportFilterKey[]
  options: ReportOptions
  values: ReportFilterValues
}) {
  const has = (key: ReportFilterKey) => filters.includes(key)
  // Asset and item codes are always available for the movement history report, even
  // though they are not catalogue lookups.
  const showSearch = !has('asset') && !has('item')

  return (
    <form method="get" className="flex flex-wrap items-end gap-3 border-b p-4">
      {showSearch && (
        <Field label="Search">
          <Input name="q" defaultValue={values.q ?? ''} placeholder="Reference, item or name…" />
        </Field>
      )}

      {has('branch') && (
        <Field label={REPORT_FILTER_LABELS.branch}>
          <NativeSelect name="branch" defaultValue={values.branch ?? ''}>
            <option value="">All branches</option>
            {options.branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {has('department') && (
        <Field label={REPORT_FILTER_LABELS.department}>
          <NativeSelect name="department" defaultValue={values.department ?? ''}>
            <option value="">All departments</option>
            {options.departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name} · {department.branchName}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {has('location') && (
        <Field label={REPORT_FILTER_LABELS.location}>
          <NativeSelect name="location" defaultValue={values.location ?? ''}>
            <option value="">All locations</option>
            {options.locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name} · {location.branchName}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {has('category') && (
        <Field label={REPORT_FILTER_LABELS.category}>
          <NativeSelect name="category" defaultValue={values.category ?? ''}>
            <option value="">All categories</option>
            {options.categories.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {has('status') && (
        <Field label={REPORT_FILTER_LABELS.status}>
          <NativeSelect name="status" defaultValue={values.status ?? ''}>
            <option value="">All statuses</option>
            {REPORT_STATUS_OPTIONS.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {has('user') && (
        <Field label={REPORT_FILTER_LABELS.user}>
          <NativeSelect name="user" defaultValue={values.user ?? ''}>
            <option value="">All users</option>
            {options.users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.fullName}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {has('round') && (
        <Field label={REPORT_FILTER_LABELS.round}>
          <NativeSelect name="round" defaultValue={values.round ?? ''}>
            <option value="">All rounds</option>
            {options.rounds.map((round) => (
              <option key={round.id} value={round.id}>
                {round.reference}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {has('vendor') && (
        <Field label={REPORT_FILTER_LABELS.vendor}>
          <Input name="vendor" defaultValue={values.vendor ?? ''} placeholder="Vendor name" />
        </Field>
      )}

      {has('method') && (
        <Field label={REPORT_FILTER_LABELS.method}>
          <NativeSelect name="method" defaultValue={values.method ?? ''}>
            <option value="">All methods</option>
            {DISPOSAL_METHODS.map((method) => (
              <option key={method.value} value={method.value}>
                {method.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}

      {has('asset') && (
        <Field label={REPORT_FILTER_LABELS.asset}>
          <Input name="asset" defaultValue={values.asset ?? ''} placeholder="e.g. AST-2026-00001" />
        </Field>
      )}

      {has('item') && (
        <Field label={REPORT_FILTER_LABELS.item}>
          <Input name="item" defaultValue={values.item ?? ''} placeholder="e.g. IT-005" />
        </Field>
      )}

      {has('age') && (
        <Field label={REPORT_FILTER_LABELS.age}>
          <Input type="number" min={1} name="age" defaultValue={values.age ?? ''} placeholder="e.g. 7" />
        </Field>
      )}

      {has('from') && (
        <Field label={REPORT_FILTER_LABELS.from}>
          <Input type="date" name="from" defaultValue={values.from ?? ''} />
        </Field>
      )}

      {has('to') && (
        <Field label={REPORT_FILTER_LABELS.to}>
          <Input type="date" name="to" defaultValue={values.to ?? ''} />
        </Field>
      )}

      <div className="flex items-center gap-2 pb-0.5">
        <Button type="submit" size="sm">
          Apply
        </Button>
        <Link
          href={basePath}
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Reset
        </Link>
      </div>
    </form>
  )
}
