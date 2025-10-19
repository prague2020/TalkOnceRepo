import { UserAvatar } from "./UserAvatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DollarSign, MessageCircle, X } from "lucide-react";
import type { User } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { useState } from "react";
import { PaymentModal } from "./PaymentModal";

interface UserProfilePanelProps {
  user: User;
  onClose: () => void;
  onSendMessage: () => void;
}

export function UserProfilePanel({ user, onClose, onSendMessage }: UserProfilePanelProps) {
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);

  return (
    <div className="w-80 border-l bg-background flex flex-col" data-testid="user-profile-panel">
      <div className="p-4 border-b flex items-center justify-between">
        <h2 className="font-semibold">Profile</h2>
        <Button variant="ghost" size="icon" onClick={onClose} data-testid="button-close-profile">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <UserAvatar
            displayName={user.displayName}
            avatarColor={user.avatarColor}
            size="lg"
            isOnline={user.isOnline}
          />
          <div>
            <h3 className="font-semibold text-lg" data-testid="text-profile-username">{user.displayName}</h3>
            <p className="text-sm text-muted-foreground">
              {user.isOnline ? (
                <span className="text-status-online">Online</span>
              ) : (
                `Last seen ${formatDistanceToNow(new Date(user.lastSeen!), { addSuffix: true })}`
              )}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Button
            onClick={onSendMessage}
            className="flex items-center gap-2"
            data-testid="button-send-message-profile"
          >
            <MessageCircle className="h-4 w-4" />
            Message
          </Button>
          <Button
            onClick={() => setPaymentModalOpen(true)}
            variant="default"
            className="flex items-center gap-2 bg-chart-2 hover:bg-chart-2"
            style={{ backgroundColor: 'hsl(168 76% 42%)', color: 'white' }}
            data-testid="button-send-money"
          >
            <DollarSign className="h-4 w-4" />
            Send Money
          </Button>
        </div>

        <Card className="p-4 space-y-3">
          <div>
            <h4 className="text-sm font-medium text-muted-foreground mb-1">User ID</h4>
            <p className="text-sm font-mono" data-testid="text-user-id">{user.id}</p>
          </div>
          <div>
            <h4 className="text-sm font-medium text-muted-foreground mb-1">Member Since</h4>
            <p className="text-sm">
              {user.createdAt ? formatDistanceToNow(new Date(user.createdAt), { addSuffix: true }) : 'Recently'}
            </p>
          </div>
        </Card>
      </div>

      <PaymentModal
        open={paymentModalOpen}
        onOpenChange={setPaymentModalOpen}
        recipientUser={user}
      />
    </div>
  );
}
