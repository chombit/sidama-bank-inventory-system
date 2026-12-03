'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Trash2, Plus } from 'lucide-react';
import { createGRVAction, getPurchaseReceiptItemsAction } from '@/app/actions/grv';
import { NativeSelect } from '@/components/data/native-select';

interface GRVFormProps {
  locations: { id: string; name: string }[];
  items: { id: string; name: string; itemCode: string; unitOfMeasurement: string }[];
  purchaseReceipts: {
    id: string;
    receiptNumber: string;
    supplierName?: string;
  }[];
}

type GRVFormStatus = 'pending' | 'inspected' | 'accepted';

interface LineItem {
  itemId: string;
  quantity: string;
  serialNumbers: string;
  conditionNotes: string;
}

function emptyLineItem(): LineItem {
  return {
    itemId: '',
    quantity: '',
    serialNumbers: '',
    conditionNotes: '',
  };
}

export function GRVForm({ locations, items, purchaseReceipts }: GRVFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState('');

  const [receiptId, setReceiptId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [receivedDate, setReceivedDate] = useState(
    new Date().toISOString().split('T')[0],
  );
  const [locationId, setLocationId] = useState('');
  const [inspectionNotes, setInspectionNotes] = useState('');
  const [status, setStatus] = useState<GRVFormStatus>('pending');

  const [lineItems, setLineItems] = useState<LineItem[]>([emptyLineItem()]);

  const addLineItem = () => {
    setLineItems([...lineItems, emptyLineItem()]);
  };

  const removeLineItem = (index: number) => {
    setLineItems(lineItems.filter((_, i) => i !== index));
  };

  const updateLineItem = (index: number, field: keyof LineItem, value: string) => {
    const updated = [...lineItems];
    updated[index] = { ...updated[index], [field]: value };
    setLineItems(updated);
  };

  const loadPurchaseReceiptItems = (prId: string) => {
    if (!prId) {
      setSupplierName('');
      return;
    }

    startTransition(async () => {
      const result = await getPurchaseReceiptItemsAction(prId);
      if (!result.success) {
        setError(result.error);
        return;
      }

      const receipt = purchaseReceipts.find((pr) => pr.id === prId);
      setSupplierName(receipt?.supplierName ?? '');

      setLineItems(
        result.items.map((item) => ({
          itemId: item.itemId,
          quantity: String(item.quantity),
          serialNumbers: '',
          conditionNotes: '',
        })),
      );
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!receivedDate || !locationId) {
      setError('Please fill in the received date and location');
      return;
    }

    if (lineItems.length === 0 || lineItems.some((item) => !item.itemId)) {
      setError('Please add at least one valid item');
      return;
    }

    for (const item of lineItems) {
      const quantity = Number(item.quantity);

      if (!Number.isInteger(quantity) || quantity <= 0) {
        setError('Each quantity must be a whole number greater than 0');
        return;
      }
    }

    startTransition(async () => {
      const formData = new FormData();
      if (receiptId) formData.append('receiptId', receiptId);
      formData.append('receivedDate', receivedDate);
      formData.append('locationId', locationId);
      formData.append('status', status);
      if (inspectionNotes) formData.append('inspectionNotes', inspectionNotes);
      formData.append(
        'items',
        JSON.stringify(
          lineItems.map((item) => ({
            itemId: item.itemId,
            quantity: Number(item.quantity),
            serialNumbers: item.serialNumbers
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean),
            conditionNotes: item.conditionNotes,
          })),
        ),
      );

      const result = await createGRVAction(formData);

      if (!result.success) {
        setError(result.error);
      } else {
        router.push(`/grv/${result.id}`);
        router.refresh();
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Header Information */}
      <Card>
        <CardHeader>
          <CardTitle>GRV Information</CardTitle>
          <CardDescription>ገቢ ደረሰኝ መረጃ - Goods Received Details</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <Label htmlFor="receipt_id">Purchase Receipt (Optional)</Label>
              <NativeSelect
                id="receipt_id"
                value={receiptId}
                onChange={(e) => {
                  setReceiptId(e.target.value);
                  loadPurchaseReceiptItems(e.target.value);
                }}
              >
                <option value="">-- Select Purchase Receipt --</option>
                {purchaseReceipts.map((receipt) => (
                  <option key={receipt.id} value={receipt.id}>
                    {receipt.receiptNumber}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div>
              <Label htmlFor="received_date">
                Received Date <span className="text-red-500">*</span>
              </Label>
              <Input
                id="received_date"
                type="date"
                value={receivedDate}
                onChange={(e) => setReceivedDate(e.target.value)}
                required
              />
            </div>

            <div>
              <Label htmlFor="location">
                Location <span className="text-red-500">*</span>
              </Label>
              <NativeSelect
                id="location"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                required
              >
                <option value="">-- Select Location --</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div>
              <Label htmlFor="status">Status</Label>
              <NativeSelect
                id="status"
                value={status}
                onChange={(e) => setStatus(e.target.value as GRVFormStatus)}
              >
                <option value="pending">Pending Inspection</option>
                <option value="inspected">Inspected</option>
                <option value="accepted">Accepted</option>
              </NativeSelect>
            </div>

            <div className="md:col-span-2">
              <Label>Supplier</Label>
              <p className="flex h-8 items-center rounded-lg border border-input bg-muted/40 px-2.5 text-sm text-muted-foreground">
                {supplierName || 'Derived from the selected purchase receipt'}
              </p>
            </div>
          </div>

          <div>
            <Label htmlFor="inspection_notes">Inspection Notes</Label>
            <textarea
              id="inspection_notes"
              value={inspectionNotes}
              onChange={(e) => setInspectionNotes(e.target.value)}
              className="min-h-[80px] w-full rounded-md border border-input px-3 py-2"
              placeholder="Inspection findings, condition notes, etc."
            />
          </div>
        </CardContent>
      </Card>

      {/* Line Items */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Items Received</CardTitle>
              <CardDescription>የተቀበሉ እቃዎች - Items and Quantities</CardDescription>
            </div>
            <Button type="button" onClick={addLineItem} variant="outline" size="sm">
              <Plus className="h-4 w-4 mr-1" />
              Add Item
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {lineItems.map((item, index) => {
              const selectedItem = items.find((catalogueItem) => catalogueItem.id === item.itemId);

              return (
                <div key={index} className="space-y-3 rounded-lg border p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-medium">Item {index + 1}</span>
                    {lineItems.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeLineItem(index)}
                      >
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </Button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
                    <div className="col-span-2">
                      <Label>
                        Item <span className="text-red-500">*</span>
                      </Label>
                      <NativeSelect
                        value={item.itemId}
                        onChange={(e) => updateLineItem(index, 'itemId', e.target.value)}
                        required
                      >
                        <option value="">-- Select Item --</option>
                        {items.map((catalogueItem) => (
                          <option key={catalogueItem.id} value={catalogueItem.id}>
                            {catalogueItem.itemCode} - {catalogueItem.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>

                    <div>
                      <Label>
                        Quantity <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        type="number"
                        min="1"
                        step="1"
                        value={item.quantity}
                        onChange={(e) => updateLineItem(index, 'quantity', e.target.value)}
                        required
                      />
                    </div>

                    <div>
                      <Label>Unit</Label>
                      <p className="flex h-8 items-center rounded-lg border border-input bg-muted/40 px-2.5 text-sm text-muted-foreground">
                        {selectedItem?.unitOfMeasurement || '—'}
                      </p>
                    </div>

                    <div className="col-span-2">
                      <Label>Serial Numbers</Label>
                      <Input
                        value={item.serialNumbers}
                        onChange={(e) => updateLineItem(index, 'serialNumbers', e.target.value)}
                        placeholder="Comma-separated, if applicable"
                      />
                    </div>
                  </div>

                  <div>
                    <Label>Condition Notes</Label>
                    <Input
                      value={item.conditionNotes}
                      onChange={(e) => updateLineItem(index, 'conditionNotes', e.target.value)}
                      placeholder="Notes about this item's condition..."
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Actions */}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.back()}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Creating...' : 'Create GRV'}
        </Button>
      </div>
    </form>
  );
}
