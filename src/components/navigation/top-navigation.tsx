import { EntryTopBar } from "@/app/feed/card-stack-prototype/entry";
import ThemeModeToggle from "@/components/theme-mode-toggle";
import { SidebarTrigger } from "@/components/ui/sidebar";
import Link from "next/link";
import React, { Suspense } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../ui/breadcrumb";

interface Segment {
  name: string;
  href?: string;
}

interface TopNavigationProps {
  segments?: Segment[];
  page: string;
}

const TopNavigation = async ({ segments, page }: TopNavigationProps) => {
  return (
    <div className="flex w-full items-center gap-4 border-b-2">
      <SidebarTrigger />

      <Breadcrumb>
        <BreadcrumbList>
          {segments &&
            segments.map(({ name, href }) => (
              <React.Fragment key={name}>
                <BreadcrumbItem>
                  {href ? (
                    <BreadcrumbLink render={<Link href={href} />}>
                      {name}
                    </BreadcrumbLink>
                  ) : (
                    name
                  )}
                </BreadcrumbItem>
                <BreadcrumbSeparator />
              </React.Fragment>
            ))}
          <BreadcrumbPage>{page}</BreadcrumbPage>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="grow" />

      <Suspense fallback={null}>
        <EntryTopBar />
      </Suspense>
      <ThemeModeToggle />
    </div>
  );
};

export default TopNavigation;
