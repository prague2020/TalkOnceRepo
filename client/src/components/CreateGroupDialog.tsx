import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { UserAvatar } from "@/components/UserAvatar";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { User } from "@shared/schema";
import { Users, DollarSign, Volume2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Switch } from "@/components/ui/switch";

interface CreateGroupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUserId: string;
}

export function CreateGroupDialog({ open, onOpenChange, currentUserId }: CreateGroupDialogProps) {
  const [groupName, setGroupName] = useState("");
  const [selectedFriends, setSelectedFriends] = useState<string[]>([]);
  const [isChannelMode, setIsChannelMode] = useState(false);
  const [joinFee, setJoinFee] = useState("0");
  const { toast } = useToast();

  const { data: friends = [] } = useQuery<User[]>({
    queryKey: ["/api/friends"],
    enabled: open,
  });

  const createGroupMutation = useMutation({
    mutationFn: async (data: { 
      name: string; 
      memberIds: string[];
      isChannelMode?: boolean;
      joinFee?: string;
    }) => {
      const response = await apiRequest("POST", "/api/groups", data);
      return response;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      toast({
        title: "Group Created",
        description: `${groupName} has been created successfully`,
      });
      setGroupName("");
      setSelectedFriends([]);
      setIsChannelMode(false);
      setJoinFee("0");
      onOpenChange(false);
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create group",
        variant: "destructive",
      });
    },
  });

  const toggleFriend = (friendId: string) => {
    setSelectedFriends((prev) =>
      prev.includes(friendId)
        ? prev.filter((id) => id !== friendId)
        : [...prev, friendId]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) {
      toast({
        title: "Error",
        description: "Please enter a group name",
        variant: "destructive",
      });
      return;
    }
    if (selectedFriends.length === 0) {
      toast({
        title: "Error",
        description: "Please select at least one friend",
        variant: "destructive",
      });
      return;
    }

    const feeValue = parseFloat(joinFee);
    if (isNaN(feeValue) || feeValue < 0) {
      toast({
        title: "Error",
        description: "Join fee must be a valid positive number",
        variant: "destructive",
      });
      return;
    }

    createGroupMutation.mutate({
      name: groupName.trim(),
      memberIds: [currentUserId, ...selectedFriends],
      isChannelMode,
      joinFee: feeValue.toFixed(2),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-create-group">
        <DialogHeader>
          <DialogTitle>Create New Group</DialogTitle>
          <DialogDescription>
            Create a group chat with your friends
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="group-name">Group Name</Label>
            <Input
              id="group-name"
              data-testid="input-group-name"
              placeholder="Enter group name"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              maxLength={50}
            />
          </div>

          <div className="space-y-4 p-4 rounded-lg border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-muted-foreground" />
                <div>
                  <Label htmlFor="channel-mode" className="cursor-pointer">
                    Channel Mode
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Only admins can post messages
                  </p>
                </div>
              </div>
              <Switch
                id="channel-mode"
                checked={isChannelMode}
                onCheckedChange={setIsChannelMode}
                data-testid="switch-channel-mode"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <DollarSign className="h-4 w-4 text-muted-foreground" />
                <Label htmlFor="join-fee">Join Fee (QP)</Label>
              </div>
              <Input
                id="join-fee"
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={joinFee}
                onChange={(e) => setJoinFee(e.target.value)}
                data-testid="input-join-fee"
              />
              <p className="text-xs text-muted-foreground">
                Amount users must pay to join (0 for free)
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Select Friends</Label>
            <ScrollArea className="h-64 rounded-md border p-4 bg-background">
              {friends.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                  <Users className="h-12 w-12 mb-2" />
                  <p>No friends available</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {friends.map((friend) => (
                    <label
                      key={friend.id}
                      htmlFor={`friend-${friend.id}`}
                      className="flex items-center space-x-3 p-2 rounded-md hover-elevate active-elevate-2 cursor-pointer"
                      data-testid={`friend-item-${friend.id}`}
                    >
                      <Checkbox
                        id={`friend-${friend.id}`}
                        checked={selectedFriends.includes(friend.id)}
                        onCheckedChange={() => toggleFriend(friend.id)}
                        data-testid={`checkbox-friend-${friend.id}`}
                      />
                      <UserAvatar
                        displayName={friend.displayName}
                        avatarColor={friend.avatarColor}
                        size="sm"
                      />
                      <span className="flex-1 text-foreground">{friend.displayName}</span>
                    </label>
                  ))}
                </div>
              )}
            </ScrollArea>
          </div>
          <div className="flex justify-end space-x-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              data-testid="button-cancel"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={createGroupMutation.isPending}
              data-testid="button-create-group"
            >
              {createGroupMutation.isPending ? "Creating..." : "Create Group"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
