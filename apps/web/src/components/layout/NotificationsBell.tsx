import React, { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useListNotifications,
  useMarkNotificationRead,
  getListNotificationsQueryKey,
  type Notification,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Bell, CheckCheck } from "lucide-react";
import { formatDistanceToNow, parseISO } from "date-fns";

export function NotificationsBell() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data: notifications } = useListNotifications(
    { limit: 25 },
    {
      query: {
        // Refresh on open and once a minute to keep the badge live without
        // hammering the API.
        refetchInterval: 60_000,
        staleTime: 30_000,
        queryKey: getListNotificationsQueryKey({ limit: 25 }),
      },
    },
  );
  const markRead = useMarkNotificationRead();

  const unread = useMemo(
    () => (notifications ?? []).filter((n) => !n.readAt),
    [notifications],
  );

  const invalidate = () =>
    qc.invalidateQueries({ queryKey: getListNotificationsQueryKey({ limit: 25 }) });

  const handleMarkOne = (n: Notification) => {
    if (n.readAt) return;
    markRead.mutate({ id: n.id }, { onSuccess: () => invalidate() });
  };

  const handleMarkAll = () => {
    let pending = 0;
    for (const n of unread) {
      pending += 1;
      markRead.mutate(
        { id: n.id },
        {
          onSettled: () => {
            pending -= 1;
            if (pending === 0) invalidate();
          },
        },
      );
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label="Notifications"
        >
          <Bell className="h-5 w-5" />
          {unread.length > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-mono font-bold flex items-center justify-center">
              {unread.length > 9 ? "9+" : unread.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] p-0">
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <span className="text-sm font-semibold">Notifications</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleMarkAll}
            disabled={unread.length === 0 || markRead.isPending}
            className="h-7 text-xs"
          >
            <CheckCheck className="h-3.5 w-3.5 mr-1" /> Mark all read
          </Button>
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {(notifications ?? []).length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted-foreground">
              You're all caught up.
            </div>
          ) : (
            <ul className="divide-y">
              {(notifications ?? []).map((n) => (
                <li
                  key={n.id}
                  className={`px-4 py-3 cursor-pointer hover:bg-muted/40 transition-colors ${
                    !n.readAt ? "bg-primary/5" : ""
                  }`}
                  onClick={() => handleMarkOne(n)}
                >
                  <div className="flex items-start gap-2">
                    {!n.readAt && (
                      <span className="mt-1.5 h-2 w-2 rounded-full bg-primary shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{n.title}</p>
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                        {n.message}
                      </p>
                      <p className="text-[10px] text-muted-foreground mt-1 font-mono">
                        {formatDistanceToNow(parseISO(n.createdAt), {
                          addSuffix: true,
                        })}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
