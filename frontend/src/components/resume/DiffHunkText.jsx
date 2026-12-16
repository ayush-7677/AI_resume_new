import * as React from "react";
import { cn } from "@/lib/utils";

export default function DiffHunkText({ hunks, side = "inline" }) {
  const visible =
    side === "left"
      ? hunks.filter((hunk) => !hunk.added)
      : side === "right"
        ? hunks.filter((hunk) => !hunk.removed)
        : hunks;

  return (
    <div className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-6">
      {visible.map((hunk, index) => (
        <span
          key={index}
          className={cn(
            hunk.added && "rounded bg-success/15 text-success",
            hunk.removed && "rounded bg-destructive/15 text-destructive line-through decoration-destructive/50",
          )}
        >
          {hunk.value}
        </span>
      ))}
    </div>
  );
}
