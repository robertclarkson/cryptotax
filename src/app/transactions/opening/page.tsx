import OpeningPositionForm from "@/components/OpeningPositionForm";

export const metadata = { title: "Starting Position" };

export default function OpeningPositionPage() {
  return (
    <div>
      <h1 className="text-2xl font-semibold mb-2">Starting Position</h1>
      <p className="mb-6 max-w-lg text-sm text-zinc-400">
        Holdings you already had before your imported trade history begins (e.g. coins bought before
        2019). This seeds the weighted-average-cost pool so later sells have the right cost basis and
        oversell warnings go away. Add one entry per coin.
      </p>
      <OpeningPositionForm />
    </div>
  );
}
