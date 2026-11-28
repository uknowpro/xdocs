import { parentPort, workerData } from "node:worker_threads";
import { readSpreadsheet } from "./spreadsheet-reader.mjs";
try {
  const result = workerData.workbook
    ? await (await import("./spreadsheet-writer.mjs")).writeSpreadsheet(workerData.workbook)
    : await readSpreadsheet(workerData.file, workerData.options);
  parentPort.postMessage({ result });
} catch (e) {
  parentPort.postMessage({ error: e.message });
}
