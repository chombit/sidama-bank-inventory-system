# Sidama Bank IAMS

Internal Inventory & Asset Management System built with Next.js 16, React 19, Tailwind v4 and **MySQL 8+ / MariaDB (XAMPP)**.

## Requirements

- Node.js 20+ and npm 10+
- MySQL 8.0+ or MariaDB 10.4+ (XAMPP works). Use InnoDB and a `utf8mb4` collation.

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create the database (XAMPP / MariaDB):

   - Start **Apache** and **MySQL** in the XAMPP Control Panel.
   - Open phpMyAdmin (`http://localhost/phpmyadmin`) and create a database named `sidama_iam` with collation `utf8mb4_unicode_ci` (or run the commented bootstrap lines in `db/schema.sql`).

   > Docker alternative (MySQL 8): `docker run --name sidama-mysql -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=sidama_iam -e MYSQL_USER=sidama -e MYSQL_PASSWORD=sidama -p 3306:3306 -d mysql:8`

3. Copy `.env.example` to `.env` (or `.env.local`) and adjust the connection string:

   ```bash
   cp .env.example .env
   ```

   `DATABASE_URL` must be a MySQL URI: `mysql://user:password@host:3306/database`.
   XAMPP default is `mysql://root:@localhost:3306/sidama_iam` (root, no password). If your root user has a password, add it after the colon.

4. Load the schema and demo data. Easiest in XAMPP: phpMyAdmin → select `sidama_iam` → **Import** → run `db/schema.sql`, then `db/seed.sql`.

   Or via CLI (XAMPP MySQL is usually at `C:\xampp\mysql\bin\mysql.exe`):

   ```bash
   C:\xampp\mysql\bin\mysql.exe -u root sidama_iam < db/schema.sql
   C:\xampp\mysql\bin\mysql.exe -u root sidama_iam < db/seed.sql
   ```

   `db/schema.sql` is the complete fresh-install baseline: identity, organisation, items,
   supplier and purchase-receipt reference data used by manual GRV entry, GRV/GIV, serials,
   stock, multi-line requests, fixed-asset lifecycle, physical verification, clearance,
   approval delegations and audit. Stock locations are seeded with exactly two stores:
   **Addis Ababa Head Office Store** (`lc_ho_wh`) and **Hawassa District Store** (`lc_hws_st`).

   Upgrading a database created before this baseline? Apply the migrations in order:

   ```bash
   mysql -u sidama -p sidama_iam < db/migration-add-ethiopian-fields.sql
   mysql -u sidama -p sidama_iam < db/migration-update-roles-procurement.sql
   mysql -u sidama -p sidama_iam < db/migration-request-lines.sql
   mysql -u sidama -p sidama_iam < db/migration-role-model.sql
   mysql -u sidama -p sidama_iam < db/migration-consumables-workflows.sql
   mysql -u sidama -p sidama_iam < db/migration-assets-lifecycle.sql
   mysql -u sidama -p sidama_iam < db/migration-rbac-governance.sql
   mysql -u sidama -p sidama_iam < db/migration-grv-receiving-fields.sql
   mysql -u sidama -p sidama_iam < db/migration-requisition-workflow.sql
   mysql -u sidama -p sidama_iam < db/migration-remove-procurement-permissions.sql
   mysql -u sidama -p sidama_iam < db/migration-direct-asset-assignment-ack.sql
   mysql -u sidama -p sidama_iam < db/migration-two-store-locations.sql
   ```

   `db/migration-rbac-governance.sql` adds role metadata, approval requests and append-only role
   change history. It is not executed by the application and must be applied explicitly to an
   authorized database backup before restarting an upgraded deployment.

   `db/migration-two-store-locations.sql` consolidates older databases that had more than two
   stock locations. It remaps all stock, asset and transaction references into the two stores
   above, merges duplicate balances, and temporarily lifts the append-only guards on history
   tables only for the remap. Take a backup before running it; fresh installs only need
   `db/schema.sql` and `db/seed.sql`.

   For initial setup of the second active System Administrator, use
   `db/bootstrap-second-administrator.sql` only after replacing its username placeholder.
   It is a DBA bootstrap, not an application role-change bypass, and requires an existing active
   account. Do not place passwords or credentials in the SQL file.

   `db/migration-add-ethiopian-fields.sql` must run before `db/migration-request-lines.sql`.
   `db/migration-role-model.sql` must be applied before `db/migration-consumables-workflows.sql`;
   together they enforce the separation-of-duties rules and add the consumables workflow tables.
   `db/migration-assets-lifecycle.sql` adds the fixed-asset, verification, clearance and delegation
   tables plus the `request_approvals.delegated_from_user_id` column used by delegation-aware approvals.
   `db/migration-grv-receiving-fields.sql` adds the typed receipt reference, supplier snapshot and
   per-line unit to goods receiving, and backfills existing GRVs from their purchase receipt and
   catalogue item. It must be applied before the updated GRV screen is used.

5. Start the app:

   ```bash
   npm run dev
   ```

   Sign in with any seeded username (for example `admin`) and the shared demo password from
   `IAMS_DEMO_PASSWORD` in your local `.env.local`.

