import { extname } from "node:path";
import { PDFParse } from "pdf-parse";
import * as XLSX from "xlsx";

export async function extractText(
  filename: string,
  buffer: Buffer,
): Promise<string> {
  const extension = extname(filename).toLowerCase();

  if (extension === ".pdf") {
    const parser = new PDFParse({ data: buffer });

    try {
      const result = await parser.getText();
      return result.text.trim();
    } finally {
      await parser.destroy();
    }
  }

  if (extension === ".csv" || extension === ".xlsx") {
    const workbook = XLSX.read(buffer, { type: "buffer" });

    return workbook.SheetNames.map((sheetName) =>
      XLSX.utils.sheet_to_csv(workbook.Sheets[sheetName]),
    )
      .filter((text) => text.trim().length > 0)
      .join("\n");
  }

  throw new Error(`Unsupported file type: ${extension}`);
}
