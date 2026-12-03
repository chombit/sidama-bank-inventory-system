# Sidama Bank IAMS

Internal Inventory & Asset Management System built with Next.js 16, React 19, Tailwind v4 and **MySQL 8+**.

## Requirements

- Node.js 20+ and pnpm 12
- MySQL 8.0+ (InnoDB, case-insensitive `utf8mb4` collation)

## Setup

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Create a MySQL database and user. Quick local option with Docker:

   ```bash
   docker run --name sidama-mysql -e MYSQL_ROOT_PASSWORD=root \
     -e MYSQL_DATABASE=sidama_iam -e MYSQL_USER=sidama -e MYSQL_PASSWORD=sidama \
     -p 3306:3306 -d mysql:8
   ```

3. Copy `.env.example` to `.env` and adjust the connection string:

   ```bash
   cp .env.example .env
   ```

   `DATABASE_URL` must be a MySQL URI: `mysql://user:password@host:3306/database`.

4. Load the schema and demo data:

   ```bash
   mysql -u sidama -p sidama_iam < db/schema.sql
   mysql -u sidama -p sidama_iam < db/seed.sql
   ```

   `db/schema.sql` is the complete fresh-install baseline: identity, organisation, items,
   suppliers, purchasing, GRV/GIV, serials, stock, multi-line requests and audit.

   Upgrading a database created before this baseline? Apply the migrations in order:

   ```bash
   mysql -u sidama -p sidama_iam < db/migration-add-ethiopian-fields.sql
   mysql -u sidama -p sidama_iam < db/migration-update-roles-procurement.sql
   mysql -u sidama -p sidama_iam < db/migration-request-lines.sql
   mysql -u sidama -p sidama_iam < db/migration-role-model.sql
   ```

   `db/migration-add-ethiopian-fields.sql` must run before `db/migration-request-lines.sql`.
   `db/migration-role-model.sql` must be applied last; it enforces the
   separation-of-duties rules for the adopted role model.

5. Start the app:

   ```bash
   pnpm dev
   ```

   Sign in with any seeded username (for example `admin`) and password `Sidama@2026`.

## Database notes

- The schema lives in `db/schema.sql`; the append-only audit trail is protected by MySQL triggers.
- `lib/server/db.ts` is the only module that talks to MySQL. Existing query strings use PostgreSQL-style
  `$1` placeholders, `"aliases"` and `::casts`; this layer translates them to MySQL syntax and normalises
  `DATETIME` values back to ISO strings for the UI.
- `lib/rbac.ts` is the authoritative source for roles and permissions. The `roles` table is seeded for
  reference only; changing it does not change what a user can do.

## Roles and separation of duties

- **System Administrator** configures the system, users and master data, but cannot approve requests or
  execute receiving, issuing, adjustments or asset transactions.
- **Department Employee** raises requests; **Department Head** and **Branch Manager** complete first-level
  review; **Approving Authority** completes final review for fixed assets and high-value requests.
- **Store Officer** is the custodian of consumable stores and issues approved requests from own locations.
- **Asset Management Officer** receives goods and manages the fixed asset register, custody, maintenance and
  disposal.
- **HR Officer** confirms return of assets and stock during department and exit clearance.
- **Internal Auditor** has read-only access to every record and report.
- **Facility Management Officer** and **Approver** are legacy roles retained for existing accounts. New
  accounts should use the document roles above.

## Request approvals

Item requests use a bank-style maker-checker flow:

1. The requester submits one or more lines — catalogue items or unlisted free-text items — with quantities,
   a business justification and a required-by date. A request can hold up to 25 lines.
2. A department head, branch manager or designated approver completes level 1 review. Department heads are
   restricted to their own department; branch managers cover their branch.
3. Fixed assets and requests estimated at **ETB 50,000 or more** (total request value) also need level 2
   clearance from the Approving Authority.
4. Nobody can approve their own request. Every submission, decision and blocked self-approval is written to
   the append-only audit trail, and decisions are stored in an append-only `request_approvals` table.
5. The System Administrator cannot approve or issue requests.

## Fulfillment and stock movements

Approved requests move to a store officer or asset management officer for issue:

1. The fulfillment tab lists approved and partially issued requests in the user’s scope.
2. The issuer selects a request line, then a stock location in the request’s branch, and records the quantity
   issued for that line. Each line keeps its own issued quantity and remaining balance.
3. Unlisted lines are procured outside stock and are never issued through the stock ledger.
4. The system checks available stock (`on_hand - reserved`), reduces `on_hand_quantity`, and moves the request
   to `partially_issued` once any stock line is issued, or `issued` when every stock-backed line is complete.
5. Each issue creates append-only records in `request_fulfillments` (linked to its request line) and
   `stock_transactions`, plus audit entries for both the request and the stock balance.
6. Store officers can only issue from locations they custody; asset management officers and legacy facility
   management officers can issue across branches.

Stock issues are the first ledger transaction type; receipts, transfers and adjustments can reuse the same
`stock_transactions` table.