## Database notes

- The schema lives in `db/schema.sql`; the append-only audit trail is protected by MySQL triggers.
- `lib/server/db.ts` is the only module that talks to MySQL. Existing query strings use PostgreSQL-style
  `$1` placeholders, `"aliases"` and `::casts`; this layer translates them to MySQL syntax and normalises
  `DATETIME` values back to ISO strings for the UI.
- `lib/rbac.ts` provides the canonical permission catalogue and built-in role baseline.
- Active roles and permissions in the `roles` table are authoritative at runtime. Built-in role and
  custom role changes must be submitted, independently approved and then applied through the role
  governance workflow.

## Roles and separation of duties

- **System Administrator** configures the system, users and master data, but cannot approve requests or
  execute receiving, issuing, adjustments or asset transactions.
- **Department Employee** raises requests; **Department Head** and **Branch Manager** complete first-level
  review; **Approving Authority** completes final review for fixed assets and high-value requests.
- **Asset Management Officer** is the custodian of consumable stores, receives goods, issues approved requests
  and manages the fixed asset register, custody, maintenance and disposal.
- **HR Officer** confirms return of assets and stock during department and exit clearance.
- **Finance Officer** maintains the financial asset subledger (the `acceptance.finance` acceptance account).
- **Facility Management Officer** and **Approver** are legacy roles retained for existing accounts. New
  accounts should use the documented roles above.

The sidebar is scoped by signed-in role: each role sees only the modules belonging to its level, and
links are additionally gated by the role's current database permissions. System Administrator, legacy
and custom roles keep permission-driven navigation.

## Request approvals

Every requisition follows the same five-stage workflow, whether it contains consumables, fixed assets or both:

1. **Employee submits** one or more lines with quantities, a business justification and a required-by date.
2. **Department Head approves or rejects.** Department heads are restricted to their own department;
   branch-scoped approvers cover their branch.
