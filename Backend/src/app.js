const express = require('express')
const authRouter = require("./routes/auth.routes")
const urlRouter = require("./routes/url.routes")
const cookieParser = require("cookie-parser")
const cors = require("cors")

const app = express();

app.use(cors({
    origin : "http://localhost:5173",
    credentials: true
}))

// Security headers middleware
app.use((req, res, next) => {
  // Prevent MIME type sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');
  
  // Control referrer information
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  
  // Prevent clickjacking
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  
  // Disable XSS filter bypass
  res.setHeader('X-XSS-Protection', '1; mode=block');
  
  next();
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// using all the routes here
app.use("/api/auth", authRouter)
app.use("/api/urls", urlRouter)


module.exports = app
