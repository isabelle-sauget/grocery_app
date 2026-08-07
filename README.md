# Grocery App

A grocery tracking web app with a browser-based UI, a Node.js/Express backend, and web push notifications for expiring or soon-to-expire groceries.

The app lets a user:

- log in with a username and password
- add grocery items with a name, description, quantity, and expiry date
- consume, discard, or delete grocery items
- view their personal grocery history and simple statistics
- receive push notifications when items are expiring soon or expired

## What the app does

This project is a small full-stack grocery management app built for everyday fridge tracking.

### Core features

- Personal fridge list by user
- Quantity tracking for items
- Expiry date awareness
- History tracking for add/consume/discard/delete actions
- Simple user statistics
- Web Push Notification support using the VAPID + Service Worker model
- Daily expiry check automation via cron job

### Example user flow

1. A user logs in.
2. The frontend loads groceries, history, and stats from the backend.
3. The user adds products with an expiry date.
4. The app monitors those items and shows local in-page notifications.
5. If the user enabled push notifications, the browser can receive push notifications from the backend.

## Tech stack

- Frontend: Vite + plain JavaScript + Arrow.js
- Backend: Node.js + Express
- Database: SQLite via Sequelize
- Push notifications: Web Push API + Service Worker
- Scheduling: node-cron

## Project structure

- `src/` — frontend application code and styles
- `public/sw.js` — service worker for push notifications
- `server/` — Express API, database layer, push helper, and VAPID config
- `index.html` — entry page
- `vite.config.js` — Vite dev server proxy config

## Local database behavior

The app uses SQLite and automatically creates the database file on startup.

The database layer also bootstraps a couple of demo users on first run.

Set a local password in a `.env` file before starting the app, and the app will hash and verify it for those seeded users.

## API reference

Base URL for the backend during local development:

- `http://localhost:3000`

The frontend is proxied to the backend in development through Vite, so browser requests to `/api/...` are forwarded to the backend automatically.

### 1. Health check

#### GET `/api/ping`

Returns a simple server health response.

Example response:

```json
{ "ok": true }
```

### 2. Get VAPID public key

#### GET `/api/vapidPublicKey`

Returns the public VAPID key used by the browser to subscribe to push notifications.

Example response:

```json
{ "publicKey": "..." }
```

### 3. Subscribe to push notifications

#### POST `/api/subscribe`

Registers a browser push subscription for a user.

Request body:

```json
{
  "username": "isabelle",
  "subscription": {
    "endpoint": "https://fcm.googleapis.com/...",
    "keys": {
      "p256dh": "...",
      "auth": "..."
    }
  }
}
```

Response:

```json
{ "ok": true }
```

### 4. Unsubscribe from push notifications

#### POST `/api/unsubscribe`

Removes a stored push subscription.

Request body:

```json
{
  "username": "isabelle",
  "endpoint": "https://fcm.googleapis.com/..."
}
```

Response:

```json
{
  "removed": 1
}
```

### 5. Login

#### POST `/api/login`

Logs in a user using a username and password.

Request body:

```json
{
  "username": "andreea",
  "password": "REDACTED"
}
```

Notes:

- the password is checked against the hashed value in the database
- the password must be at least 8 characters long

Success response:

```json
{ "user": "andreea" }
```

Possible error responses:

- `400` if the payload is incomplete
- `400` with `short_password` if the password is too short
- `404` if the user does not exist
- `401` if the password is incorrect
- `500` for internal server errors

### 6. List groceries for a user

#### GET `/api/groceries?user=<username>`

Returns all grocery items for the supplied user.

Example response:

```json
[
  {
    "id": 1,
    "name": "Milk",
    "description": "2L",
    "qty": 2,
    "initialQty": 2,
    "exp": "2026-08-12",
    "created_at": "2026-08-05T12:00:00.000Z",
    "user_id": 1,
    "holder": "isabelle"
  }
]
```

### 7. Add a grocery item

#### POST `/api/groceries`

Creates a grocery item for the chosen holder.

Request body:

```json
{
  "name": "Milk",
  "description": "2L",
  "qty": 2,
  "initialQty": 2,
  "exp": "2026-08-12",
  "holder": "isabelle"
}
```

