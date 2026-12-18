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
  suppliers: { id: string; name: string }[];
  purchaseReceipts: {
    id: string;
    receiptNumber: string;
    supplierName?: string;
  }[];
}

type GRVFormStatus = 'pending' | 'inspected' | 'accepted';
type ItemType = 'consumable' | 'fixed_asset';

interface NewItemDetails {
  category: string;
  itemType: ItemType;
  description: string;
  hasSerialNumbers: boolean;
}

interface LineItem {
  itemId: string;
  itemQuery: string;
  quantity: string;
  unit: string;
  serialNumbers: string;
  conditionNotes: string;
  newItem: NewItemDetails;
}

const UNIT_SUGGESTIONS = [
  'Pieces',
  'Boxes',
  'Sets',
  'Packs',
  'Litres',
  'Kilograms',
  'Reams',
  'Cartons',
  'Units',
  'Rolls',
  'Booklets',
  'Pads',
  'Jerrycans',
];

function emptyLineItem(): LineItem {
  return {
    itemId: '',
    itemQuery: '',
    quantity: '',
    unit: '',
    serialNumbers: '',
    conditionNotes: '',
    newItem: {
      category: 'General',
      itemType: 'consumable',
      description: '',
      hasSerialNumbers: false,
    },
  };
}

function itemLabel(item: { itemCode: string; name: string }) {
  return `${item.itemCode} - ${item.name}`;
}

