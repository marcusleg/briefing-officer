"use client";

// PROTOTYPE for #949, throwaway. Variants of where feeds are managed, on
// the real feed and category pages and in the real sidebar, switchable via
// ?variant= (kept in a cookie, because the sidebar's links drop the param):
// - now: today's layout, to compare against
// - menu: View and Dismiss stay, the rest goes into a "…" menu
// - tabs: views as tabs, "…" beside the title, a "+" menu in the sidebar
// - manage: reading actions only, everything else on a Manage Feeds page
// - manage-icons: the same, with Edit and Delete as icons on each row of the
//   Manage Feeds page instead of "…" menus
// - manage-icons-top: the same, with the sidebar's Manage Feeds link above the
//   feed list instead of below it. Chosen.
// The switcher cycles through `now` and the manage variants; `menu` and `tabs`
// lost and open only by URL.
// Refresh, Dismiss and Delete only show a toast. Adding, editing and importing
// use the app's own dialogs and change the database.

import PrototypeSwitcher from "@/components/prototype-switcher";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";

const variants = [
  { key: "now", name: "today" },
  { key: "manage", name: "… menus" },
  { key: "manage-icons", name: "link below" },
  { key: "manage-icons-top", name: "link above" },
];

const lostVariants = ["menu", "tabs"];

const VariantContext = createContext("now");

export const useVariant = () => useContext(VariantContext);

export const VariantProvider = ({
  initial,
  children,
}: {
  initial: string;
  children: React.ReactNode;
}) => {
  const pathname = usePathname();
  const param = useSearchParams().get("variant");
  const [stored, setStored] = useState(initial);
  if (param && param !== stored) {
    setStored(param);
  }
  const requested = param ?? stored;
  const current =
    variants.some(({ key }) => key === requested) ||
    lostVariants.includes(requested)
      ? requested
      : "now";

  useEffect(() => {
    document.cookie = `feed-management-variant=${current}; path=/`;
  }, [current]);

  return (
    <VariantContext.Provider value={current}>
      {children}
      {pathname.startsWith("/feed") && (
        <>
          <div className="h-14" />
          <PrototypeSwitcher variants={variants} current={current} />
        </>
      )}
    </VariantContext.Provider>
  );
};
