const express = require("express");
const nodemailer = require("nodemailer");
const cors = require("cors");
const dotenv = require("dotenv");
const axios = require("axios");
const csv = require("csv-parser");
const { Readable } = require("stream");
const moment = require("moment");
const fs = require("fs");
const path = require("path");
const { google } = require("googleapis");
const delay = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;

const SPREADSHEET_ID = "1fBHMMn2UhRa14awt9WJXSS_H8eM3ewD1exY6ashTRDo";

const SHEET_CSV_URL =
"https://docs.google.com/spreadsheets/d/e/2PACX-1vQMxNiLSm6rU80Q116OMyZoTJwQOgaSAknyKfKFFxiXH2dH8GcOtbsleB6rWnR0unitnEgEzP4klBgY/pub?gid=1131669819&single=true&output=csv";

const BASE_URL = "http://localhost:3000";

const templatePath = path.join(__dirname, "email_HTML.html");

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

function checkApiKey(req, res, next) {
  const apiKey = req.headers["x-api-key"];

  if (!apiKey || apiKey !== process.env.API_KEY) {
    return res.status(401).json({
      success: false,
      message: "Unauthorized",
    });
  }

  next();
}

const auth = new google.auth.GoogleAuth({
  keyFile: "google-service-account.json",
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
});

const sheets = google.sheets({
  version: "v4",
  auth,
});

app.post("/send-today-emails", checkApiKey, async (req, res) => {
  try {
    const response = await axios.get(SHEET_CSV_URL);

    const results = [];

    Readable.from(response.data)
      .pipe(csv())
      .on("data", (row) => {
        results.push(row);
      })
      .on("end", async () => {
        try {
          const today = moment().format("YYYY-MM-DD");

          console.log("Sheet Data:", results);
          console.log("Today Date:", today);

          const todayUsers = results.filter((row) => {
            const sheetDate = moment(
              row.Date,
              [
                "YYYY-MM-DD",
                "DD-MM-YYYY",
                "MM-DD-YYYY",
                "DD/MM/YYYY",
                "D/M/YYYY",
                "MM/DD/YYYY",
                "YYYY/MM/DD",
                "DD MMM YYYY",
                "MMM DD YYYY",
                "DD-MMM-YYYY",
              ],
              true
            );

            return (
              sheetDate.isValid() &&
              sheetDate.format("YYYY-MM-DD") === today &&
              row.Email
            );
          });

          console.log("Today Users:", todayUsers);

          // Delay Function


let sent = 0;

for (const user of todayUsers) {

  // YES / NO Links
  const yesLink =
    `${BASE_URL}/response?email=${encodeURIComponent(user.Email)}&reply=yes`;

  const noLink =
    `${BASE_URL}/response?email=${encodeURIComponent(user.Email)}&reply=no`;

  // Email Open Tracking
  const trackingPixel =
    `${BASE_URL}/track-open?email=${encodeURIComponent(user.Email)}`;

  // Read HTML Template
  let emailTemplate = fs.readFileSync(
    templatePath,
    "utf8"
  );

  // Replace Dynamic Variables
  emailTemplate = emailTemplate
    .replaceAll("{name}", user.Name || "")
    .replaceAll("{company}", user.Company || "")
    .replaceAll("{yesLink}", yesLink)
    .replaceAll("{noLink}", noLink)
    .replaceAll("{trackingPixel}", trackingPixel);

  // Send Email
  await transporter.sendMail({

    from: {
      address: process.env.EMAIL_USER
    },

    to: user.Email,

    subject:
      `Why is ${user.Name || "someone"} booking flight at 1 am??`,

    html: emailTemplate
  });

  console.log(`✅ Email Sent -> ${user.Email}`);

  sent++;

  // Random Delay Between 30-45 Seconds
  const randomDelay =
    Math.floor(Math.random() * 15000) + 30000;

  console.log(
    `⏳ Waiting ${Math.floor(randomDelay / 1000)} sec...`
  );

  await delay(randomDelay);
}

return res.json({
  success: true,
  totalUsers: todayUsers.length,
  emailsSent: sent
});
        } catch (error) {
          console.log(error);

          return res.status(500).json({
            success: false,
            error: error.message,
          });
        }
      });
  } catch (error) {
    console.log(error);

    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

app.get("/track-open", async (req, res) => {
  try {

    const email = req.query.email;

    if (!email) {
      return res.end();
    }

    console.log("Email Opened:", email);

    // Read Sheet
    const readData = await sheets.spreadsheets.values.get({
      spreadsheetId: "1fBHMMn2UhRa14awt9WJXSS_H8eM3ewD1exY6ashTRDo",
      range: "Sheet1!A:I",
    });

    const rows = readData.data.values;

    let rowIndex = -1;

    rows.forEach((row, index) => {

      const sheetEmail = row[2];

      if (
        sheetEmail &&
        sheetEmail.toLowerCase().trim() ===
        email.toLowerCase().trim()
      ) {
        rowIndex = index + 1;
      }
    });

    if (rowIndex !== -1) {

      // Update READ status
      await sheets.spreadsheets.values.update({
        spreadsheetId: "1fBHMMn2UhRa14awt9WJXSS_H8eM3ewD1exY6ashTRDo",
        range: `Sheet1!I${rowIndex}`,
        valueInputOption: "RAW",
        requestBody: {
          values: [["READ"]],
        },
      });

      // Update Open Time
      await sheets.spreadsheets.values.update({
        spreadsheetId: "1fBHMMn2UhRa14awt9WJXSS_H8eM3ewD1exY6ashTRDo",
        range: `Sheet1!J${rowIndex}`,
        valueInputOption: "RAW",
        requestBody: {
          values: [[moment().format("YYYY-MM-DD HH:mm:ss")]],
        },
      });

      console.log("Read Status Updated");
    }

    // Invisible Pixel
    const pixel = Buffer.from(
      "R0lGODlhAQABAPAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==",
      "base64"
    );

    res.writeHead(200, {
      "Content-Type": "image/gif",
      "Content-Length": pixel.length,
    });

    res.end(pixel);

  } catch (error) {

    console.log(error);
    res.end();
  }
});

app.get("/response", async (req, res) => {
  try {
    const email = req.query.email;
    const reply = req.query.reply;

    if (!email || !reply) {
      return res.send("Invalid response link");
    }

    const readData = await sheets.spreadsheets.values.get({
      spreadsheetId: "1fBHMMn2UhRa14awt9WJXSS_H8eM3ewD1exY6ashTRDo",
      range: "Sheet1!A:H",
    });

    const rows = readData.data.values;

    let rowIndex = -1;

    rows.forEach((row, index) => {
      const sheetEmail = row[2];

      if (
        sheetEmail &&
        sheetEmail.toLowerCase().trim() === email.toLowerCase().trim()
      ) {
        rowIndex = index + 1;
      }
    });

    if (rowIndex === -1) {
      return res.send("User not found in sheet");
    }

    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `Sheet1!G${rowIndex}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [[reply]],
      },
    });

    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `Sheet1!H${rowIndex}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [[moment().format("YYYY-MM-DD HH:mm:ss")]],
      },
    });

    return res.send(`
      <h2>Thank You!</h2>
      <p>Your response has been recorded.</p>
      <h3>${reply.toUpperCase()}</h3>
    `);
  } catch (error) {
    console.log(error);
    return res.send("Error updating response");
  }
});

app.listen(PORT, () => {
  console.log(`Email API running on http://localhost:${PORT}`);
});