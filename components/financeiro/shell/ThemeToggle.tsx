"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "@phosphor-icons/react";
import { Segmented } from "@/components/financeiro/Segmented";

export type Theme = "light" | "dark" | "auto";

const themeRoot = () => document.querySelector<HTMLElement>(".fin-app");

function applyTheme(theme: Theme) {
  const root = themeRoot();
  if (root) root.dataset.theme = theme;
  document.cookie = `fin_theme=${theme}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * Alterna claro/escuro. O tema efetivo pode vir do cookie ou do sistema
 * ("auto"), então a conta é feita em cima do que está valendo agora:
 * `data-theme` no .fin-app + preferência do aparelho. O novo valor é gravado no
 * cookie (lido pelo layout no servidor, sem piscar na próxima abertura) e
 * aplicado na hora no DOM.
 *
 * Os dois ícones ficam no HTML e o CSS mostra um só (.fin-when-*), pra não
 * haver diferença entre servidor e cliente na hidratação.
 */
export function ThemeToggle() {
  function toggle() {
    const root = themeRoot();
    if (!root) return;
    const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const current = root.dataset.theme;
    const isDark = current === "dark" || (current !== "light" && systemDark);
    applyTheme(isDark ? "light" : "dark");
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Alternar tema claro e escuro"
      className="flex h-10 w-10 items-center justify-center rounded-full bg-card text-muted shadow-card transition-colors hover:text-ink active:bg-neutral-bg lg:h-8 lg:w-8 lg:rounded-lg lg:bg-transparent lg:shadow-none lg:hover:bg-track/60"
    >
      <Moon size={20} aria-hidden="true" className="fin-when-light" />
      <Sun size={20} aria-hidden="true" className="fin-when-dark" />
    </button>
  );
}

function watchTheme(onChange: () => void) {
  const root = themeRoot();
  if (!root) return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(root, { attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

/** As três opções de tema. Acompanha o botão de sol e lua do menu. */
export function ThemePicker({ initial }: { initial: Theme }) {
  const theme = useSyncExternalStore(
    watchTheme,
    () => (themeRoot()?.dataset.theme as Theme | undefined) ?? initial,
    () => initial
  );
  return (
    <Segmented<Theme>
      legend="Tema"
      name="tema"
      options={[
        ["light", "Claro"],
        ["dark", "Escuro"],
        ["auto", "Igual ao aparelho"],
      ]}
      value={theme}
      onChange={applyTheme}
    />
  );
}
