import type { ReactNode } from "react";
import { InternalShell } from "@/components/financeiro/shell/InternalShell";

export default function Layout({ children }: { children: ReactNode }) {
  return <InternalShell>{children}</InternalShell>;
}