export function GRVForm({ locations, items, suppliers, purchaseReceipts }: GRVFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState('');

  const [receiptReference, setReceiptReference] = useState('');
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

  const updateLineItem = <K extends keyof LineItem>(
    index: number,
    field: K,
    value: LineItem[K],
  ) => {
    const updated = [...lineItems];
    updated[index] = { ...updated[index], [field]: value };
    setLineItems(updated);
  };

  const updateNewItem = <K extends keyof NewItemDetails>(
    index: number,
    field: K,
    value: NewItemDetails[K],
  ) => {
    const updated = [...lineItems];
    updated[index] = {
      ...updated[index],
      newItem: { ...updated[index].newItem, [field]: value },
    };
    setLineItems(updated);
  };

  const resolveCatalogueItem = (value: string) => {
    const normalised = value.trim().toLowerCase();
    if (!normalised) return undefined;
    return (
      items.find((item) => itemLabel(item).toLowerCase() === normalised) ??
      items.find((item) => item.itemCode.toLowerCase() === normalised) ??
      items.find((item) => item.name.toLowerCase() === normalised)
    );
  };

  const handleItemQueryChange = (index: number, value: string) => {
    const match = resolveCatalogueItem(value);
    const updated = [...lineItems];
    updated[index] = {
      ...updated[index],
      itemQuery: value,
      itemId: match?.id ?? '',
      unit: match ? match.unitOfMeasurement : updated[index].unit,
    };
    setLineItems(updated);
  };

  const loadPurchaseReceiptItems = (prId: string) => {
    if (!prId) return;

    startTransition(async () => {
      const result = await getPurchaseReceiptItemsAction(prId);
      if (!result.success) {
        setError(result.error);
        return;
      }

      const receipt = purchaseReceipts.find((pr) => pr.id === prId);
      if (receipt?.supplierName) setSupplierName(receipt.supplierName);

      if (result.items.length > 0) {
        setLineItems(
          result.items.map((item) => ({
            itemId: item.itemId,
            itemQuery: itemLabel({ itemCode: item.itemCode, name: item.itemName }),
            quantity: String(item.quantity),
            unit: item.unitOfMeasurement,
            serialNumbers: '',
            conditionNotes: '',
            newItem: {
              category: 'General',
              itemType: 'consumable',
              description: '',
              hasSerialNumbers: false,
            },
          })),
        );
      }
    });
  };

  const handleReceiptChange = (value: string) => {
    setReceiptReference(value);
    const match = purchaseReceipts.find(
      (receipt) => receipt.receiptNumber.toLowerCase() === value.trim().toLowerCase(),
    );
    if (match) loadPurchaseReceiptItems(match.id);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!receivedDate || !locationId) {
      setError('Please fill in the received date and location');
      return;
    }

    if (
      lineItems.length === 0 ||
      lineItems.some((item) => !item.itemId && !item.itemQuery.trim())
    ) {
      setError('Each line needs a catalogue item or a new item name');
      return;
    }

    for (const item of lineItems) {
      const quantity = Number(item.quantity);

      if (!Number.isInteger(quantity) || quantity <= 0) {
        setError('Each quantity must be a whole number greater than 0');
        return;
      }

      if (!item.itemId && !item.newItem.category.trim()) {
        setError('Enter a category for every new item');
        return;
      }

      if (item.unit.trim().length > 40) {
        setError('Units of measurement cannot exceed 40 characters');
        return;
      }
    }

    startTransition(async () => {
      const formData = new FormData();
      formData.append('receiptReference', receiptReference.trim());
      formData.append('supplierName', supplierName.trim());
      formData.append('receivedDate', receivedDate);
      formData.append('locationId', locationId);
      formData.append('status', status);
      if (inspectionNotes) formData.append('inspectionNotes', inspectionNotes);
      formData.append(
        'items',
        JSON.stringify(
          lineItems.map((item) => ({
            itemId: item.itemId || null,
            itemName: item.itemId ? null : item.itemQuery.trim(),
            quantity: Number(item.quantity),
            unitOfMeasurement: item.unit.trim(),
            serialNumbers: item.serialNumbers
              .split(',')
              .map((value) => value.trim())
              .filter(Boolean),
            conditionNotes: item.conditionNotes,
            newItem: item.itemId
              ? null
              : {
                  category: item.newItem.category.trim(),
                  itemType: item.newItem.itemType,
                  description: item.newItem.description.trim(),
                  hasSerialNumbers: item.newItem.hasSerialNumbers,
                },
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
      <datalist id="grv-receipt-options">
        {purchaseReceipts.map((receipt) => (
          <option key={receipt.id} value={receipt.receiptNumber}>
            {receipt.supplierName ?? ''}
          </option>
        ))}
      </datalist>
      <datalist id="grv-supplier-options">
        {suppliers.map((supplier) => (
          <option key={supplier.id} value={supplier.name} />
        ))}
      </datalist>
      <datalist id="grv-item-options">
        {items.map((item) => (
          <option key={item.id} value={itemLabel(item)}>
            {item.unitOfMeasurement}
          </option>
        ))}
      </datalist>
      <datalist id="grv-unit-options">
        {UNIT_SUGGESTIONS.map((unit) => (
          <option key={unit} value={unit} />
        ))}
      </datalist>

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
              <Label htmlFor="receipt_reference">Purchase Receipt (Optional)</Label>
              <Input
                id="receipt_reference"
                list="grv-receipt-options"
                value={receiptReference}
                onChange={(e) => handleReceiptChange(e.target.value)}
                placeholder="e.g. PR-2026-0001 or supplier invoice reference"
                autoComplete="off"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Type any reference. Choosing an existing receipt number also pre-fills its
                supplier and lines.
              </p>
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
              <Label htmlFor="supplier_name">Supplier</Label>
              <Input
                id="supplier_name"
                list="grv-supplier-options"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Type or choose the supplier name"
                autoComplete="off"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Existing supplier names are linked automatically; a new name is saved on this GRV
                without creating a duplicate supplier record.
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
              const matchedItem = items.find((catalogueItem) => catalogueItem.id === item.itemId);
              const isNewItem = !item.itemId && item.itemQuery.trim().length > 0;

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
                      <Label htmlFor={`item_${index}`}>
                        Item <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        id={`item_${index}`}
                        list="grv-item-options"
                        value={item.itemQuery}
                        onChange={(e) => handleItemQueryChange(index, e.target.value)}
                        placeholder="Search catalogue by code or name, or type a new item"
                        autoComplete="off"
                        required
                      />
                      {matchedItem ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Matched catalogue item {matchedItem.itemCode}. Its existing record will
                          be reused.
                        </p>
                      ) : isNewItem ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          No catalogue item called “{item.itemQuery.trim()}”. It will be registered
                          when the GRV is saved.
                        </p>
                      ) : null}
                    </div>

                    <div>
                      <Label htmlFor={`quantity_${index}`}>
                        Quantity <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        id={`quantity_${index}`}
                        type="number"
                        min="1"
                        step="1"
                        value={item.quantity}
                        onChange={(e) => updateLineItem(index, 'quantity', e.target.value)}
                        required
                      />
                    </div>

                    <div>
                      <Label htmlFor={`unit_${index}`}>Unit</Label>
                      <Input
                        id={`unit_${index}`}
                        list="grv-unit-options"
                        value={item.unit}
                        onChange={(e) => updateLineItem(index, 'unit', e.target.value)}
                        placeholder="Pieces, Boxes, Packs…"
                        autoComplete="off"
                      />
                    </div>

                    <div className="col-span-2">
                      <Label htmlFor={`serials_${index}`}>Serial Numbers</Label>
                      <Input
                        id={`serials_${index}`}
                        value={item.serialNumbers}
                        onChange={(e) => updateLineItem(index, 'serialNumbers', e.target.value)}
                        placeholder="Comma-separated, if applicable"
                      />
                    </div>
                  </div>

                  {isNewItem && (
                    <div className="space-y-3 rounded-lg border border-dashed p-3">
                      <p className="text-sm font-medium">Register new catalogue item</p>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div>
                          <Label htmlFor={`new_category_${index}`}>
                            Category <span className="text-red-500">*</span>
                          </Label>
                          <Input
                            id={`new_category_${index}`}
                            value={item.newItem.category}
                            onChange={(e) => updateNewItem(index, 'category', e.target.value)}
                            placeholder="e.g. Stationery"
                            required
                          />
                        </div>
                        <div>
                          <Label htmlFor={`new_type_${index}`}>Item Type</Label>
                          <NativeSelect
                            id={`new_type_${index}`}
                            value={item.newItem.itemType}
                            onChange={(e) =>
                              updateNewItem(index, 'itemType', e.target.value as ItemType)
                            }
                          >
                            <option value="consumable">Consumable</option>
                            <option value="fixed_asset">Fixed asset</option>
                          </NativeSelect>
                        </div>
                        <div className="md:col-span-2">
                          <Label htmlFor={`new_description_${index}`}>Description</Label>
                          <Input
                            id={`new_description_${index}`}
                            value={item.newItem.description}
                            onChange={(e) => updateNewItem(index, 'description', e.target.value)}
                            placeholder="Model, specification or other detail (optional)"
                          />
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="size-4 rounded border-input"
                          checked={item.newItem.hasSerialNumbers}
                          onChange={(e) =>
                            updateNewItem(index, 'hasSerialNumbers', e.target.checked)
                          }
                        />
                        Track individual serial numbers for this item
                      </label>
                    </div>
                  )}

                  <div>
                    <Label htmlFor={`condition_${index}`}>Condition Notes</Label>
                    <Input
                      id={`condition_${index}`}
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
