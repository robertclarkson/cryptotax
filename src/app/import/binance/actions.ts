"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { nzLocalToUtc } from "@/lib/taxYear";
import { startBinanceSync, type BinanceSyncProgress } from "@/lib/binance/sync";

export interface BinanceSyncState {
  error?: string;
  progress?: BinanceSyncProgress;
}

const syncSchema = z.object({
  since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date"),
  assets: z.string().trim().optional(),
});

export async function syncBinance(_prev: BinanceSyncState, formData: FormData): Promise<BinanceSyncState> {
  const parsed = syncSchema.safeParse({
    since: formData.get("since"),
    assets: formData.get("assets") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues.map((i) => i.message).join("; ") };

  const assets = (parsed.data.assets ?? "")
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  try {
    const progress = startBinanceSync(nzLocalToUtc(`${parsed.data.since}T00:00`), assets.length ? assets : undefined);
    revalidatePath("/import/binance");
    return { progress: { ...progress } };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
