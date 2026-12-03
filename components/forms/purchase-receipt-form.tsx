'use client'

import { useActionState, useState } from 'react'
import { Plus, Trash2, Calculator } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { createPurchaseReceipt } from '@/app/actions/purchases'
import type { ActionState, Item, Supplier } from '@/lib/types'
import { formatCurrency } from '@/lib/format'

const initial: ActionState = { status: 'idle' }
const VAT_RATE = 0.15

interface LineItem {
  itemId: string
  quantity: number
  unitPrice: number
}

interface PurchaseReceiptFormProps {
  suppliers: Supplier[]
  items: Item[]
  nextReceiptNumber: string
  onSuccess?: () => void
}

export function PurchaseReceiptForm({ suppliers, items, nextReceiptNumber, onSuccess }: PurchaseReceiptFormProps) {
  const [state, formAction, pending] = useActionState(createPurchaseReceipt, initial)
  const [lineItems, setLineItems] = useState<LineItem[]>([{ itemId: '', quantity: 1, unitPrice: 0 }])

  if (state.status === 'success' && onSuccess) {
    setTimeout(onSuccess, 100)
  }

  const addLineItem = () => {
    setLineItems([...lineItems, { itemId: '', quantity: 1, unitPrice: 0 }])
  }

  const removeLineItem = (index: number) => {
    if (lineItems.length > 1) {
      setLineItems(lineItems.filter((_, i) => i !== index))
    }
  }

  const updateLineItem = (index: number, field: keyof LineItem, value: string | number) => {
    const updated = [...lineItems]
    updated[index] = { ...updated[index], [field]: value }
    setLineItems(updated)
  }

  const calculateLineTotals = (quantity: number, unitPrice: number) => {
    const subtotal = quantity * unitPrice
    const vat = subtotal * VAT_RATE
    const total = subtotal + vat
    return { subtotal, vat, total }
  }

  const calculateGrandTotals = () => {
    let totalBeforeVat = 0
    let totalVat = 0

    lineItems.forEach((item) => {
      if (item.itemId && item.quantity > 0 && item.unitPrice > 0) {
        const { subtotal, vat } = calculateLineTotals(item.quantity, item.unitPrice)
        totalBeforeVat += subtotal
        totalVat += vat
      }
    })

    return {
      totalBeforeVat,
      totalVat,
      totalWithVat: totalBeforeVat + totalVat,
    }
  }

  const { totalBeforeVat, totalVat, totalWithVat } = calculateGrandTotals()

  const handleSubmit = (formData: FormData) => {
    // Add line items as JSON
    formData.append('lineItems', JSON.stringify(lineItems))
    formAction(formData)
  }

  return (
    <form action={handleSubmit} className="flex flex-col gap-6">
      {state.status === 'error' && state.message && (
        <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {state.message}
        </div>
      )}

      {/* Header Section */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="receiptNumber">
            Receipt Number <span className="text-destructive">*</span>
          </Label>
          <Input
            id="receiptNumber"
            name="receiptNumber"
            defaultValue={nextReceiptNumber}
            required
            placeholder="e.g., PR-2024-0001"
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="purchaseDate">
            Purchase Date <span className="text-destructive">*</span>
          </Label>
          <Input
            id="purchaseDate"
            name="purchaseDate"
            type="date"
            defaultValue={new Date().toISOString().split('T')[0]}
            required
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="supplierId">
            Supplier <span className="text-destructive">*</span>
          </Label>
          <Select name="supplierId" required>
            <SelectTrigger id="supplierId">
              <SelectValue placeholder="Select supplier" />
            </SelectTrigger>
            <SelectContent>
              {suppliers.map((supplier) => (
                <SelectItem key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="paymentStatus">Payment Status</Label>
          <Select name="paymentStatus" defaultValue="pending">
            <SelectTrigger id="paymentStatus">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="partial">Partially Paid</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-2 sm:col-span-2">
          <Label htmlFor="notes">Notes</Label>
          <Input id="notes" name="notes" placeholder="Optional notes" />
        </div>
      </div>

      {/* Line Items Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Line Items</h3>
          <Button type="button" size="sm" variant="outline" onClick={addLineItem}>
            <Plus className="size-4" />
            Add Item
          </Button>
        </div>

        <div className="space-y-2">
          {lineItems.map((lineItem, index) => {
            const item = items.find((i) => i.id === lineItem.itemId)
            const { subtotal, vat, total } = calculateLineTotals(lineItem.quantity, lineItem.unitPrice)

            return (
              <div key={index} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-12 sm:items-end">
                <div className="flex flex-col gap-1.5 sm:col-span-4">
                  <Label className="text-xs">Item</Label>
                  <Select
                    value={lineItem.itemId}
                    onValueChange={(value) => {
                      if (!value) return
                      updateLineItem(index, 'itemId', value)
                      const selectedItem = items.find((i) => i.id === value)
                      if (selectedItem) {
                        updateLineItem(index, 'unitPrice', selectedItem.unitCost)
                      }
                    }}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="Select item" />
                    </SelectTrigger>
                    <SelectContent>
                      {items.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.itemCode} - {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label className="text-xs">Quantity</Label>
                  <Input
                    type="number"
                    min="1"
                    value={lineItem.quantity}
                    onChange={(e) => updateLineItem(index, 'quantity', parseInt(e.target.value) || 1)}
                    className="h-9"
                  />
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label className="text-xs">Unit Price</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={lineItem.unitPrice}
                    onChange={(e) => updateLineItem(index, 'unitPrice', parseFloat(e.target.value) || 0)}
                    className="h-9"
                  />
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-3">
                  <Label className="text-xs">Line Total (with VAT)</Label>
                  <div className="flex h-9 items-center rounded-md bg-muted px-3 text-sm">
                    {formatCurrency(total)} ETB
                  </div>
                </div>

                <div className="sm:col-span-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => removeLineItem(index)}
                    disabled={lineItems.length === 1}
                    className="h-9 w-full"
                  >
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>

                {item && (
                  <div className="text-xs text-muted-foreground sm:col-span-12">
                    {item.unitOfMeasurement} | Subtotal: {formatCurrency(subtotal)} ETB + VAT (15%): {formatCurrency(vat)} ETB
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Totals Summary */}
      <div className="rounded-lg border bg-muted/30 p-4">
        <div className="flex items-center gap-2 mb-3">
          <Calculator className="size-4 text-brand" />
          <h3 className="text-sm font-medium">Purchase Summary</h3>
        </div>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Total Before VAT (ጠ/ዋጋ):</span>
            <span className="font-medium">{formatCurrency(totalBeforeVat)} ETB</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">VAT 15% (ቫት):</span>
            <span className="font-medium">{formatCurrency(totalVat)} ETB</span>
          </div>
          <div className="flex justify-between border-t pt-2">
            <span className="font-medium">Total With VAT (ጠ/ከነ ቫት):</span>
            <span className="text-lg font-semibold text-brand">{formatCurrency(totalWithVat)} ETB</span>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-3 pt-2">
        <Button type="submit" disabled={pending || lineItems.length === 0 || totalWithVat === 0}>
          {pending ? 'Creating...' : 'Create Purchase Receipt'}
        </Button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Dialog wrapper — keeps the form's own useActionState intact while
// providing open/close control from a trigger button.
// ---------------------------------------------------------------------------
export function PurchaseReceiptDialog({
  trigger,
  suppliers,
  items,
  nextReceiptNumber,
}: {
  trigger: React.ReactElement
  suppliers: Supplier[]
  items: Item[]
  nextReceiptNumber: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>New purchase receipt</DialogTitle>
          <DialogDescription>
            Create a new purchase invoice with line items and automatic VAT (ግዥ ደረሰኝ).
          </DialogDescription>
        </DialogHeader>
        {open && (
          <PurchaseReceiptForm
            suppliers={suppliers}
            items={items}
            nextReceiptNumber={nextReceiptNumber}
            onSuccess={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
