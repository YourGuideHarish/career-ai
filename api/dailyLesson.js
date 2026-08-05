export default async function handler(req, res) {

  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {

    const today = new Date().toISOString().split("T")[0];

    const sheetURL =
      "https://docs.google.com/spreadsheets/d/e/2PACX-1vROmN0beh5YCCEEywnT0x469m9IIdemfJumu2QSuFmyehA6fF0_B7PBd01Tj0dIxO1crNKwrWY7BHqS/pub?gid=1373726182&single=true&output=csv";

    const response = await fetch(sheetURL);

    const csv = await response.text();

    const rows = csv
      .trim()
      .split("\n")
      .map(r => r.split(","));

    const headers = rows[0];

    const data = rows.slice(1).map(row => {

      const obj = {};

      headers.forEach((h, i) => {

        obj[h.trim()] = row[i]?.trim() || "";

      });

      return obj;

    });

    console.log(data);

const todaysRow = data.find(row => {

    const sheetDate = row.Date.trim();

    return (
        sheetDate === today ||
        sheetDate === today.split("-").reverse().join("-")
    );

});

if (!todaysRow) {

 return res.status(404).json({
  success: false,
  today,
  rows: data
});

}

if (todaysRow.Title) {

  return res.status(200).json({

    success: true,

    source: "Google Sheet",

    lesson: todaysRow

  });

}

// Gemini generation starts here

return res.status(200).json({

  success: true,

  source: "Gemini",

  topic: todaysRow.Topic,

  category: todaysRow.Category

});

  }

  catch (error) {

    return res.status(500).json({

      success: false,

      error: error.message

    });

  }

}