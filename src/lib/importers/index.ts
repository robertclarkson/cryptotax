import { parse } from "csv-parse/sync";
import { parseCoinCorner } from "./coincorner";
import { parseEasyCrypto } from "./easycrypto";
import { parseKraken } from "./kraken";
import { parseStacked } from "./stacked";
import { parseWirex } from "./wirex";
import { parseXapo } from "./xapo";
import type { ParseResult } from "./types";

// "binance" comes from the API sync, not CSV upload
export type ImportSource = "easycrypto" | "kraken" | "stacked" | "xapo" | "wirex" | "coincorner" | "binance";

export const IMPORT_SOURCES: { value: ImportSource; label: string }[] = [
  { value: "easycrypto", label: "EasyCrypto (order history)" },
  { value: "kraken", label: "Kraken (trades.csv)" },
  { value: "stacked", label: "Stacked (transactions)" },
  { value: "xapo", label: "XAPO (BTC account statement)" },
  { value: "wirex", label: "Wirex (annual statement)" },
  { value: "coincorner", label: "CoinCorner (transactions export)" },
];

const IMPORT_SOURCE_SET = new Set<string>(IMPORT_SOURCES.map((s) => s.value));

/** Type guard for a valid CSV import source. */
export function isImportSource(value: unknown): value is ImportSource {
  return typeof value === "string" && IMPORT_SOURCE_SET.has(value);
}

/** Decode an uploaded CSV, sniffing UTF-16 BOMs (Wirex exports are UTF-16). */
export function decodeCsv(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(buffer);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(buffer);
  }
  // Heuristic: many NUL bytes early on means BOM-less UTF-16LE
  const probe = bytes.slice(0, Math.min(256, bytes.length));
  const nulls = probe.filter((b) => b === 0).length;
  if (nulls > probe.length / 4) {
    return new TextDecoder("utf-16le").decode(buffer);
  }
  return new TextDecoder("utf-8").decode(buffer);
}

/** Sniff which exchange a CSV came from by its header row. */
export function detectSource(content: string): ImportSource | null {
  const firstLine = content.slice(0, 2000).split(/\r?\n/)[0] ?? "";
  if (firstLine.includes(";")) {
    const lower = new Set(firstLine.split(";").map((h) => h.trim().toLowerCase()));
    if (lower.has("completed date") && lower.has("account currency")) return "wirex";
    return null;
  }
  try {
    const [headers]: string[][] = parse(content, { to_line: 1, bom: true, relax_column_count: true });
    const lower = new Set(headers.map((h) => h.trim().toLowerCase()));
    if (lower.has("pair") && lower.has("vol")) return "kraken";
    if (lower.has("action taken") && lower.has("btc spot/fx")) return "xapo";
    if (lower.has("sent currency") && lower.has("received currency")) return "stacked";
    if (lower.has("from symbol") && lower.has("to symbol")) return "easycrypto";
    if (lower.has("gross currency") && lower.has("net currency") && lower.has("detail")) return "coincorner";
    return null;
  } catch {
    return null;
  }
}

export function parseCsv(source: ImportSource, content: string): ParseResult {
  switch (source) {
    case "kraken":
      return parseKraken(content);
    case "easycrypto":
      return parseEasyCrypto(content);
    case "stacked":
      return parseStacked(content);
    case "xapo":
      return parseXapo(content);
    case "wirex":
      return parseWirex(content);
    case "coincorner":
      return parseCoinCorner(content);
    default:
      throw new Error(`${source} is not a CSV import source`);
  }
}
