import { useSyncExternalStore } from "react";
import core from "./locale/en-core.json";
import design from "./locale/en-design.json";
import documents from "./locale/en-document.json";
import panels from "./locale/en-panels.json";
import sheets from "./locale/en-sheets.json";
import xcode from "./locale/en-xcode.json";

export type AppLanguage = "ko" | "en";
const storageKey = "xdocs.language";
const english: Readonly<Record<string, string>> = { ...documents, ...panels, ...design, ...sheets, ...xcode, ...core };

function readLanguage(): AppLanguage {
  try {
    return localStorage.getItem(storageKey) === "en" ? "en" : "ko";
  } catch {
    return "ko";
  }
}

let language = readLanguage();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const getLanguage = () => language;

export function setLanguage(next: AppLanguage) {
  if (next === language) return;
  language = next;
  try { localStorage.setItem(storageKey, next); } catch { /* Keep the change for this run. */ }
  listeners.forEach(listener => listener());
}

export function useLanguage() {
  return useSyncExternalStore(subscribe, getLanguage);
}

export function translate(message: string, ...values: unknown[]): string {
  const localized = language === "en" && Object.hasOwn(english, message) ? english[message] : message;
  return values.length ? localized.replace(/\{(\d+)\}/g, (slot, index) =>
    Number(index) < values.length ? String(values[Number(index)]) : slot) : localized;
}
