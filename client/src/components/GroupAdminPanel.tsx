import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/UserAvatar";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Shield, Ban, Volume2, VolumeX, UserMinus, Crown } from "lucide-react";
import type { User, GroupMember, Group } from "@shared/schema";

interface GroupAdminPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  currentUserId: string;
  isCurrentUserAdmin: boolean;
}

interface GroupMemberWithUser extends User {
  nftImageUrl?: string | null;
  memberData?: {
    isAdmin: boolean;
    isMuted: boolean;
    isBanned: boolean;
  };
}

export function GroupAdminPanel({ 
  open, 
  onOpenChange, 
  groupId, 
  currentUserId,
  isCurrentUserAdmin 
}: GroupAdminPanelProps) {
  const { toast } = useToast();

  const { data: group } = useQuery<Group>({
    queryKey: ["/api/groups", groupId],
    enabled: open,
  });

  const { data: members = [] } = useQuery<GroupMemberWithUser[]>({
    queryKey: ["/api/groups", groupId, "members"],
    enabled: open,
  });

  const banMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await fetch(`/api/groups/${groupId}/admin/ban`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": currentUserId,
        },
        body: JSON.stringify({ userId }),
      });
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/groups", groupId, "members"] });
      toast({ title: "User banned" });
    },
    onError: (error: any) => {
      toast({ 
        title: "Failed to ban user", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const muteMutation = useMutation({
    mutationFn: async ({ userId, isMuted }: { userId: string; isMuted: boolean }) => {
      const response = await fetch(`/api/groups/${groupId}/admin/mute`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": currentUserId,
        },
        body: JSON.stringify({ userId, isMuted }),
      });
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/groups", groupId, "members"] });
      toast({ title: "Member status updated" });
    },
    onError: (error: any) => {
      toast({ 
        title: "Failed to update member", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const adminMutation = useMutation({
    mutationFn: async ({ userId, isAdmin }: { userId: string; isAdmin: boolean }) => {
      const response = await fetch(`/api/groups/${groupId}/admin/assign`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": currentUserId,
        },
        body: JSON.stringify({ userId, isAdmin }),
      });
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/groups", groupId, "members"] });
      toast({ title: "Admin status updated" });
    },
    onError: (error: any) => {
      toast({ 
        title: "Failed to update admin", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  const kickMutation = useMutation({
    mutationFn: async (userId: string) => {
      const response = await fetch(`/api/groups/${groupId}/admin/kick`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-id": currentUserId,
        },
        body: JSON.stringify({ userId }),
      });
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/groups", groupId, "members"] });
      toast({ title: "User kicked from group" });
    },
    onError: (error: any) => {
      toast({ 
        title: "Failed to kick user", 
        description: error.message,
        variant: "destructive" 
      });
    },
  });

  if (!isCurrentUserAdmin) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5" />
            Group Admin Panel
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium">
              Members ({members.length})
            </h3>
            {group?.isChannelMode && (
              <Badge variant="secondary">
                <Volume2 className="h-3 w-3 mr-1" />
                Channel Mode
              </Badge>
            )}
          </div>

          <ScrollArea className="h-[400px] pr-4">
            <div className="space-y-2">
              {members.map((member) => {
                const isAdmin = member.memberData?.isAdmin || false;
                const isMuted = member.memberData?.isMuted || false;
                const isBanned = member.memberData?.isBanned || false;
                const isCurrentUser = member.id === currentUserId;

                return (
                  <div
                    key={member.id}
                    className="flex items-center justify-between p-3 rounded-lg border hover-elevate"
                    data-testid={`member-${member.id}`}
                  >
                    <div className="flex items-center gap-3">
                      <UserAvatar
                        displayName={member.displayName}
                        avatarColor={member.avatarColor}
                        nftImageUrl={member.nftImageUrl}
                        size="md"
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">
                            {member.displayName}
                          </span>
                          {isAdmin && (
                            <Badge variant="secondary" className="text-xs">
                              <Crown className="h-3 w-3 mr-1" />
                              Admin
                            </Badge>
                          )}
                          {isMuted && (
                            <Badge variant="secondary" className="text-xs">
                              <VolumeX className="h-3 w-3 mr-1" />
                              Muted
                            </Badge>
                          )}
                          {isBanned && (
                            <Badge variant="destructive" className="text-xs">
                              <Ban className="h-3 w-3 mr-1" />
                              Banned
                            </Badge>
                          )}
                        </div>
                        {member.email && (
                          <span className="text-xs text-muted-foreground">
                            {member.email}
                          </span>
                        )}
                      </div>
                    </div>

                    {!isCurrentUser && (
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => muteMutation.mutate({ 
                            userId: member.id, 
                            isMuted: !isMuted 
                          })}
                          disabled={isBanned}
                          data-testid={`button-mute-${member.id}`}
                        >
                          {isMuted ? (
                            <>
                              <Volume2 className="h-4 w-4 mr-1" />
                              Unmute
                            </>
                          ) : (
                            <>
                              <VolumeX className="h-4 w-4 mr-1" />
                              Mute
                            </>
                          )}
                        </Button>

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => adminMutation.mutate({ 
                            userId: member.id, 
                            isAdmin: !isAdmin 
                          })}
                          disabled={isBanned}
                          data-testid={`button-admin-${member.id}`}
                        >
                          {isAdmin ? (
                            <>
                              <Shield className="h-4 w-4 mr-1" />
                              Demote
                            </>
                          ) : (
                            <>
                              <Crown className="h-4 w-4 mr-1" />
                              Promote
                            </>
                          )}
                        </Button>

                        {!isBanned && (
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => banMutation.mutate(member.id)}
                            data-testid={`button-ban-${member.id}`}
                          >
                            <Ban className="h-4 w-4 mr-1" />
                            Ban
                          </Button>
                        )}

                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => kickMutation.mutate(member.id)}
                          data-testid={`button-kick-${member.id}`}
                        >
                          <UserMinus className="h-4 w-4 mr-1" />
                          Kick
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  );
}
