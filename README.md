# 🚚 Crudzaso Delivery Ops (CDO) — CrudActivity NoSQL · MongoDB

Order management system for a digital products and services marketplace, implemented in MongoDB as a NoSQL document database.

---

## 📁 Repository Structure

crudactivity-nosql-cdo/
├── README.md
├── diagram/
│ └── collection-diagram.png
├── data/
│ ├── customers.json
│ ├── sellers.json
│ ├── categories.json
│ ├── products.json
│ ├── orders.json
│ ├── payments.json
│ └── fulfillments.json
├── scripts/
│ └── setup.mongodb.js
└── queries/
└── queries.mongodb.js


---

## 🗂️ Proposed Collections

| Collection      | Description                                                        |
|----------------|--------------------------------------------------------------------|
| `customers`    | Marketplace buyers                                                 |
| `sellers`      | Vendors/providers of products or digital services                  |
| `categories`   | Product categories                                                 |
| `products`     | Digital products and services listed on the marketplace            |
| `orders`       | Orders placed by customers (core of the system)                    |
| `payments`     | Payment attempts associated with an order (referenced)             |
| `fulfillments` | Operational fulfillment status of each order                       |

---

## 📐 Collection Diagram

> See `diagram/collection-diagram.png`

**Main relationships:**


customers ──────────────────────────< orders
sellers ─────────────────────────── products
categories ──────────────────────── products
orders >──────── [embedded items] ─ products (snapshot)
orders ──────────────────────────── payments (referenced)
orders ──────────────────────────── fulfillments (referenced)
orders >──── [embedded status_history]


**Main fields per collection:**

