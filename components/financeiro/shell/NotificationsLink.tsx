"use client";

import { Bell } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { PendingPulse } from "./FinanceNav";
import { markSeen, NOTIFICATIONS_HREF, unreadLabel, unreadShown, useUnread } from "./unread";

/** Fica na tela de notificações: abrir é o que marca como visto. */
export function MarkSeen() {
  useEffect(() => {
    markSeen();
  }, []);
  return null;
}

/** Item do menu lateral. */
export function NotificationsSidebarLink() {
  const unread = useUnread();
  const isActive = usePathname().startsWith(NOTIFICATIONS_HREF);
  return (
    <Link
      href={NOTIFICATIONS_HREF}
      aria-label={unreadLabel(unread)}
      aria-current={isActive ? "page" : undefined}
      className={`mt-0.5 flex h-9 items-center gap-3 rounded-lg px-2.5 text-[14.5px] font-medium transition-colors pointer-coarse:h-11 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
        isActive ? "bg-track text-ink" : "text-muted hover:bg-track/60 hover:text-ink"
      }`}
    >
      <PendingPulse>
        <Bell size={18} weight={isActive ? "fill" : "regular"} aria-hidden="true" />
      </PendingPulse>
      Notificações
      {unread > 0 && (
        <span className="ml-auto min-w-5 rounded-md bg-brand px-1.5 text-center text-[12px] font-medium leading-5 tabular-nums text-white">
          {unreadShown(unread)}
        </span>
      )}
    </Link>
  );
}
