import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Check, X, UserPlus } from "lucide-react";
import type { User } from "@shared/schema";

interface FriendRequest {
  id: string;
  senderId: string;
  receiverId: string;
  status: string;
  createdAt: string;
  sender: User;
  receiver: User;
}

interface FriendsPanelProps {
  currentUserId: string;
  onSelectFriend: (friendId: string) => void;
}

const addFriendSchema = z.object({
  username: z.string().min(3, "Username must be at least 3 characters"),
});

export function FriendsPanel({ currentUserId, onSelectFriend }: FriendsPanelProps) {
  const { toast } = useToast();

  const { data: friends = [], isLoading: friendsLoading } = useQuery<User[]>({
    queryKey: ["/api/friends"],
    refetchInterval: 3000,
  });

  const { data: friendRequests = [], isLoading: requestsLoading } = useQuery<FriendRequest[]>({
    queryKey: ["/api/friend-requests"],
    refetchInterval: 3000,
  });

  const form = useForm<z.infer<typeof addFriendSchema>>({
    resolver: zodResolver(addFriendSchema),
    defaultValues: {
      username: "",
    },
  });

  const sendRequestMutation = useMutation({
    mutationFn: async (username: string) => {
      return await apiRequest("POST", "/api/friend-requests", { username });
    },
    onSuccess: () => {
      toast({
        title: "Friend request sent!",
        description: "Your request has been sent successfully",
      });
      form.reset();
      queryClient.invalidateQueries({ queryKey: ["/api/friend-requests"] });
    },
    onError: (error: any) => {
      toast({
        title: "Failed to send request",
        description: error.message || "Please try again",
        variant: "destructive",
      });
    },
  });

  const respondToRequestMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      return await apiRequest("PATCH", `/api/friend-requests/${id}`, { status });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/friend-requests"] });
      queryClient.invalidateQueries({ queryKey: ["/api/friends"] });
      toast({
        title: "Request updated",
        description: "Friend request has been updated",
      });
    },
  });

  const pendingReceived = friendRequests.filter(
    req => req.receiverId === currentUserId && req.status === "pending"
  );

  const pendingSent = friendRequests.filter(
    req => req.senderId === currentUserId && req.status === "pending"
  );

  const handleSubmit = (values: z.infer<typeof addFriendSchema>) => {
    sendRequestMutation.mutate(values.username);
  };

  return (
    <div className="flex flex-col h-full">
      <Tabs defaultValue="friends" className="flex-1 flex flex-col">
        <TabsList className="grid w-full grid-cols-2 mx-4 mt-2">
          <TabsTrigger value="friends" data-testid="tab-friends">
            Friends
            {friends.length > 0 && (
              <Badge variant="secondary" className="ml-2">{friends.length}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="requests" data-testid="tab-requests">
            Requests
            {pendingReceived.length > 0 && (
              <Badge variant="default" className="ml-2">{pendingReceived.length}</Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="friends" className="flex-1 mt-0">
          <div className="p-4 border-b">
            <form onSubmit={form.handleSubmit(handleSubmit)} className="flex gap-2">
              <Input
                placeholder="Add friend by username..."
                {...form.register("username")}
                data-testid="input-add-friend"
              />
              <Button
                type="submit"
                size="icon"
                disabled={sendRequestMutation.isPending}
                data-testid="button-send-friend-request"
              >
                <UserPlus className="h-4 w-4" />
              </Button>
            </form>
            {form.formState.errors.username && (
              <p className="text-sm text-destructive mt-1">
                {form.formState.errors.username.message}
              </p>
            )}
          </div>

          <ScrollArea className="flex-1">
            {friendsLoading ? (
              <div className="p-4 text-center text-muted-foreground">
                Loading friends...
              </div>
            ) : friends.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground">
                <p className="mb-2">No friends yet</p>
                <p className="text-sm">Add friends by username above</p>
              </div>
            ) : (
              <div className="p-2">
                {friends.map((friend) => (
                  <button
                    key={friend.id}
                    onClick={() => onSelectFriend(friend.id)}
                    className="w-full flex items-center gap-3 p-3 rounded-lg hover-elevate active-elevate-2"
                    data-testid={`friend-${friend.id}`}
                  >
                    <UserAvatar
                      displayName={friend.displayName}
                      avatarColor={friend.avatarColor}
                      size="md"
                      isOnline={friend.isOnline ?? false}
                    />
                    <div className="flex-1 text-left min-w-0">
                      <p className="font-medium truncate">{friend.displayName}</p>
                      <p className="text-xs text-muted-foreground">
                        {friend.isOnline ? "Online" : "Offline"}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </ScrollArea>
        </TabsContent>

        <TabsContent value="requests" className="flex-1 mt-0">
          <ScrollArea className="flex-1">
            {requestsLoading ? (
              <div className="p-4 text-center text-muted-foreground">
                Loading requests...
              </div>
            ) : (
              <div className="p-2">
                {pendingReceived.length > 0 && (
                  <div className="mb-4">
                    <h3 className="px-3 py-2 text-sm font-semibold text-muted-foreground">
                      Received
                    </h3>
                    {pendingReceived.map((request) => (
                      <div
                        key={request.id}
                        className="flex items-center gap-3 p-3 rounded-lg bg-secondary/50"
                        data-testid={`request-received-${request.id}`}
                      >
                        <UserAvatar
                          displayName={request.sender.displayName}
                          avatarColor={request.sender.avatarColor}
                          size="md"
                          isOnline={request.sender.isOnline ?? false}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-medium truncate">{request.sender.displayName}</p>
                          <p className="text-xs text-muted-foreground">Friend request</p>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            size="icon"
                            variant="default"
                            onClick={() =>
                              respondToRequestMutation.mutate({ id: request.id, status: "accepted" })
                            }
                            data-testid={`button-accept-${request.id}`}
                          >
                            <Check className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="outline"
                            onClick={() =>
                              respondToRequestMutation.mutate({ id: request.id, status: "declined" })
                            }
                            data-testid={`button-decline-${request.id}`}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {pendingSent.length > 0 && (
                  <div>
                    <h3 className="px-3 py-2 text-sm font-semibold text-muted-foreground">
                      Sent
                    </h3>
                    {pendingSent.map((request) => (
                      <div
                        key={request.id}
                        className="flex items-center gap-3 p-3 rounded-lg"
                        data-testid={`request-sent-${request.id}`}
                      >
                        <UserAvatar
                          displayName={request.receiver.displayName}
                          avatarColor={request.receiver.avatarColor}
                          size="md"
                          isOnline={request.receiver.isOnline ?? false}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-medium truncate">{request.receiver.displayName}</p>
                          <p className="text-xs text-muted-foreground">Pending...</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {pendingReceived.length === 0 && pendingSent.length === 0 && (
                  <div className="p-8 text-center text-muted-foreground">
                    <p>No pending requests</p>
                  </div>
                )}
              </div>
            )}
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </div>
  );
}
