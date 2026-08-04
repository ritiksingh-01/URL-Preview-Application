# URL Preview Application

A full-stack web application that generates rich link previews for any URL. Users can register, authenticate, save URLs to their personal dashboard, and view scraped metadata — including titles, descriptions, favicons, and screenshots — powered by a multi-engine headless browsing pipeline.

---

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
  - [1. Clone the Repository](#1-clone-the-repository)
  - [2. Backend Setup](#2-backend-setup)
  - [3. Frontend Setup](#3-frontend-setup)
- [Environment Variables](#environment-variables)
- [API Reference](#api-reference)
- [Scripts](#scripts)
- [Contributing](#contributing)
- [License](#license)

---

## Features

- **User Authentication** — Register and log in using JWT tokens stored in HTTP-only cookies, with a token blacklist for secure logout
- **URL Preview Generation** — Fetch rich metadata (title, description, favicon, OG image) and screenshots from any public URL
- **Live Preview** — Instantly preview a URL without saving it to your account
- **Save & Manage Links** — Persist previews to your personal dashboard and delete them when no longer needed
- **Multi-Engine Scraping** — A resilient scraping pipeline with automatic fallback across Playwright, Crawlee, Puppeteer, Selenium, and static metadata parsing
- **SSRF Protection** — DNS resolution checks block requests to private and loopback IP ranges
- **Protected Routes** — All data operations require a valid authentication token

---

## Tech Stack

### Backend

| Technology | Purpose |
|---|---|
| **Node.js + Express 5** | REST API server |
| **MongoDB + Mongoose** | Database & ODM |
| **Playwright** | Primary headless browser engine for scraping & screenshots |
| **Crawlee** | Crawling orchestration with in-memory execution |
| **Puppeteer** | Secondary headless browser fallback |
| **Selenium WebDriver** | Tertiary browser fallback |
| **JWT + bcryptjs** | Authentication & password hashing |
| **cookie-parser** | HTTP-only cookie management |
| **cors** | Cross-origin request handling |
| **dotenv** | Environment configuration |
| **nodemon** | Development auto-reload |

### Frontend

| Technology | Purpose |
|---|---|
| **React 19** | UI library |
| **Vite 8** | Build tool & development server |
| **React Router v7** | Client-side routing |
| **Axios** | HTTP client for API requests |
| **Sass** | CSS preprocessor |

---

## Project Structure

```
URL-Preview-Application/
├── Backend/
│   ├── src/
│   │   ├── app.js                    # Express app setup, middleware & route mounting
│   │   ├── config/
│   │   │   └── database.js           # MongoDB connection
│   │   ├── controllers/
│   │   │   ├── auth.controller.js    # Register, login, logout, get-me
│   │   │   └── url.controller.js     # Create, list, live-preview, delete
│   │   ├── middleware/
│   │   │   └── auth.middleware.js    # JWT verification & blacklist check
│   │   ├── models/
│   │   │   ├── user.model.js         # User schema
│   │   │   ├── url.model.js          # Saved URL preview schema
│   │   │   └── blacklist.model.js    # Token blacklist schema
│   │   ├── routes/
│   │   │   ├── auth.routes.js        # /api/auth/*
│   │   │   └── url.routes.js         # /api/urls/*
│   │   └── services/
│   │       └── preview.service.js    # Multi-engine scraping & screenshot pipeline
│   ├── uploads/                      # Locally stored screenshot files
│   ├── server.js                     # Application entry point
│   ├── package.json
│   └── .env                          # Environment variables (not committed)
│
└── Frontend/
    ├── src/
    │   ├── main.jsx                  # React entry point
    │   ├── App.jsx                   # Root component
    │   ├── app.routes.jsx            # React Router configuration
    │   ├── features/
    │   │   └── auth/
    │   │       ├── pages/
    │   │       │   ├── Home.jsx      # Dashboard — save & manage URL previews
    │   │       │   ├── Login.jsx     # Login page
    │   │       │   └── Register.jsx  # Registration page
    │   │       ├── hooks/
    │   │       │   └── useAuth.js    # Authentication hook
    │   │       ├── services/
    │   │       │   ├── auth.api.js   # Auth API calls
    │   │       │   └── url.api.js    # URL preview API calls
    │   │       ├── auth.context.jsx  # Auth state context provider
    │   │       ├── auth.form.scss    # Form styles
    │   │       └── home.scss         # Dashboard styles
    │   └── style/                    # Global Sass stylesheets
    ├── index.html
    ├── vite.config.js
    └── package.json
```

---

## Prerequisites

Ensure the following are installed before getting started:

- **Node.js** v18 or higher — [nodejs.org](https://nodejs.org/)
- **npm** v9 or higher (bundled with Node.js)
- **MongoDB** — a local instance or a [MongoDB Atlas](https://www.mongodb.com/atlas) cloud cluster
- **Git** — [git-scm.com](https://git-scm.com/)

> **Note:** Playwright downloads its browser binaries automatically during `npm install`. This requires an active internet connection and approximately 300 MB of free disk space.

---

## Getting Started

### 1. Clone the Repository

```bash
git clone https://github.com/your-username/URL-Preview-Application.git
cd URL-Preview-Application
```

---

### 2. Backend Setup

**Install dependencies:**

```bash
cd Backend
npm install
```

**Install Playwright's Chromium browser:**

```bash
npx playwright install chromium
```

**Configure environment variables:**

Create a `.env` file inside the `Backend/` directory (see [Environment Variables](#environment-variables) for details):

```env
MONGO_URI=mongodb+srv://<username>:<password>@cluster0.xxxxxx.mongodb.net/url-preview
JWT_SECRET=your_super_secret_jwt_key_here
PORT=3000
```

**Start the development server:**

```bash
npm run dev
```

The API will be available at `http://localhost:3000`.

---

### 3. Frontend Setup

Open a **new terminal** from the project root and run:

```bash
cd Frontend
npm install
npm run dev
```

The frontend dev server will start at `http://localhost:5173`.

> Make sure the backend server is running before interacting with the application.

---

## Environment Variables

All environment variables are defined in `Backend/.env`. **This file must never be committed** — it is already included in `.gitignore`.

| Variable | Required | Description |
|---|---|---|
| `MONGO_URI` | ✅ Yes | MongoDB connection string. Accepts both local (`mongodb://localhost:27017/url-preview`) and Atlas URIs. |
| `JWT_SECRET` | ✅ Yes | Secret key used to sign and verify JWT tokens. Use a long, randomly generated string. |
| `PORT` | ⚠️ Optional | Port the Express server listens on. Defaults to `3000` if not set. |

**Generate a cryptographically secure `JWT_SECRET`:**

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## API Reference

**Base URL:** `http://localhost:3000`

### Authentication — `/api/auth`

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Register a new user account |
| `POST` | `/api/auth/login` | Public | Log in and receive a JWT cookie |
| `GET` | `/api/auth/logout` | Public | Clear the auth cookie and blacklist the token |
| `GET` | `/api/auth/get-me` | 🔒 Private | Return the currently authenticated user's details |

### URL Previews — `/api/urls`

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/urls` | 🔒 Private | Generate and persist a new URL preview |
| `POST` | `/api/urls/preview` | 🔒 Private | Generate a live URL preview without saving |
| `GET` | `/api/urls` | 🔒 Private | Retrieve all saved previews for the authenticated user |
| `DELETE` | `/api/urls/:id` | 🔒 Private | Delete a saved URL preview by its ID |

> **🔒 Private** endpoints require a valid JWT cookie, obtained after a successful login.

---

## Scripts

### Backend

| Command | Description |
|---|---|
| `npm run dev` | Start the development server with hot-reload via nodemon |
| `npm start` | Start the server in production mode |
| `npm run build` | Install Playwright's Chromium browser (used in CI/CD pipelines) |
| `npx playwright install chromium` | Manually download Playwright's Chromium binary |

### Frontend

| Command | Description |
|---|---|
| `npm run dev` | Start the Vite development server with HMR |
| `npm run build` | Compile and bundle the app for production |
| `npm run preview` | Serve the production build locally for inspection |
| `npm run lint` | Run ESLint across all source files |

---