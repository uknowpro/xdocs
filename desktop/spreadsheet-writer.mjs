import ExcelJS from "exceljs";
import { validateWorkbook } from "../shared/tabular.mjs";

export async function writeSpreadsheet(source) {
  const { sheets } = validateWorkbook(source);
  const workbook = new ExcelJS.Workbook();
  const names = new Set();
  for (const sheet of sheets) {
    const label = sheet.name.replace(/[:\\/?*\[\]]/g, "-").replace(/^'+|'+$/g, "").trim() || "Sheet";
    let name = label.slice(0, 31);
    for (let index = 2; names.has(name.toLowerCase()); index++) {
      const suffix = " (" + index + ")";
      name = label.slice(0, 31 - suffix.length) + suffix;
    }
    names.add(name.toLowerCase());
    const target = workbook.addWorksheet(name, sheet.firstRowHeader ? { views: [{ state: "frozen", ySplit: 1 }] } : {});
    for (const row of sheet.rows) target.addRow(row.length ? row : [""]);
    if (sheet.firstRowHeader) target.getRow(1).font = { bold: true };
  }
  return workbook.xlsx.writeBuffer();
}
