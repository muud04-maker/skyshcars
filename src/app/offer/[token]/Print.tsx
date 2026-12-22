"use client";
export default function Print() {
  return (
    <button
      className="noPrint"
      style={{ margin: "16px 16px 16px 0" }}
      onClick={() => window.print()}
    >
      Print / Save PDF
    </button>
  );
}
