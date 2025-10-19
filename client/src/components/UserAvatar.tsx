import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

interface UserAvatarProps {
  displayName: string;
  avatarColor: string;
  size?: "sm" | "md" | "lg";
  isOnline?: boolean;
  className?: string;
}

export function UserAvatar({ displayName, avatarColor, size = "md", isOnline, className }: UserAvatarProps) {
  const initials = displayName
    .split('_')
    .map(word => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const sizeClasses = {
    sm: "h-10 w-10 text-sm",
    md: "h-12 w-12 text-base",
    lg: "h-24 w-24 text-2xl",
  };

  const dotSizes = {
    sm: "h-2.5 w-2.5",
    md: "h-3 w-3",
    lg: "h-4 w-4",
  };

  return (
    <div className="relative">
      <Avatar className={cn(sizeClasses[size], className)}>
        <AvatarFallback 
          style={{ backgroundColor: `hsl(${avatarColor})` }}
          className="text-white font-semibold"
        >
          {initials}
        </AvatarFallback>
      </Avatar>
      {isOnline !== undefined && (
        <div className={cn(
          "absolute bottom-0 right-0 rounded-full ring-2 ring-background",
          dotSizes[size],
          isOnline ? "bg-status-online" : "bg-status-offline"
        )} />
      )}
    </div>
  );
}