### `customers`
```json
{
  "_id": ObjectId,
  "name": String,
  "email": String,
  "phone": String,
  "address": Object,
  "created_at": Date
}

sellers
{
  "_id": ObjectId,
  "name": String,
  "email": String,
  "store_name": String,
  "rating": Number,
  "created_at": Date
}

categories
{
  "_id": ObjectId,
  "name": String,
  "slug": String,
  "description": String
}

products
{
  "_id": ObjectId,
  "name": String,
  "description": String,
  "price": Number,
  "is_active": Boolean,
  "seller_id": ObjectId,       // reference to sellers
  "category_id": ObjectId,     // reference to categories
  "created_at": Date
}

orders
{
  "_id": ObjectId,
  "customer_id": ObjectId,     // reference to customers
  "status": String,            // CREATED | PAID | IN_PROGRESS | DELIVERED | CANCELED | REFUNDED
  "items": [                   // embedded (snapshot)
    {
      "product_id": ObjectId,
      "product_name": String,
      "unit_price": Number,
      "quantity": Number
    }
  ],
  "status_history": [          // embedded
    {
      "from_status": String,
      "to_status": String,
      "changed_at": Date,
      "changed_by": String
    }
  ],
  "total_amount": Number,
  "created_at": Date,
  "updated_at": Date
}

payments
{
  "_id": ObjectId,
  "order_id": ObjectId,        // reference to orders
  "status": String,            // PENDING | APPROVED | FAILED
  "method": String,
  "amount": Number,
  "attempted_at": Date,
  "approved_at": Date
}

fulfillments
{
  "_id": ObjectId,
  "order_id": ObjectId,        // reference to orders
  "status": String,            // PENDING | ASSIGNED | DONE | FAILED
  "assigned_to": String,
  "updated_at": Date
}

🧠 Modeling Decisions (Embedding vs Referencing)
Order → items · Hybrid model (embedded snapshot)

Items are embedded inside the order as a product snapshot at the time of purchase. Fields like product_id, product_name, and unit_price are stored at their current values to preserve price history even if the product is later updated.

    Read pattern: Items are always queried alongside the order — single document fetch.

    Write pattern: Written once at order creation; never updated afterward.

    Atomicity: Guaranteed within the order document.

    Document growth: Bounded; orders typically have 1–15 items.

    Decision: Full embedding with partial product snapshot.

Order → status_history · Full embedding

The status history is always needed alongside the order for auditing. Each entry is immutable (append-only), which eliminates unbounded growth risks for typical orders.

    Read pattern: Always needed with the order; separating it would require an unnecessary $lookup.

    Atomicity: State transitions update the array atomically with $push in the same operation.

    Document growth: Bounded by the number of possible state transitions (~6 states max).

    Decision: Full embedding using $push for append-only writes.

Order → payments · Full referencing

Payments are referenced because multiple attempts (failed and approved) can exist per order, they can grow unboundedly with retries, and they are independently queried for financial reports and reconciliation.

    Read pattern: Not always needed alongside the order; financial reports query them separately.

    Write pattern: New payment documents are created independently from the order.

    Document growth: Potentially unlimited with retries; embedding could bloat the order document.

    Business rule: Maximum one APPROVED payment; enforced via partial unique index.

    Decision: Full referencing. $lookup is used in aggregation pipelines to join data.

Product → seller · Full referencing

The seller is an independent entity that can own many products. Seller data (rating, email, store name) changes frequently and is queried autonomously.

    Write pattern: Seller is updated independently (rating updates, contact info changes).

    Data duplication: Embedding would cause massive desynchronization across all products.

    Decision: Full referencing with seller_id as an indexed foreign key.

Product → category · Full referencing

Categories are master data entities with their own lifecycle. A product belongs to one category, but the category name or description may change without affecting products.

    Read pattern: Products are frequently filtered by category_id (index covers this efficiently).

    Data duplication: Embedding the name would produce stale data if the category is renamed.

    Decision: Full referencing. A category_name field can be optionally denormalized for extreme read performance.

Order → customer · Full referencing

The customer is a long-lived entity with many orders. Personal data changes (address, phone) and is queried independently in other parts of the system.

    Read pattern: Orders are queried per customer using customer_id (indexed).

    Controlled duplication: A customer_name snapshot can optionally be stored in the order for display in reports, without replacing the reference.

    Decision: Full referencing. Optional partial snapshot for reporting display.

📊 Indexes
Index 1: orders — { customer_id: 1, created_at: -1 }

Type: Compound
Optimizes: Querying a customer's orders by date range.
Justification: customer_id filters by customer (high cardinality) and created_at descending enables efficient pagination of recent orders. Field order matters: equality filter first, then range.

db.orders.createIndex({ customer_id: 1, created_at: -1 })

Index 2: orders — { status: 1, "fulfillment.status": 1 }

Type: Compound
Optimizes: Querying orders with status: PAID and fulfillment PENDING.
Justification: Covers the most frequent operational query — orders ready to process. Both fields in the filter justify a compound index to avoid COLLSCAN

db.orders.createIndex({ status: 1, "fulfillment.status": 1 })

Index 3: products — { seller_id: 1, is_active: 1, price: 1 }

Type: Compound
Optimizes: Active products by seller sorted by price.
Justification: seller_id groups by vendor, is_active filters the active catalog, and price enables in-index sorting without an additional in-memory sort stage.

db.products.createIndex({ seller_id: 1, is_active: 1, price: 1 })

Index 4: payments — { order_id: 1, status: 1 }

Type: Compound
Optimizes: Fetching payment attempts per order and detecting inconsistencies (PAID without APPROVED).
Justification: order_id groups all payment attempts for an order; status quickly isolates the single approved payment.

db.payments.createIndex({ order_id: 1, status: 1 })

Index 5: products — Text index on name and description

Type: Text
Optimizes: Full-text product search using $text.
Justification: Enables relevance-based full-text search without regex, with multilingual support and scoring.

db.products.createIndex({ name: "text", description: "text" })

📋 Business Rules
| Rule                 | Description                                                                       |
| -------------------- | --------------------------------------------------------------------------------- |
| Order → Customer     | An order belongs to exactly one customer                                          |
| Order → Items        | An order contains at least 1 item; each item has product_id, quantity, unit_price |
| Order → Payments     | An order may have multiple payment attempts, but at most one with status APPROVED |
| Product → Seller     | Each product belongs to one seller                                                |
| Product → Category   | Each product may belong to one category                                           |
| Order statuses       | CREATED → PAID → IN_PROGRESS → DELIVERED / CANCELED / REFUNDED                    |
| Fulfillment statuses | PENDING → ASSIGNED → DONE / FAILED                                                |
| Status history       | Each transition records from_status, to_status, changed_at, changed_by            |

🔍 Queries

See file queries/queries.mongodb.js
A) Basic Queries (find)

    Active products by category or seller, sorted by price

    Orders from a customer within a date range

    Orders with status: PAID and fulfillment PENDING

    Product search by name or description (text index)

B) Aggregation Pipelines (6 total)

    Order totals → order_id, total_items, total_amount

    Top 3 best-selling products → by quantity and by revenue

    Top 3 sellers by revenue → approved payments only

    Frequent customers → 2+ paid orders + total spent

    Monthly revenue → grouped by month-year

    Inconsistent orders → PAID status without approved payment / approved payment with mismatched order status

🔬 Research
What is a migration in MongoDB?

A migration is a controlled process of transforming the structure or content of existing data in the database without data loss. Unlike relational databases where the schema is rigid, MongoDB allows schema flexibility — but that does not eliminate the need to manage changes in an organized way.

Common migration types:

    Schema changes: Adding, removing, or modifying fields in existing documents. Example: renaming user_name to full_name across all customers documents.

    Backfills: Populating new fields in existing documents that were created before the field existed. Example: adding is_active: true to all products missing that field.

    Field renaming: Using $rename or updateMany to mass-rename fields without data loss.

    Document evolution: Adding a schema_version field to documents to manage different historical versions of the schema coexisting in the same collection.

Backfill migration example:

js
db.products.updateMany(
  { is_active: { $exists: false } },
  { $set: { is_active: true } }
)

Migrations should be idempotent (running them multiple times produces the same result), versioned (numbered or timestamped), and tracked in a migrations collection or log so every environment knows exactly what has been applied.
What is a seed?

A seed is a predefined set of data inserted into the database to initialize an environment in a reproducible way. There are two main types:

    Initial data (master data): Catalogs, categories, and configurations the system needs to function from day one.

    Test data: Fictional but realistic records that allow the system to be tested without using production data.

Why are seeds important?

    Reproducible environments: Any developer can clone the repo and have an identical database running in minutes.

    Consistent testing: Automated tests depend on predictable, known data.

    Fast onboarding: A new team member can spin up the project without requesting production database dumps.

✅ Best Practices
Versioning

    Name migration files with a timestamp or sequential number: 001_add_is_active_to_products.js, 002_rename_user_name.js.

    Maintain a db_migrations collection tracking { name, applied_at, status }.

Reproducible environments

    Seeds must live in the repository under /data or /seeds.

    Use fixed ObjectIds in seeds so cross-collection references remain consistent.

    Separate production seeds (minimal real data) from development seeds (abundant test data).

Avoiding inconsistencies

    Always run seeds in dependency order: independent entities first (categories, sellers, customers), then dependent ones (products, orders, payments).

    Clear collections before inserting (deleteMany({})) in development environments to prevent duplicates.

    Use multi-document transactions when a migration affects multiple related collections simultaneously.

Team change management

    Never modify an already-applied migration; create a new corrective migration instead.

    Review migrations in code review the same way as application code.

    Document in the README or in script comments what each migration does and why.

    Coordinate execution order in shared environments to avoid conflicts between developers.

⚙️ Setup

bash
# Run the setup script with mongosh
mongosh < scripts/setup.mongodb.js

# Or via the integrated Shell in MongoDB Compass

The setup.mongodb.js script:

    Selects/creates the crudzaso_delivery_ops database

    Drops and recreates all collections

    Creates all required indexes

    (Optional) Applies JSON Schema validators

    (Optional) Runs basic verification queries

🛠️ Tech Stack

    Database: MongoDB 7.x

    Shell: mongosh

    Data format: JSON

    Suggested tools: MongoDB Compass, mongosh CLI

👥 Authors

Juan Eduardo Zorrilla Chavez
Github: HeroLeni
Telegram: KaenNoYami

