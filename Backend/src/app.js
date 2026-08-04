const express = require('express')
const authRouter = require("./routes/auth.routes")
const urlRouter = require("./routes/url.routes")
const cookieParser = require("cookie-parser")
const cors = require("cors")
const path = require("path")

const app = express();

const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:5174",
  "https://url-preview-application.vercel.app",
  ...(process.env.CLIENT_URL ? [process.env.CLIENT_URL] : []),
];
app.use(cors({
    origin : function (origin, callback) {
      if (!origin || allowedOrigins.indexOf(origin) !== -1) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true
}))

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Serve uploads statically
app.use("/uploads", express.static(path.join(__dirname, "../uploads")));

// using all the routes here
app.use("/api/auth", authRouter)
app.use("/api/urls", urlRouter)


module.exports = app