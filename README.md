# Restaurant Platform

A multi-tenant ordering platform for restaurants. One deployment serves many
restaurants; each has its own menu, tables, staff team and orders.

```
backend/    Express + PostgreSQL API
frontend/   Browser client (customer ordering, staff, admin)
docs/       Architecture decision records
```

## Status

| Area | State |
| --- | --- |
| Tenancy, roles, sessions | done |
| Menu, categories, products, options, tables | done |
| Public menu and order placement (server-side pricing, idempotency) | done |
| Staff order API (lifecycle, payments) | done |
| Restaurant settings API | in progress |
| Team management API | planned |
| Real-time order stream | planned |
| Frontend | planned |

## Requirements

- Node.js 22 or newer
- Docker (for PostgreSQL 17)

## Getting started

```bash
# 1. Start PostgreSQL
docker compose up -d

# 2. Configure the API
cd backend
cp .env.example .env        # then set DATABASE_URL

# 3. Create the schema and some demo data
npm install
npm run migrate
npm run seed

# 4. Start the API
npm run dev
```

The API is then on `http://localhost:3000/api/v1`. Check it with
`curl http://localhost:3000/api/v1/health`.

The seed creates two restaurants so that tenant isolation can be tried by
hand:

| Email | Restaurant | Role |
| --- | --- | --- |
| `owner-a@demo.local` | demo-cafe-a | owner |
| `staff-a@demo.local` | demo-cafe-a | staff |
| `owner-b@demo.local` | demo-cafe-b | owner |
| `admin@demo.local` | none | platform admin |

Password for all of them: `DevPassword123!` (override with `SEED_PASSWORD`).

## Scripts

Run these from `backend/`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the API with file watching |
| `npm start` | Start the API |
| `npm test` | Run the test suite (migrates the test database first) |
| `npm run lint` | ESLint |
| `npm run format` | Prettier, writing changes |
| `npm run format:check` | Prettier, failing on any diff |
| `npm run check` | Lint + format check + tests, the same gate CI runs |
| `npm run migrate` | Apply pending migrations |
| `npm run seed` | Insert demo data |

## Testing

The suite runs against a real PostgreSQL database, not a mock. Create it once:

```bash
docker compose exec db createdb -U restaurant restaurant_platform_test
```

The test database name must end in `_test`. The application refuses to start
in `NODE_ENV=test` against any other database, so a test run can never touch
development data.

```bash
cd backend
npm test
```

## Configuration

Copy `backend/.env.example` to `backend/.env`:

| Variable | Default | Meaning |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` enables secure cookies and disables seeding |
| `PORT` | `3000` | Port the API listens on |
| `DATABASE_URL` | - | PostgreSQL connection string |
| `APP_ORIGIN` | `http://localhost:3000` | Canonical origin, used for the CSRF origin check |
| `APP_ORIGINS` | `APP_ORIGIN` | Extra browser origins allowed to call the API |
| `SESSION_TTL_HOURS` | `12` | Session lifetime |
| `LOGIN_RATE_LIMIT` | `10` | Login attempts per IP per 15 minutes |
| `ORDER_RATE_LIMIT` | `30` | Public orders per IP per 10 minutes |
| `LOG_LEVEL` | `info` | Pino log level |

## API overview

All routes are under `/api/v1`.

### Public (no authentication)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/public/restaurants/:slug/menu` | The menu with categories, products and options |
| `GET` | `/public/restaurants/:slug/tables/:tableToken` | Resolve a table token to its label |
| `POST` | `/public/restaurants/:slug/orders` | Place an order (requires an `Idempotency-Key` header) |
| `GET` | `/public/orders/:publicToken` | Track an order |

### Authenticated staff and admin

| Method | Path | Roles | Purpose |
| --- | --- | --- | --- |
| `POST` | `/auth/login` | - | Start a session |
| `POST` | `/auth/logout` | - | End the session |
| `GET` | `/auth/me` | any | The current user |
| `GET` | `/restaurants` | any | The restaurants the user belongs to |
| `GET` | `/restaurants/:slug/team` | owner, manager | The team roster |
| `GET` | `/restaurants/:slug/categories` | all staff | Categories |
| `POST`/`PATCH`/`DELETE` | `/restaurants/:slug/categories[/:id]` | owner, manager | Manage categories |
| `GET` | `/restaurants/:slug/products` | all staff | Products |
| `POST`/`PATCH`/`DELETE` | `/restaurants/:slug/products[/:id]` | owner, manager | Manage products |
| `GET`/`POST`/`PATCH`/`DELETE` | `/restaurants/:slug/tables[/:id]` | owner, manager | Manage tables |
| `GET` | `/restaurants/:slug/orders` | all staff | Order list, filtered and paginated |
| `GET` | `/restaurants/:slug/orders/:id` | all staff | One order with items and events |
| `POST` | `/restaurants/:slug/orders/:id/:action` | per verb | `accept`, `reject`, `prepare`, `ready`, `complete`, `cancel` |
| `POST` | `/restaurants/:slug/orders/:id/payment` | owner, manager, staff | Record a payment |
| `POST` | `/restaurants/:slug/orders/:id/payment/void` | owner, manager | Void a payment |

Roles are `owner`, `manager`, `staff` and `kitchen`. The kitchen role may move
an order forward but may not reject or cancel it.

## Architecture decisions

The reasoning behind the design lives in [`docs/decisions`](docs/decisions):

- [0001 Multi-tenant data model](docs/decisions/0001-multi-tenant-data-model.md)
- [0002 Exact money in integer millimes](docs/decisions/0002-exact-money-integer-millimes.md)
- [0003 Order lifecycle state machine](docs/decisions/0003-order-lifecycle-state-machine.md)
- [0004 Session security](docs/decisions/0004-session-security.md)

## Deployment

```bash
docker build -t restaurant-api backend/
docker run -p 3000:3000 -e DATABASE_URL=... -e APP_ORIGIN=... restaurant-api
```

The image runs as a non-root user, exposes a `HEALTHCHECK` against
`/api/v1/health`, and handles `SIGTERM` by draining in-flight requests
before closing the database pool.
