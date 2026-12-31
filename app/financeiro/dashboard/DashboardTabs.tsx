import { SegmentedLinks } from "@/components/financeiro/ui";

export function DashboardTabs({ active }: { active: "faturamento" | "saude" }) {
  return (
    <SegmentedLinks
      label="Visões do dashboard"
      options={[
        { href: "/financeiro/dashboard", label: "Faturamento", active: active === "faturamento" },
        { href: "/financeiro/dashboard/saude", label: "Saúde do negócio", active: active === "saude" },
      ]}
    />
  );
}
