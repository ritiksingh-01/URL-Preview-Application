# 🔗 URL Preview Application

A full-stack web application that generates rich link previews for any URL. Users can authenticate, save URLs, and view metadata previews (title, description, screenshot) powered by Playwright headless browsing.

---

## 📋 Table of Contents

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
- [Deployment](#deployment)
  - [Frontend — Vercel](#frontend--vercel)
  - [Backend — Render](#backend--render)
- [Scripts](#scripts)
- [Contributing](#contributing)

---


## ✨ Features

- 🔐 **User Authentication** — Register, login, and logout with JWT-based auth stored in HTTP-only cookies
- 🌐 **URL Preview Generation** — Scrapes metadata (title, description, favicon, screenshot) using Playwright
- 💾 **Save & Manage Links** — Save previews to your personal dashboard, delete when no longer needed
- 📸 **Screenshot Capture** — Headless browser screenshots of any URL
- 🛡️ **Protected Routes** — All preview operations require authentication

---

## 🛠 Tech Stack

### Backend
| Technology | Purpose |
|---|---|
| **Node.js + Express 5** | REST API server |
| **MongoDB + Mongoose** | Database & ODM |
| **Playwright** | Headless browser for URL scraping & screenshots |
| **JWT + bcryptjs** | Authentication & password hashing |
| **cookie-parser** | HTTP-only cookie management |
| **dotenv** | Environment configuration |
| **nodemon** | Development auto-reload |

### Frontend
| Technology | Purpose |
|---|---|
| **React 19** | UI library |
| **Vite** | Build tool & dev server |
| **React Router v7** | Client-side routing |
| **Axios** | HTTP client |
| **Sass** | CSS preprocessor |

---

## 📁 Project Structure

```
URL-Preview-Application/
├── Backend/
│   ├── src/
│   │   ├── app.js              # Express app setup & middleware
│   │   ├── config/
│   │   │   └── database.js     # MongoDB connection
│   │   ├── controllers/
│   │   │   ├── auth.controller.js
│   │   │   └── url.controller.js
│   │   ├── middleware/
│   │   │   └── auth.middleware.js
│   │   ├── models/
│   │   ├── routes/
│   │   │   ├── auth.routes.js  # /api/auth/*
│   │   │   └── url.routes.js   # /api/urls/*
│   │   └── services/
│   │       └── preview.service.js  # Playwright scraping logic
│   ├── scripts/
│   │   ├── test-playwright.js          # Playwright smoke test
│   │   └── test-browserless-function.js
│   ├── uploads/                # Stored screenshots
│   ├── server.js               # Entry point
│   ├── package.json
│   └── .env                    # Environment variables (not committed)
│
└── Frontend/
    ├── src/
    │   ├── main.jsx            # React entry point
    │   ├── App.jsx
    │   ├── app.routes.jsx      # React Router config
    │   ├── features/
    │   │   └── auth/
    │   │       └── pages/
    │   │           ├── Home.jsx
    │   │           ├── Login.jsx
    │   │           └── Register.jsx
    │   └── style/              # Sass stylesheets
    ├── index.html
    ├── vite.config.js
    └── package.json
```

---

## ✅ Prerequisites

Make sure you have the following installed before getting started:

- **Node.js** v18+ — [Download](https://nodejs.org/)
- **npm** v9+ (comes with Node.js)
- **MongoDB** — Either a local instance or a [MongoDB Atlas](https://www.mongodb.com/atlas) cluster
- **Git** — [Download](https://git-scm.com/)

> **Note:** Playwright will automatically download its browser binaries during `npm install`. This requires an internet connection and ~300 MB of disk space.

---

## 🚀 Getting Started

### 1. Clone the Repository

```bash
git clone https://github.com/your-username/URL-Preview-Application.git
cd URL-Preview-Application
```

---

### 2. Backend Setup

```bash
cd Backend
npm install
```

#### Install Playwright Browsers

After installing dependencies, download the Playwright browser binaries (Chromium):

```bash
npx playwright install chromium
```

#### Configure Environment Variables

Create a `.env` file inside the `Backend/` directory:

```bash
# Backend/.env
MONGO_URI=mongodb+srv://<username>:<password>@cluster0.xxxxxx.mongodb.net/url-preview
JWT_SECRET=your_super_secret_jwt_key_here
BROWSERLESS_TOKEN=your_browserless_token_here   # Optional — only if using Browserless.io
```

> See [Environment Variables](#environment-variables) below for a full description of each variable.

#### Start the Backend Server

```bash
# Development mode (auto-reload via nodemon)
npx nodemon server.js

# OR — Production mode
node server.js
```

The backend API will be available at **http://localhost:3000**

---

### 3. Frontend Setup

Open a **new terminal** in the project root and run:

```bash
cd Frontend
npm install
npm run dev
```

The frontend dev server will start at **http://localhost:5173**

> Make sure the backend server is running before using the app.

---

## ⚙️ Environment Variables

All environment variables live in `Backend/.env`. **Never commit this file** — it is already listed in `.gitignore`.

| Variable | Required | Description |
|---|---|---|
| `MONGO_URI` | ✅ Yes | MongoDB connection string (Atlas or `mongodb://localhost:27017/url-preview`) |
| `JWT_SECRET` | ✅ Yes | Secret key used to sign JWT tokens. Use a long random string. |
| `BROWSERLESS_TOKEN` | ⚠️ Optional | API token for [Browserless.io](https://browserless.io). Only required if using the cloud-based scraping service instead of local Playwright. |

**Generate a secure `JWT_SECRET` with Node.js:**

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 📡 API Reference

Base URL: `http://localhost:3000`

### Auth Endpoints — `/api/auth`

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Register a new user account |
| `POST` | `/api/auth/login` | Public | Login and receive a JWT auth cookie |
| `GET` | `/api/auth/logout` | Public | Clear the auth cookie (logout) |
| `GET` | `/api/auth/get-me` | 🔒 Private | Get the currently logged-in user's details |

### URL Preview Endpoints — `/api/urls`

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/urls` | 🔒 Private | Generate and save a new URL preview |
| `GET` | `/api/urls` | 🔒 Private | Retrieve all saved URL previews for the logged-in user |
| `DELETE` | `/api/urls/:id` | 🔒 Private | Delete a saved URL preview by its ID |

> 🔒 **Private** routes require a valid JWT cookie obtained after a successful login.

---

## 🚀 Deployment

### Frontend — Vercel

The frontend is deployed at **https://url-preview-application.vercel.app**

Vercel auto-deploys from the `Frontend/` directory on every push. No extra configuration is needed.

---

### Backend — Render

#### Option A — Auto-deploy with `render.yaml` (recommended)

A [`render.yaml`](./render.yaml) is included at the project root. Simply:

1. Go to [render.com](https://render.com) → **New** → **Blueprint**
2. Connect your GitHub repository
3. Render will detect `render.yaml` and configure the service automatically
4. In the **Environment** tab, add your secret env vars:

| Key | Value |
|---|---|
| `MONGO_URI` | Your MongoDB Atlas connection string |
| `JWT_SECRET` | A long random secret string |
| `BROWSERLESS_TOKEN` | *(Optional)* Your Browserless.io token |

#### Option B — Manual setup on Render

1. Go to [render.com](https://render.com) → **New** → **Web Service**
2. Connect your GitHub repo
3. Set the **Root Directory** to `Backend`
4. Fill in the build & start commands:

| Setting | Value |
|---|---|
| **Build Command** | `npm install && npm run build` |
| **Start Command** | `npm start` |
| **Node Version** | `18` or higher |

5. Add the environment variables listed in the table above
6. Click **Deploy**

#### ⚠️ Important — Cookie / SameSite note

Because the frontend (Vercel) and backend (Render) are on **different domains**, JWT cookies set with `SameSite=Strict` or `SameSite=Lax` will be blocked by the browser.

Make sure your auth cookie is set with:
```js
res.cookie("token", token, {
  httpOnly: true,
  secure: true,        // required for cross-origin HTTPS
  sameSite: "none",    // required for cross-origin requests
});
```

If you see 401 errors on the production frontend even after login, this is the most likely cause.

---

## 📜 Scripts


### Backend

| Command | Description |
|---|---|
| `npx nodemon server.js` | Start dev server with hot-reload |
| `node server.js` | Start production server |
| `node scripts/test-playwright.js` | Run Playwright smoke test against sample URLs |
| `node scripts/test-browserless-function.js` | Run Browserless.io integration test |
| `npx playwright install chromium` | Download Playwright's Chromium browser |

### Frontend

| Command | Description |
|---|---|
| `npm run dev` | Start Vite development server (HMR enabled) |
| `npm run build` | Build optimized production bundle |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Lint source files with ESLint |

---

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/your-feature-name`
3. Commit your changes: `git commit -m 'feat: add your feature'`
4. Push to the branch: `git push origin feature/your-feature-name`
5. Open a Pull Request

---

## 📄 License

This project is open source and available under the [MIT License](LICENSE).
