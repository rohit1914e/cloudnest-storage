"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { removeShareAction } from "../actions";

export function LeaveShare({ shareId, name }: { shareId: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      aria-label={`Remove ${name} from your list`}
      onClick={() =>
        start(async () => {
          const r = await removeShareAction(shareId);
          if (r.ok) {
            toast.success("Removed from your list.");
            router.refresh();
          } else toast.error(r.error);
        })
      }
    >
      Remove
    </Button>
  );
}