3. **Approving Authority approves or rejects.** This stage is mandatory for every request and respects the
   configured delegation policy (an active delegate decides within the delegator's coverage).
4. **Asset Management Officer verifies availability and issues** only after both approvals are recorded.
5. **Employee acknowledges actual receipt or custody.** The acknowledgement is made under the receiving
   employee's authenticated identity; an Asset Management Officer cannot acknowledge on their behalf.

Nobody can approve their own request, and an asset management officer cannot approve a requisition they
may fulfill. Every submission, decision, rejection, issue and acknowledgement is written to the append-only
audit trail, and decisions are stored in an append-only `request_approvals` table. The System Administrator
cannot approve or issue requests.

## Fulfillment and stock movements

Approved requests move to an asset management officer for issue:

1. The fulfillment tab lists approved and partially issued requests in the user’s scope.
2. The issuer selects a request line, then a stock location in the request’s branch, and records the quantity
   issued for that line. Each line keeps its own issued quantity and remaining balance.
3. Unlisted lines are procured outside stock until they arrive. An Asset Management Officer registers the item from
   the request dialog, which creates a catalogue entry, receives the quantity on an accepted GRV and links
   the receipt to the original line. The item can then be issued like any other stock.
4. The system checks available stock (`on_hand - reserved`), reduces `on_hand_quantity`, and moves the request
   to `partially_issued` once any stock line is issued, or `issued` when every stock-backed line is complete.
5. Each issue creates append-only records in `request_fulfillments` (linked to its request line) and
   `stock_transactions`, plus audit entries for both the request and the stock balance. It also generates a
   Goods Issue Voucher (GIV) with the issued item, quantity and serial numbers.
6. Asset Management Officers and legacy facility management officers can issue across branches.
7. Every delivery keeps its own signed acknowledgement. The receiving employee records the quantity actually
   received on the GIV; the reference and received quantity are shown against its fulfillment in the request
   trail, so partially fulfilled requests retain one acknowledgement per delivery. Fulfillments are
   append-only; the acknowledgement is read through the linked GIV. For fixed assets the assigned asset and
   custody are recorded on the asset register, and the employee acknowledgement is appended to its history.

## Outstanding balances and notifications

- When an approved or partially issued request still has an outstanding stock line, the Department Head,
  Branch Manager or an Asset Management Officer can cancel the balance with a recorded reason. Issued quantities are never
  reversed; the cancelled quantity is stored on the request line and audited.
- Accepting a GRV notifies the requesting department and asset management officers when the receipt can satisfy an
  outstanding balance.
- After every stock movement (issue, receipt, adjustment or return) the system compares the available balance
  with the item’s minimum stock level and raises a de-duplicated in-app notification for the store audience.
- Notifications appear under **Overview → Notifications**; unread alerts can be marked individually or all at
  once.

## Adjustments and write-offs

- Losses, damage, expiry and count corrections are raised by an Asset Management Officer with item, location, direction,
  reason, quantity, explanation and optional evidence.
- Adjustments above `ADJUSTMENT_APPROVAL_THRESHOLD` units (default 10, configurable by environment variable)
  require Approving Authority clearance. Smaller adjustments post immediately.
- Approval posts an append-only `ADJUSTMENT` row to the stock ledger and updates the balance. Rejection leaves
  stock untouched. No stock balance is edited directly, and nobody may approve an adjustment they raised.
- Adjustments apply to consumables; fixed assets are handled by the asset register workflows.

## Returns

- Unused, damaged and clearance returns record the item, quantity, reason, condition, returning employee,
  receiving officer, notes and acknowledgement reference.
- Serviceable returns can be posted back to stock immediately; damaged or unserviceable items stay under
  inspection, are not available for issue, and can be sent for repair or proposed for disposal.
- Returned stock is written to the ledger as a `RETURN` entry so the movement remains auditable.

## Serial numbers

Serial numbers received on a GRV and issued on a GIV are tracked per item at **Goods & stores → Serial numbers**,
with current location, custodian, status and the linked receipt/issue documents.

Stock issues, receipts, returns and adjustments share the same append-only `stock_transactions` ledger.

## Fixed assets and custody

- Every fixed asset gets a generated `AST-YYYY-NNNNN` Asset ID that is never reused, even after disposal.
  The register records the catalogue item, GRV, make/model, serial number, acquisition date and cost,
  condition, branch, department, location and custodian.
- Registering or assigning an asset, and every later custody change, appends to the append-only
  `asset_events` history. The asset record itself holds only the current state.
- An Asset Management Officer can assign an available asset directly from the Asset
  Register. The asset stays **pending employee acknowledgement** until the named employee confirms
  receipt under their own login; the assigning officer cannot acknowledge on the employee's behalf.
- Custody transfers move the asset to `transfer_pending` when raised. The receiving Department Head (or an
  Asset Management Officer) approves; the transfer only completes when the receiving user records the
  condition on receipt and the signed acknowledgement reference. Rejection restores the previous custody.
  Cross-branch transfers are blocked in Release 1.
- Maintenance faults are reported from the asset record. Repairs estimated above
  `MAINTENANCE_APPROVAL_THRESHOLD` (default ETB 10,000, environment-configurable) wait in
  `pending_authority` for the Approving Authority; smaller repairs proceed directly. Marking an item
  unrepairable starts a disposal request automatically.
- A reported loss immediately blocks the asset from transfer, repair and disposal, and opens an
  investigation with findings and responsible party. The Approving Authority either records recovery or
  writes the asset off with a policy decision reference. Recovered assets return to their previous status.
- Disposals need Approving Authority approval, and the requester cannot approve their own request.
  Completion retires the Asset ID as `disposed` with the supporting document reference.

## Physical verification

- A verification round counts fixed assets and consumable stock by location, department or category for a
  stated period. Rounds move from `counting` to `reconciled`, then are approved and locked by the Approving
  Authority; a locked round cannot be changed.
- Each line records the expected quantity, counted quantity, result (`matched`, `variance`, `not_found` or
  `wrong_location`) and who counted it. Missing assets follow the loss workflow; consumable quantity
  differences follow the adjustment workflow.

## Clearance and department transfer

- Exit and department-transfer clearance cases list every asset in the employee’s custody. Assets are
  recorded as returned to store or retained, with the signed form reference and notes.
- An exit case with outstanding items closes as `not_cleared`. In a department transfer, retained assets
  need approval from the new Department Head before the transfer completes and the assets move department.
- HR Officers and Asset Management Officers process clearance cases.

## Approval delegations

- Delegations are time-limited (start and end date), require a written reason and are set up only by the
  System Administrator. A delegation can be revoked early, and expired delegations remain visible.
- An active delegate can decide requests and asset approvals within the delegator’s branch/department
  coverage. Each approval records `delegated_from_user_id`, and the delegation is written to the audit trail.
- The System Administrator still cannot approve or execute business transactions; delegating authority does
  not grant configuration rights.

## Reports and dashboards

- **Reports** (`/reports`) covers every report in the inventory plan (FR-RPT-001 to 019): stock balance
  by item/location and by branch, receipts, issues and outstanding balances, request status and aging,
  low stock, consumption, custody, department inventory, transfers, asset lifecycle and movement history,
  maintenance, damaged/missing/disposed assets, verification discrepancies, outstanding clearances,
  audit activity and the pending-actions dashboard.
- Each report honours the same branch, department and location scope as the rest of the application.
  Filters and date ranges are applied in SQL, and every report can be exported to CSV by users holding
  `reports.export`.
- The **Dashboard** shows the current stock alerts, the user's pending actions ("waiting on you"), asset
  counts and recent audit activity. `/reports/my-tasks` lists every approval, issue, transfer, repair,
  disposal, verification and clearance waiting on the signed-in user, ordered by age.

## Seeded demonstration data

`db/seed.sql` includes demo assets (assigned, in store, under maintenance, missing and disposed), a pending
and an approved transfer, an above-threshold repair, an open loss investigation, a pending and a completed
disposal, a counting and a locked verification round, exit and department-transfer clearances, and active and
revoked delegations. Sign in as `asset.officer`, `approving.authority`, `hr.officer` or `admin` to explore
each workflow.
