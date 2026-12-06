# Restaurant Platform

A multi-tenant ordering platform for restaurants. One deployment serves many
restaurants; each has its own menu, tables, staff team and orders.

```
backend/    Express + PostgreSQL API
frontend/   Browser client (customer ordering, staff, admin)
docs/       Architecture decision records
```

## Product and readiness

The product is a multi-tenant ordering service sold to restaurants and cafés.
Each table has **one physical card** with a printed QR code and an NFC chip.
Both technologies use the same table URL: scanning the QR or tapping the same
card opens that restaurant's menu and keeps the table attached to a dine-in
order. The QR/NFC card does not require the customer to install an app.

| Area | State |
| --- | --- |
| Tenant isolation, roles and sessions | Implemented |
| Menu, products, options and table links | Implemented |
| Public ordering, server-side pricing and idempotency | Implemented |
| Staff order workflow and manual payment recording | Implemented |
| Restaurant settings, team and reports APIs | Implemented |
| Customer, staff and admin browser flows | Implemented; see known launch gaps below |
| QR generation and NFC target URL | Implemented; NFC chip programming is performed during card production |
| Multi-instance real-time event delivery | Not ready: current event stream is process-local |

This repository contains the product code, not a fully provisioned production
service. Before accepting real customers, deploy behind HTTPS with a public
`APP_ORIGIN`, provision and back up PostgreSQL, configure production secrets,
and decide on the following operational integrations:

- The NFC chip in each **single combined QR + NFC table card** must be
  programmed with exactly the same public table URL encoded by its QR. Rotating
  a table token means reprinting the QR and reprogramming that card's NFC chip.
- Live staff events use an in-memory event emitter. Run a single application
  instance or replace it with a shared event transport before scaling to
  multiple instances.
- Payments are recorded by staff; no online payment provider is integrated.
- Team invitations remain manual. Platform owner invitations are emailed
  automatically when Gmail SMTP is configured; if delivery is unavailable, the
  admin page displays the one-time link for manual sharing.
- The database-backed integration suite requires PostgreSQL 17 and a database
  ending in `_test`. Docker Desktop must be running for the documented local
  setup.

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
Demo credentials are for local development only; never use them in production.

## Scripts

Run these from `backend/`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the API with file watching |
| `npm start` | Start the API |
| `npm run bootstrap:admin` | Create the one-time initial platform admin from environment variables |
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

The tracked `backend/.env.test` contains safe local defaults. For a remote
staging database, put overrides in the ignored `backend/.env.test.local`;
test scripts load it without replacing variables already set by the shell or
CI. Use Render's external URL with `sslmode=require`, and never point tests at
the production database.

Staff sign-in sessions last 12 hours by default. Users may choose “Rester
connecté” to keep a browser session for up to 30 days; signing out revokes the
server-side session immediately.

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
| `APP_ORIGIN` | `http://localhost:3000` | Canonical origin used for CSRF checks and generated table-card links; use the public HTTPS origin in production |
| `APP_ORIGINS` | `APP_ORIGIN` | Extra browser origins allowed to call the API |
| `TRUST_PROXY_HOPS` | `0` | Number of trusted reverse proxies; set to `1` on Render |
| `IMAGE_STORAGE_PROVIDER` | `local` | `local` or `cloudinary` for durable images on ephemeral hosts |
| `CLOUDINARY_CLOUD_NAME` | - | Required when Cloudinary image storage is enabled |
| `CLOUDINARY_API_KEY` | - | Required when Cloudinary image storage is enabled |
| `CLOUDINARY_API_SECRET` | - | Required when Cloudinary image storage is enabled; keep secret |
| `SMTP_HOST` | `smtp.gmail.com` | Gmail SMTP host for automatic owner invitations |
| `SMTP_PORT` | `587` | Gmail SMTP STARTTLS port |
| `SMTP_USER` | - | Sender Gmail address |
| `SMTP_PASS` | - | Google App Password; keep secret |
| `EMAIL_FROM` | `Reservini <SMTP_USER>` | Optional matching sender display name and address |
| `VAPID_PUBLIC_KEY` | - | Public VAPID key used by browser push notifications |
| `VAPID_PRIVATE_KEY` | - | Private VAPID key; keep secret and do not rotate without resubscribing devices |
| `VAPID_SUBJECT` | - | Contact URI, for example `mailto:support@example.com`; set all VAPID values together |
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
| `GET` | `/public/push/vapid-public-key` | Check whether customer push notifications are configured |
| `POST`/`DELETE` | `/public/orders/:publicToken/push-subscriptions` | Subscribe a device to, or remove it from, order status notifications |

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
docker build -f backend/Dockerfile -t restaurant-api .

