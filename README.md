# Coolflow service management

Coolflow is a React and Vite web app with a Node.js and Express API. MongoDB stores business accounts, workers, customers, service orders, and completion photos.

## Local setup

1. Install Node.js 20.19 or newer and pnpm 10.
2. Create a MongoDB Atlas cluster and database user. In Atlas Network Access, allow the IP address where the API will run.
3. Copy `.env.example` to `.env` and set `MONGODB_URI` to your Atlas connection string. Set `SESSION_SECRET` and `CRON_SECRET` to private random values (at least 32 characters). Configure `RESEND_API_KEY` and `EMAIL_FROM` to enable customer reminders.
   For shared Redis caching, set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from an Upstash Redis database. The app runs without Redis and skips the cache when those values are blank.
4. Install dependencies with `pnpm install`.
5. Start both the API and web app with `pnpm dev`.

Open the Vite URL shown in the terminal. The API runs on port 3001 and Vite proxies `/api` requests to it. Register the first owner account from the sign-in screen. Owners create worker accounts from the Workers page; share each worker's temporary password with them.

## Developer console

The private developer console is available at `/developer` (the `/develper` spelling opens the same screen). Before signing in, run `pnpm developer:setup` in an interactive terminal. It saves the developer email and a scrypt password hash to the Git-ignored `.env`; it does not save the raw password. Add `DEVELOPER_EMAIL` and `DEVELOPER_PASSWORD_HASH` from that local `.env` to the Vercel Production environment, then redeploy. The console can create owner/business accounts and view workspace totals.

## Deploy to Vercel

The project has an `/api` Node function and a Vite static frontend. Add these environment variables in Vercel Project Settings for Production, Preview, and Development as needed:

- `MONGODB_URI`: your MongoDB Atlas connection string
- `SESSION_SECRET`: a private random string of 32 or more characters
- `CRON_SECRET`: a private random string of 32 or more characters, used to protect scheduled photo cleanup
- `DEVELOPER_EMAIL` and `DEVELOPER_PASSWORD_HASH`: create them with `pnpm developer:setup`; never put the raw developer password in source code
- `RESEND_API_KEY`: optional, enables sending customer reminders
- `EMAIL_FROM`: optional verified sender address used by Resend
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: optional Upstash Redis REST credentials for short-lived, business-scoped API caching

Add Vercel's outbound IP access as required by your Atlas network configuration, then deploy. Never commit `.env` or paste database credentials into source files.

## Application behavior

- Owners create worker accounts, customer records, and orders.
- Workers see open orders and jobs assigned to their account. A job can be accepted only once.
- Workers can propose on-site extra work with item prices after the customer agrees. Owners approve or decline each request; approved charges update the order total and invoice, and a job cannot be completed while a request is waiting for review.
- Workers can upload before and after JPG, PNG, or WebP photos up to 500 KB each. The browser resizes and converts them to WebP. Order-list refreshes omit photo data; the detail endpoint returns it when an order is opened.
- Photos are automatically deleted 15 days after an order is completed. The order and its history remain. Local servers check daily; Vercel runs the cleanup daily.
- Owner and worker dashboards show completed-job earnings by day, month, and all time.
- Owners can email AC service reminders to customers with an email address on file when Resend is configured.

## API routes

- `POST /api/auth/register-owner`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/workers`, `POST /api/workers`
- `GET /api/customers`, `POST /api/customers`, `POST /api/reminders`
- `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders`, `POST /api/orders/:id/assign`, `POST /api/orders/:id/accept`, `POST /api/orders/:id/complete`
- `POST /api/orders/:id/extra-work`, `POST /api/orders/:id/extra-work/:requestId/review`
  `GET /api/orders?limit=50` enables cursor pagination; pass the returned `pagination.nextCursor` as `cursor` to fetch the next page (maximum 100 per page).
- `GET /api/summary`
- `GET /api/cron/delete-expired-order-photos` (protected by `CRON_SECRET`)
- `POST /api/developer/login`, `POST /api/developer/logout`, `GET /api/developer/me`, `GET /api/developer/owners`, `POST /api/developer/owners`
