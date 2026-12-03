import type { Metadata } from 'next'
import { PageHeader } from '@/components/data/page-header'
import { GRVForm } from '@/components/forms/grv-form'
import { requirePermission } from '@/lib/server/access'
import { listItems, scopedLocations } from '@/lib/server/queries'
import { listPurchaseReceipts } from '@/lib/server/queries-purchases'

export const metadata: Metadata = { title: 'New Goods Receiving Voucher' }

export default async function NewGRVPage() {
  const ctx = await requirePermission('grv.manage', 'grv')

  const [locations, items, purchaseReceipts] = await Promise.all([
    scopedLocations(ctx),
    listItems(ctx),
    listPurchaseReceipts(),
  ])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="New Goods Receiving Voucher"
        description="ገቢ ደረሰኝ - Record goods received against a purchase receipt."
      />

      <GRVForm
        locations={locations
          .filter((location) => location.status === 'active')
          .map((location) => ({ id: location.id, name: location.name }))}
        items={items
          .filter((item) => item.status === 'active')
          .map((item) => ({
            id: item.id,
            name: item.name,
            itemCode: item.itemCode,
            unitOfMeasurement: item.unitOfMeasurement,
          }))}
        purchaseReceipts={purchaseReceipts.map((receipt) => ({
          id: receipt.id,
          receiptNumber: receipt.receiptNumber,
          supplierName: receipt.supplierName,
        }))}
      />
    </div>
  )
}