# Run migrations using the same production environment and database as the API.
docker run --rm --env-file .env.production restaurant-api npm run migrate

# Keep uploads persistent and bind locally so a TLS reverse proxy can front the app.
docker run -d --name restaurant-api --restart unless-stopped \
  --env-file .env.production -p 127.0.0.1:3000:3000 \
  -v restaurant-uploads:/app/backend/uploads restaurant-api
```

The production environment file must set `NODE_ENV=production`, `DATABASE_URL`
and the public HTTPS `APP_ORIGIN`; keep it outside version control. The reverse
proxy must terminate HTTPS. The image includes both the API and browser
frontend, runs as a non-root user, exposes a `HEALTHCHECK` against
`/api/v1/health`, and handles `SIGTERM` by draining in-flight requests before
closing the database pool. Back up PostgreSQL and the persistent uploads volume.

To enable order-status notifications, generate a VAPID key pair with
`cd backend && npx web-push generate-vapid-keys`, then configure
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` in the deployment
environment. Customers opt in from the order tracking page; push notifications
require HTTPS and browser permission. On iPhone and iPad, the site must first be
added to the Home Screen. Without VAPID configuration, live tracking continues
to work while the page is open.

### Render

The root [`render.yaml`](render.yaml) Blueprint provisions a single web service,
PostgreSQL 17 in Frankfurt, a persistent uploads disk, health checks, and
pre-deploy database migrations. It uses Render's generated HTTPS URL until a
custom domain is configured. Import the repository as a Blueprint in Render;
review the paid service, database, and disk plan before confirming creation.
After adding a custom domain, set both `APP_ORIGIN` and `APP_ORIGINS` to that
HTTPS origin in the service environment. Keep the service at one instance while
order events use the in-process stream.

After the first deploy, create the initial platform administrator once from the
web service's private Shell. Set `BOOTSTRAP_ADMIN_EMAIL` and
`BOOTSTRAP_ADMIN_PASSWORD` there (at least 12 characters), then run
`npm run bootstrap:admin`. Do not add these bootstrap variables to the permanent
service environment or run demo seeding in production. Sign in to the platform
admin page at `/admin/platform.html` to create a restaurant and share its
one-time owner invitation link. To send owner invitations automatically, set
`SMTP_USER` to the Gmail account, `SMTP_PASS` to its Google App Password, and
`EMAIL_FROM` to a matching sender in the Render environment. Gmail requires
2-Step Verification for App Passwords. Invitations expire after 72 hours. The
invited owner creates their account from the emailed link. If SMTP is missing
or unavailable, the admin page shows a link for manual sharing. Team invitations
remain manual.

Platform admins can archive a restaurant from the same page. This suspends
access and public ordering while preserving its menu, members and order history;
set the restaurant status back to Active to restore access.
The admin page also lists owners with access and can remove an owner's access
from one restaurant without deleting the user's account or order history.
At least one active owner must remain; invite another owner before removing the
last one. After archiving a restaurant, platform admins can permanently delete
it and its menu, stored images, memberships, invitations, and order/payment
history. User accounts remain available for other restaurants.

#### Temporary free demo

[`render.demo.yaml`](render.demo.yaml) is a separate, non-production Blueprint
for a short demo. It keeps the paid production Blueprint unchanged, runs only a
Free Render web service, and expects its database and image storage to be
configured separately. The demo uses Neon Free for PostgreSQL and Cloudinary
Free for product photos so Render's ephemeral filesystem cannot erase images.
Create both accounts yourself and enter their credentials only in the Render
Dashboard. Choose a Neon project in an EU region where available and use its
direct (non-pooled) PostgreSQL connection string with SSL enabled.

When importing the repository in Render, select `render.demo.yaml` as the
Blueprint file path. Confirm that the review shows no paid services, databases,
or disks. Provide `DATABASE_URL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
and `CLOUDINARY_API_SECRET` when prompted. The demo runs database migrations
at startup, including after a free service spins back up.

Free instances can sleep, have limited compute/storage/transfer, and do not
provide production-grade availability or backups. Use only synthetic demo data,
not customer or payment information. For the initial platform administrator,
create a local, ignored `backend/.env.demo.local` containing `NODE_ENV`,
`DATABASE_URL`, `BOOTSTRAP_ADMIN_EMAIL`, and `BOOTSTRAP_ADMIN_PASSWORD`, then
from `backend` run:

```bash
node --env-file=.env.demo.local scripts/bootstrap-admin.js
```

The Render Free service has no Shell, so this one-time command connects directly
to the demo Neon database from your computer. Remove the local environment file
after it succeeds. Run a complete public-menu, QR/table, customer-order, and
staff-status test before sharing the demo URL.