Response:

Returns the created grocery item object.

### 8. Consume a grocery item

#### PUT `/api/groceries/:id/consume`

Decreases the quantity of an item by 1.

If the item does not exist, the API returns:

```json
{ "error": "not found" }
```

### 9. Discard a grocery item

#### PUT `/api/groceries/:id/discard`

Sets the grocery quantity to 0 and records the waste in history.

### 10. Delete a single grocery item

#### DELETE `/api/groceries/:id`

Deletes one grocery item.

Response:

```json
{ "deleted": 1 }
```

### 11. Delete all groceries for a user

#### DELETE `/api/groceries?user=<username>`

Deletes all grocery records for the chosen user.

Response:

```json
{ "deleted": 3 }
```

### 12. Get history for a user

#### GET `/api/history?user=<username>`

Returns all history entries for a user.

Example response:

```json
[
  {
    "id": 1,
    "action": "add",
    "name": "Milk",
    "qty": 2,
    "date": "05/08/2026",
    "created_at": "2026-08-05T12:00:00.000Z",
    "holder": "isabelle"
  }
]
```

### 13. Clear history for a user

#### DELETE `/api/history?user=<username>`

Clears the history log for the selected user.

Response:

```json
{ "deleted": 4 }
```

### 14. Get simple stats for a user

#### GET `/api/stats?user=<username>`

Returns basic saved and wasted counts.

Example response:

```json
{ "saved": 12, "wasted": 3 }
```

### 15. Manual daily expiry check trigger

#### POST `/api/send-daily-check`

Runs the expiry notification check once immediately.

Response:

```json
{ "ok": true }
```

## Web push notification functionality

The app supports push notifications using the Web Push API.

### How it works

1. The browser requests a VAPID public key from the backend.
2. The frontend registers a service worker from `public/sw.js`.
3. The browser subscribes to push notifications using `PushManager.subscribe()`.
4. The subscription is sent to the backend through `POST /api/subscribe`.
5. The backend stores the subscription in the SQLite database.
6. A daily expiry check runs in the background and sends push notifications to users whose groceries are expiring within the next 3 days.

### Push service worker

The file `public/sw.js` handles:

- `push` events: receives the push payload and displays a notification
- `notificationclick` events: closes the notification and focuses or opens the app window

The notification payload uses a structure similar to:

```json
{
  "title": "Fridge Alert",
  "body": "You have 2 items expiring or expired."
}
```

### Notification behavior

The app sends notifications for items that are:

- already expired, or
- due to expire in the next 3 days

The browser-side expiry watcher also shows local browser notifications while the app is open, when the user has granted notification permission.

### Push setup note

The backend automatically generates VAPID keys and stores them in:

- `server/vapid.json`

If this file is missing, it is created when the server starts.

## Running this app on your own machine

### Prerequisites

Make sure you have:

- Node.js 18+ recommended
- npm
- a browser with notification permission support

### 1. Clone or download the project

```bash
git clone <your-repo-url>
cd GROCERY_APP_PROIECT
```

### 2. Install dependencies

```bash
npm install
```

### 3. Start the backend server

Open a terminal in the project root and run:

```bash
npm run server
```

This starts the Express API on:

- `http://localhost:3000`

### 4. Start the frontend development server

Open a second terminal in the project root and run:

```bash
npm run dev
```

This starts Vite on:

- `http://localhost:5173`

### 5. Open the app in your browser

Visit:

```text
http://localhost:5173
```

### 6. Log in

Use one of the seeded users and the password configured in your local `.env` file.

### 7. Enable browser notifications

When the app asks for permission, allow notifications in the browser.

If push notifications are not working, make sure:

- the backend is running
- the service worker is registered successfully
- the page is served over `localhost` or HTTPS
- the browser allows notifications for the site

## Useful commands

```bash
npm run dev
npm run build
npm run server
```

## Notes

- The Vite dev server proxies `/api/*` requests to the Express backend.
- The backend uses a SQLite database file created automatically on first run.
- The web push subscription storage is persisted in the database.
- The push notification schedule is configured in the backend and runs automatically.

