import type { Metadata } from "next";

import SellingDesk from "./SellingDesk";

export const metadata: Metadata = { title: "Selling Strategy" };

export default function StrategiesPage() {
  return <SellingDesk />;
}
