# BPCL Supply App — Full Stack Application

Node.js + Express backend with integrated HTML/JS frontend.

---

## Tech Stack

| Layer       | Technology                  |
|-------------|-----------------------------|
| Runtime     | Node.js (v18+)              |
| Framework   | Express.js                  |
| Frontend    | HTML, CSS, JavaScript       |
| Database    | MS SQL Server / PostgreSQL  |
| Auth        | JWT + express-session       |
| ORM/Query   | mssql / pg via db-adapter   |

---

## Project Structure

```
├── server.js          # Main Express server
├── db-adapter.js      # Database connection adapter
├── middleware/        # Auth and other middlewares
├── public/            # Frontend static files
│   ├── index.html     # Login page
│   ├── dashboard.html # Main dashboard
│   ├── report.html    # Report page
│   ├── js/            # JavaScript files
│   └── logo_image.png # Logo
├── package.json
└── .env               # Environment configuration
```

---

## Prerequisites

- **Node.js** v18 or higher → https://nodejs.org
- **MS SQL Server** or **PostgreSQL 16** installed and running
- `git` installed

---

## Local Setup

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd bpcl-supply-app
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Copy the example file and fill in your values:

```bash
cp .env.example .env
```

Edit `.env`:

```env
PG_USER=your_db_user
PG_PASSWORD=your_db_password
PG_HOST=127.0.0.1
PG_PORT=5432
PG_DATABASE=supplyappdb
JWT_SECRET=your_jwt_secret_key
SESSION_SECRET=your_session_secret_key
```

> **Note:** Default PostgreSQL port is `5432`. Change to `5433` if your instance runs on a non-standard port.

### 4. Set up the PostgreSQL database

Connect to PostgreSQL and create the database:

```bash
psql -U postgres
```

```sql
CREATE DATABASE supplyappdb;
CREATE USER your_db_user WITH PASSWORD 'your_db_password';
GRANT ALL PRIVILEGES ON DATABASE supplyappdb TO your_db_user;
\q
```

> If you have an existing data dump (`.sql` file), restore it:
> ```bash
> psql -U your_db_user -d supplyappdb -f backup.sql
> ```

### 5. Start the server

```bash
node server.js
```

The server will start on **http://localhost:3000**

You should see:
```
Server running on port 3000
Database connected successfully
```

---

## Project Structure

```
my-backend/
├── server.js          # Main Express app, all route handlers
├── db-adapter.js      # PostgreSQL adapter (MSSQL-compatible API wrapper)
├── middleware/        # Auth middleware (JWT verification, role checks)
├── public/            # Static files served by Express (if any)
├── .env               # Environment variables (NOT committed to git)
├── .env.example       # Template for environment variables
├── package.json       # Node.js dependencies
└── README.md          # This file
```

---

## Environment Variables Reference

| Variable       | Description                          | Example              |
|----------------|--------------------------------------|----------------------|
| `PG_USER`      | PostgreSQL username                  | `appuser`            |
| `PG_PASSWORD`  | PostgreSQL password                  | `strongpassword`     |
| `PG_HOST`      | PostgreSQL host                      | `127.0.0.1`          |
| `PG_PORT`      | PostgreSQL port                      | `5432`               |
| `PG_DATABASE`  | Database name                        | `supplyappdb`        |
| `JWT_SECRET`   | Secret key for signing JWT tokens    | `random64charstring` |
| `SESSION_SECRET` | Secret key for session encryption  | `random64charstring` |

---

## API Overview

| Method | Endpoint                    | Description                  |
|--------|-----------------------------|------------------------------|
| POST   | `/loginUser`                | User login                   |
| GET    | `/api/dashboard`            | Dashboard summary data       |
| GET    | `/getMonthlyReport`         | Monthly delivery report      |
| GET    | `/getRBUWiseDelivery`       | RBU-wise delivery data       |
| GET    | `/getCombinedData`          | Combined report data         |
| GET    | `/getTestResults`           | Quality test results         |
| GET    | `/workerPaymentReport`      | Worker payment report        |
| GET    | `/pickerPayments`           | Picker payment details       |
| POST   | `/logout`                   | User logout                  |

---

## Deployment (Production)

### Option 1 — PM2 (recommended)

```bash
npm install -g pm2
pm2 start server.js --name bpcl-backend
pm2 save
pm2 startup   # auto-start on reboot
```

Check status:
```bash
pm2 status
pm2 logs bpcl-backend
```

### Option 2 — systemd service

Create `/etc/systemd/system/bpcl-backend.service`:

```ini
[Unit]
Description=BPCL Backend API
After=network.target postgresql.service

[Service]
Type=simple
User=javed
WorkingDirectory=/home/javed/Desktop/BPCL old/my-backend
ExecStart=/usr/bin/node server.js
Restart=on-failure
EnvironmentFile=/home/javed/Desktop/BPCL old/my-backend/.env

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable bpcl-backend
sudo systemctl start bpcl-backend
sudo systemctl status bpcl-backend
```

---

## CORS Configuration

The backend allows requests from these origins by default:
- `http://localhost:8080` (local frontend dev)

To allow your production frontend domain, update the `cors` config in `server.js`:

```js
app.use(cors({
  origin: ['http://localhost:8080', 'https://your-production-domain.com'],
  credentials: true
}));
```

---

## Troubleshooting

| Problem | Likely Cause | Fix |
|---------|-------------|-----|
| `ECONNREFUSED 5432` | PostgreSQL not running | `sudo systemctl start postgresql` |
| `password authentication failed` | Wrong `.env` credentials | Check `PG_USER` and `PG_PASSWORD` in `.env` |
| `relation does not exist` | Tables not created | Restore database from backup |
| `port 3000 already in use` | Another process on port 3000 | `pkill -f "node.*server.js"` then restart |
| CORS errors in browser | Frontend origin not whitelisted | Add frontend URL to CORS origin list in `server.js` |
