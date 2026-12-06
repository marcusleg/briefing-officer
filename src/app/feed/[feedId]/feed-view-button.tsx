"use client";

import { feedViewOptions } from "@/app/feed/[feedId]/feed-views";
import { EntryViewMenuItem } from "@/app/feed/card-stack-prototype/entry";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronDownIcon, Eye } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

const FeedViewButton = () => {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const searchParams = useSearchParams();

  const currentView = searchParams.get("show") || "unread";

  return (
    <DropdownMenu onOpenChange={setIsOpen} open={isOpen}>
      <DropdownMenuTrigger
        render={<Button className="cursor-pointer" variant="outline" />}
      >
        <Eye className="mr-2 size-4" />
        View
        {isOpen ? (
          <ChevronDownIcon className="ml-2 size-4 rotate-180 transition-transform" />
        ) : (
          <ChevronDownIcon className="ml-2 size-4 transition-transform" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={currentView}>
          <DropdownMenuLabel>Show articles</DropdownMenuLabel>
          {feedViewOptions.map(({ show, label }) => (
            <DropdownMenuRadioItem
              key={show}
              value={show}
              closeOnClick
              onClick={() => router.push(`?show=${show}`)}
            >
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <EntryViewMenuItem />
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default FeedViewButton;
