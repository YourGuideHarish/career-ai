const SHEET_CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vROmN0beh5YCCEEywnT0x469m9IIdemfJumu2QSuFmyehA6fF0_B7PBd01Tj0dIxO1crNKwrWY7BHqS/pub?output=csv";

function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      row.push(field);
      field = "";
    } else if (char === "\n" && !quoted) {
      row.push(field);

      if (row.some(value => value.trim() !== "")) {
        rows.push(row);
      }

      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }

  row.push(field);

  if (row.some(value => value.trim() !== "")) {
    rows.push(row);
  }

  return rows;
}

function createSlug(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, "-");
}

export async function getPaymentConfig(toolId) {
  const response = await fetch(SHEET_CSV_URL);

  if (!response.ok) {
    throw new Error("Unable to load payment configuration");
  }

  const csv = await response.text();
  const rows = parseCSV(csv);

  if (rows.length < 2) {
    throw new Error("Payment configuration sheet is empty");
  }

  const headers = rows[0].map(header =>
    header.trim().replace(/^\uFEFF/, "").toLowerCase()
  );

  const titleIndex = headers.indexOf("title");

  if (titleIndex === -1) {
    throw new Error("The sheet is missing its title column");
  }

  const matchingRow = rows.slice(1).find(row =>
    createSlug(row[titleIndex]) === toolId
  );

  if (!matchingRow) {
    throw new Error("Tool not found in payment configuration");
  }

  const data = {};

  headers.forEach((header, index) => {
    data[header] = (matchingRow[index] || "").trim();
  });

  const amountRupees = Number(data.payment_amount || 0);
  const accessDurationDays = Number(
    data.access_duration_days || 0
  );

  return {
    toolId,
    toolName: data.title,
    paymentRequired:
      data.payment_required.toLowerCase() === "true",
    amountPaise: Math.round(amountRupees * 100),
    currency: "INR",
    accessDurationDays
  };
}