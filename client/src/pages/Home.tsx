import { useState, useEffect, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChatArea } from "@/components/ChatArea";
import { UserProfilePanel } from "@/components/UserProfilePanel";
import { FriendsPanel } from "@/components/FriendsPanel";
import { ConversationList } from "@/components/ConversationList";
import { AuthModal } from "@/components/AuthModal";
import { CallModal } from "@/components/CallModal";
import { LivestreamModal } from "@/components/LivestreamModal";
import { GroupCallModal } from "@/components/GroupCallModal";
import { WalletPanel } from "@/components/WalletPanel";
import { ReportBugButton } from "@/components/ReportBugButton";
import { CreateGroupDialog } from "@/components/CreateGroupDialog";
import { PaymentModal } from "@/components/PaymentModal";
import { GroupAdminPanel } from "@/components/GroupAdminPanel";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/UserAvatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Menu, User as UserIcon, LogOut, Video, Phone, DollarSign, Wallet, Users, MessageSquare, UserCircle, Lock, Shield, Settings, X, Search, Radio, Ban, Flag } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { useLocation } from "wouter";
import { NetworkSettings } from "@/components/NetworkSettings";
import { getOrCreateAnonymousUser, clearAnonymousUser } from "@/lib/anonymousUser";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { ConversationWithUser, MessageWithSender, User, Conversation } from "@shared/schema";
import type { SendMessageOptions } from "@/components/ChatArea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useWebSocket, WebSocketMessage } from "@/hooks/useWebSocket";
import { encryptionService } from "@/lib/encryption";
import { analyzeMessage, initializeInterestTracking } from "@/lib/interestClassifier";
import { isNative } from "@/lib/native";

// Extend Window interface for WebRTC callback handlers
declare global {
  interface Window {
    handleCallAnswered?: (answer: RTCSessionDescriptionInit) => void;
    handleIceCandidate?: (candidate: RTCIceCandidateInit) => void;
    pendingIceCandidates?: RTCIceCandidateInit[];
  }
}

export default function Home() {
  const [currentUser, setCurrentUser] = useState<{ 
    id: string; 
    displayName: string; 
    avatarColor: string; 
    isAnonymous?: boolean; 
    email?: string | null;
    equippedNftId?: string | null;
    nftImageUrl?: string | null;
  } | null>(null);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("conversation") || null;
  });
  const [selectedUserProfile, setSelectedUserProfile] = useState<User | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(isNative);
  const [, navigate] = useLocation();
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [callState, setCallState] = useState<{ 
    open: boolean; 
    type: "video" | "voice" | null; 
    otherUser: { id: string; displayName: string; avatarColor: string } | null;
    isOutgoing: boolean;
    incomingOffer?: RTCSessionDescriptionInit;
  }>({
    open: false,
    type: null,
    otherUser: null,
    isOutgoing: true,
  });
  const [isWalletOpen, setIsWalletOpen] = useState(false);
  const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isGroupAdminPanelOpen, setIsGroupAdminPanelOpen] = useState(false);
  const [isNetworkSettingsOpen, setIsNetworkSettingsOpen] = useState(false);
  const [forwardMessage, setForwardMessage] = useState<MessageWithSender | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [showBlockDialog, setShowBlockDialog] = useState(false);
  const [showReportDialog, setShowReportDialog] = useState(false);
  const [headerReportReason, setHeaderReportReason] = useState("");
  const [isHeaderActionSubmitting, setIsHeaderActionSubmitting] = useState(false);
  const [livestreamState, setLivestreamState] = useState<{
    open: boolean;
    groupId: string | null;
    streamId: string | null;
    isBroadcaster: boolean;
    streamerId?: string;
  }>({
    open: false,
    groupId: null,
    streamId: null,
    isBroadcaster: false,
  });
  const [livestreamWsMessage, setLivestreamWsMessage] = useState<any>(null);
  const [groupCallState, setGroupCallState] = useState<{
    open: boolean;
    groupId: string | null;
    groupName: string | null;
  }>({ open: false, groupId: null, groupName: null });
  const [groupCallWsMessage, setGroupCallWsMessage] = useState<any>(null);
  const [incomingGroupCall, setIncomingGroupCall] = useState<{
    groupId: string;
    groupName: string;
    callerName: string;
  } | null>(null);
  const { toast } = useToast();

  // WebSocket message handler
  const handleWebSocketMessage = useCallback((message: WebSocketMessage) => {
    console.log("WebSocket message received:", message);
    
    if (message.type === "incoming_call") {
      // Incoming call from another user
      console.log("🔵 [TURN-DEBUG] Received incoming_call via WebSocket");
      console.log("🔵 [TURN-DEBUG] Caller:", message.callerName, "Type:", message.callType);
      console.log("🔵 [TURN-DEBUG] Offer received:", message.offer ? `${message.offer.sdp?.length || 0} bytes` : "NO OFFER!");
      
      setCallState({
        open: true,
        type: message.callType,
        otherUser: {
          id: message.callerId,
          displayName: message.callerName,
          avatarColor: message.callerAvatar,
        },
        isOutgoing: false,
        incomingOffer: message.offer,
      });
      
      toast({
        title: "Incoming Call",
        description: `${message.callerName} is calling...`,
      });
    } else if (message.type === "call_answered") {
      // Other user answered our call
      console.log("🔵 [TURN-DEBUG] Received call_answered via WebSocket");
      if (window.handleCallAnswered) {
        console.log("🔵 [TURN-DEBUG] Forwarding answer to CallModal");
        window.handleCallAnswered(message.answer);
      } else {
        console.error("🔴 [TURN-ERROR] handleCallAnswered not registered!");
      }
    } else if (message.type === "call_rejected") {
      // Other user rejected our call
      console.log("🔵 [TURN-DEBUG] Call was rejected by other user");
      setCallState({ open: false, type: null, otherUser: null, isOutgoing: true });
      toast({
        title: "Call Declined",
        description: "The other user declined your call",
        variant: "destructive",
      });
    } else if (message.type === "ice_candidate") {
      // ICE candidate from remote peer
      console.log("🔵 [TURN-DEBUG] Received ICE candidate via WebSocket");
      if (window.handleIceCandidate) {
        window.handleIceCandidate(message.candidate);
      } else {
        // Queue the candidate until handler is ready
        console.log("🟡 [TURN-WARN] Queueing ICE candidate - handler not ready yet");
        if (!window.pendingIceCandidates) {
          window.pendingIceCandidates = [];
        }
        window.pendingIceCandidates.push(message.candidate);
      }
    } else if (message.type === "call_ended") {
      // Other user ended the call
      setCallState({ open: false, type: null, otherUser: null, isOutgoing: true });
      toast({
        title: "Call Ended",
        description: "The other user ended the call",
      });
    } else if (message.type === "stream_started") {
      // A livestream has started in a group
      toast({
        title: "Livestream Started",
        description: `${message.streamerName} is now live!`,
      });
      
      // If this is the current group, open the livestream modal for viewers
      if (message.groupId === selectedConversationId) {
        setLivestreamState({
          open: true,
          groupId: message.groupId,
          streamId: message.streamId,
          isBroadcaster: false,
          streamerId: message.streamerId,
        });
      }
    } else if (message.type === "stream_ended") {
      // Livestream has ended
      setLivestreamState({
        open: false,
        groupId: null,
        streamId: null,
        isBroadcaster: false,
      });
      
      toast({
        title: "Livestream Ended",
        description: "The broadcast has ended",
      });
    } else if (
      message.type === "viewer_joined" ||
      message.type === "stream_offer" ||
      message.type === "stream_answer" ||
      message.type === "stream_ice_candidate"
    ) {
      // Forward livestream signaling messages to the modal
      setLivestreamWsMessage(message);
    } else if (message.type === "group_call_started") {
      // Another user started a group call — show a join toast
      setIncomingGroupCall({
        groupId: message.groupId,
        groupName: message.groupName || "Group",
        callerName: message.callerName,
      });
      toast({
        title: `${message.callerName} started an audio room`,
        description: "See the banner above to join",
      });
    } else if (
      message.type === "group_call_joined" ||
      message.type === "group_call_left" ||
      message.type === "group_call_offer" ||
      message.type === "group_call_answer" ||
      message.type === "group_call_ice"
    ) {
      setGroupCallWsMessage(message);
    } else if (message.type === "new_message" || message.type === "new_group_message") {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/messages", message.conversationId] });

      const isFromSelf = message.senderId === currentUser?.id;
      const isViewingConversation = message.conversationId === selectedConversationId;

      if (!isFromSelf && !isViewingConversation) {
        if (localStorage.getItem("notificationSounds") !== "false") {
          try {
            const audioCtx = new AudioContext();
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = "sine";
            osc.frequency.value = 880;
            gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.1);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start();
            osc.stop(audioCtx.currentTime + 0.1);
          } catch {}
        }

        if (localStorage.getItem("notificationVibrate") !== "false" && navigator.vibrate) {
          navigator.vibrate([150]);
        }

        if (
          localStorage.getItem("notificationsEnabled") !== "false" &&
          typeof Notification !== "undefined" &&
          Notification.permission === "granted"
        ) {
          const senderName = message.senderName || message.message?.sender?.displayName || "Someone";
          const preview = message.preview || message.message?.content?.slice(0, 80) || "sent a message";
          new Notification(senderName, { body: preview, tag: `msg-${message.conversationId}` });
        }
      }
    } else if (message.type === "message_edited") {
      queryClient.invalidateQueries({ queryKey: ["/api/messages", message.conversationId] });
      queryClient.invalidateQueries({ queryKey: ["/api/messages", selectedConversationId] });
    } else if (message.type === "message_reaction") {
      queryClient.invalidateQueries({ queryKey: ["/api/messages", selectedConversationId] });
    } else if (message.type === "message_pinned") {
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
    } else if (message.type === "messages_read") {
      queryClient.invalidateQueries({ queryKey: ["/api/messages", message.conversationId] });
      queryClient.invalidateQueries({ queryKey: ["/api/messages", selectedConversationId] });
    } else if (message.type === "moderation_warning") {
      toast({
        title: "Community Guidelines Warning",
        description: message.message || "You have received a warning for violating our community guidelines.",
        variant: "destructive",
      });
    } else if (message.type === "moderation_banned") {
      toast({
        title: "Account Suspended",
        description: message.message || "Your account has been suspended for violating our community guidelines.",
        variant: "destructive",
      });
      localStorage.removeItem("authUser");
      setTimeout(() => window.location.reload(), 2000);
    }
  }, [toast, selectedConversationId, currentUser?.id]);

  // Initialize WebSocket connection
  const { send: sendWebSocketMessage } = useWebSocket({
    userId: currentUser?.id || null,
    onMessage: handleWebSocketMessage,
  });

  useEffect(() => {
    const initializeUser = async () => {
      // Clear any old anonymous user data to start fresh
      const anonymousUserData = localStorage.getItem("anonymousUser");
      if (anonymousUserData) {
        console.log("Clearing old anonymous user data");
        localStorage.removeItem("anonymousUser");
      }

      const authUserStr = localStorage.getItem("authUser");
      if (authUserStr) {
        try {
          const authUser = JSON.parse(authUserStr);
          
          // Validate the user session against database
          try {
            const validatedUser = await apiRequest("POST", "/api/auth/validate", {
              userId: authUser.id
            });
            
            // Update localStorage with fresh data from database
            localStorage.setItem("authUser", JSON.stringify(validatedUser));
            setCurrentUser(validatedUser);
            return;
          } catch (error) {
            // Session invalid - user doesn't exist in database
            console.error("Session validation failed:", error);
            localStorage.removeItem("authUser");
            toast({
              title: "Session Expired",
              description: "Please log in again",
              variant: "destructive",
            });
          }
        } catch (error) {
          console.error("Failed to parse auth user:", error);
          localStorage.removeItem("authUser");
        }
      }

      // No authenticated user - show auth modal
      // Don't create anonymous user yet - wait for user to choose
      setIsAuthModalOpen(true);
    };

    initializeUser();
    // DISABLED: Re-enable when advertising is ready to launch
    // initializeInterestTracking();
  }, []);

  const handleAuthSuccess = (authUser: any) => {
    setCurrentUser(authUser);
    queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
  };

  const handleContinueAnonymous = () => {
    const user = getOrCreateAnonymousUser();
    setCurrentUser({ ...user, isAnonymous: true });
    
    apiRequest("POST", "/api/users/init", {
      displayName: user.displayName,
      avatarColor: user.avatarColor,
    }).catch(console.error);
    
    setIsAuthModalOpen(false);
  };

  const refetchCurrentUser = useCallback(async () => {
    if (!currentUser) return;
    
    try {
      const validatedUser = await apiRequest("POST", "/api/auth/validate", {
        userId: currentUser.id
      });
      
      // Update both state and localStorage
      localStorage.setItem("authUser", JSON.stringify(validatedUser));
      setCurrentUser(validatedUser);
    } catch (error) {
      console.error("Failed to refetch user:", error);
    }
  }, [currentUser]);

  const handleLogout = async () => {
    // Delete anonymous user from database if logged in as anonymous
    if (currentUser?.isAnonymous) {
      try {
        await apiRequest("DELETE", "/api/users/anonymous");
      } catch (error) {
        console.error("Failed to delete anonymous user:", error);
      }
      clearAnonymousUser();
    }
    
    localStorage.removeItem("authUser");
    localStorage.removeItem("anonymousUser");
    setCurrentUser(null);
    setSelectedConversationId(null);
    queryClient.clear();
    setIsAuthModalOpen(true);
  };

  const { data: conversations = [], isLoading: conversationsLoading } = useQuery<ConversationWithUser[]>({
    queryKey: ["/api/conversations"],
    enabled: !!currentUser,
    refetchInterval: 3000,
  });

  const { data: messages = [], isLoading: messagesLoading } = useQuery<MessageWithSender[]>({
    queryKey: ["/api/messages", selectedConversationId],
    enabled: !!selectedConversationId,
    refetchInterval: 2000,
  });

  // Fetch conversation settings (muted/favorite/blocked status)
  const { data: conversationSettings = {} } = useQuery<Record<string, { isMuted: boolean; isFavorite: boolean; isBlocked?: boolean }>>({
    queryKey: ["/api/conversations/settings"],
    enabled: !!currentUser && conversations.length > 0,
    refetchInterval: 10000,
  });

  const selectedConversation = conversations.find(c => c.id === selectedConversationId);

  useEffect(() => {
    if (isNative && !selectedConversationId) {
      setIsMobileSidebarOpen(true);
    }
  }, [selectedConversationId, isNative]);

  const handleConversationDeleted = useCallback(() => {
    setSelectedConversationId(null);
  }, []);

  const handleBlockFromHeader = async () => {
    const otherUser = selectedConversation?.otherUser;
    if (!otherUser) return;
    setIsHeaderActionSubmitting(true);
    try {
      await apiRequest("POST", `/api/users/${otherUser.id}/block`);
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations/settings"] });
      setShowBlockDialog(false);
      toast({ title: "User blocked", description: `${otherUser.displayName} has been blocked. Their messages are hidden from your feed.` });
    } catch {
      toast({ title: "Error", description: "Failed to block user", variant: "destructive" });
    } finally {
      setIsHeaderActionSubmitting(false);
    }
  };

  const handleReportFromHeader = async () => {
    const otherUser = selectedConversation?.otherUser;
    if (!otherUser || !headerReportReason) return;
    setIsHeaderActionSubmitting(true);
    try {
      await apiRequest("POST", `/api/users/${otherUser.id}/report`, {
        reason: headerReportReason,
        conversationId: selectedConversationId,
      });
      setShowReportDialog(false);
      setHeaderReportReason("");
      toast({ title: "Report submitted", description: "Our team will review this within 24 hours." });
    } catch {
      toast({ title: "Error", description: "Failed to submit report", variant: "destructive" });
    } finally {
      setIsHeaderActionSubmitting(false);
    }
  };

  const handleStartGroupCall = () => {
    if (!selectedConversation?.isGroup || !selectedConversation.group || !currentUser) return;
    const groupId = selectedConversation.group.id;
    const groupName = selectedConversation.group.name;
    setGroupCallState({ open: true, groupId, groupName });
    sendWebSocketMessage({
      type: "group_call_started",
      groupId,
      groupName,
      callerName: currentUser.displayName,
      callType: "voice",
    });
  };

  const handleStartLivestream = async () => {
    if (!selectedConversation?.isGroup || !selectedConversation.group || !currentUser) return;

    try {
      const result = await apiRequest("POST", `/api/groups/${selectedConversation.group.id}/livestream/start`, {
        streamerId: currentUser.id,
      });

      setLivestreamState({
        open: true,
        groupId: selectedConversation.group.id,
        streamId: result.id,
        isBroadcaster: true,
      });

      // Notify group members via WebSocket
      sendWebSocketMessage({
        type: "stream_started",
        streamId: result.id,
        streamerId: currentUser.id,
        streamerName: currentUser.displayName,
        groupId: selectedConversation.group.id,
      });
    } catch (error) {
      console.error("Failed to start livestream:", error);
      toast({
        title: "Failed to start stream",
        description: "Could not start the livestream. Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleSendMessage = async (options: SendMessageOptions) => {
    const { content, imageUrl, messageType = "text", fileName, fileSize, fileMimeType, replyToMessageId } = options;
    if (!selectedConversationId || (!content && !imageUrl)) return;

    try {
      let encryptedContent = content || null;
      let senderCopy: string | null = null;
      
      if (content && selectedConversation) {
        const encryptionKeys = encryptionService.loadKeyPair();
        const myPublicKey = encryptionService.getPublicKeyBase64();
        
        if (encryptionKeys) {
          if (!selectedConversation.isGroup && selectedConversation.otherUser?.publicKey) {
            try {
              encryptedContent = encryptionService.encryptForUser(content, selectedConversation.otherUser.publicKey);
              if (myPublicKey) {
                senderCopy = encryptionService.encryptForUser(content, myPublicKey);
              }
            } catch (error: any) {
              console.error("Encryption failed:", error?.message || String(error));
              toast({
                title: "Encryption warning",
                description: "Message sent without encryption.",
                variant: "destructive",
              });
            }
          }
        }
      }

      await apiRequest("POST", "/api/messages", {
        conversationId: selectedConversationId,
        senderId: currentUser?.id,
        content: encryptedContent || null,
        senderCopy: senderCopy,
        imageUrl: imageUrl || null,
        messageType,
        fileName: fileName || null,
        fileSize: fileSize || null,
        fileMimeType: fileMimeType || null,
        replyToMessageId: replyToMessageId || null,
      });

      queryClient.invalidateQueries({ queryKey: ["/api/messages", selectedConversationId] });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });

      // DISABLED: Re-enable when advertising is ready to launch
      // if (content) {
      //   analyzeMessage(content).catch(console.error);
      // }
    } catch (error) {
      console.error("Failed to send message:", error);
    }
  };

  const handleForwardMessage = async (targetConversationId: string) => {
    if (!forwardMessage) return;
    try {
      await apiRequest("POST", "/api/messages", {
        conversationId: targetConversationId,
        senderId: currentUser?.id,
        content: forwardMessage.content || null,
        senderCopy: forwardMessage.senderCopy || null,
        imageUrl: forwardMessage.imageUrl || null,
        messageType: forwardMessage.messageType || "text",
        fileName: forwardMessage.fileName || null,
        fileSize: forwardMessage.fileSize || null,
        fileMimeType: forwardMessage.fileMimeType || null,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/messages", targetConversationId] });
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
      setForwardMessage(null);
      toast({ title: "Message forwarded" });
    } catch {
      toast({ variant: "destructive", title: "Failed to forward message" });
    }
  };

  const handleSelectFriend = async (friendId: string) => {
    try {
      const conversation = await apiRequest("POST", "/api/conversations", { otherUserId: friendId });
      setSelectedConversationId(conversation.id);
      setIsMobileSidebarOpen(false);
      queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
    } catch (error: any) {
      console.error("Error creating conversation:", error);
      toast({
        title: "Cannot open chat",
        description: error.message || "Failed to open conversation",
        variant: "destructive",
      });
    }
  };

  // Handle starting a call - check if user is online first
  const handleStartCall = (callType: "voice" | "video", otherUser: { id: string; displayName: string; avatarColor: string; isOnline?: boolean }) => {
    if (!otherUser.isOnline) {
      toast({
        title: "User Offline",
        description: `${otherUser.displayName} is not online. They need to be online to receive calls.`,
        variant: "destructive",
      });
      return;
    }
    
    setCallState({
      open: true,
      type: callType,
      otherUser: {
        id: otherUser.id,
        displayName: otherUser.displayName,
        avatarColor: otherUser.avatarColor,
      },
      isOutgoing: true,
    });
  };

  if (!currentUser) {
    return (
      <div className="h-screen flex items-center justify-center">
        <AuthModal
          open={isAuthModalOpen}
          onOpenChange={setIsAuthModalOpen}
          onAuthSuccess={handleAuthSuccess}
          onContinueAnonymous={handleContinueAnonymous}
        />
        <div className="text-muted-foreground">Loading...</div>
      </div>
    );
  }

  const sidebar = (
    <div className="h-full flex flex-col bg-secondary border-r">
      <div className="border-b flex items-center gap-1 px-3 pb-3" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 12px)" }}>
        <div
          className="rounded-full flex-shrink-0"
          data-testid="display-profile-avatar"
        >
          <UserAvatar
            displayName={currentUser.displayName}
            avatarColor={currentUser.avatarColor}
            nftImageUrl={currentUser.nftImageUrl}
            size="sm"
            isOnline={true}
          />
        </div>

        <div className="flex items-center gap-1 ml-auto">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsCreateGroupOpen(true)}
            data-testid="button-create-group"
            title="New Group"
          >
            <Users className="h-6 w-6" />
          </Button>

          {/* Wallet button — hidden pending App Store approval; code preserved */}
          {false && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsWalletOpen(true)}
            data-testid="button-wallet"
            title="Wallet"
          >
            <Wallet className="h-6 w-6" />
          </Button>
          )}

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsNetworkSettingsOpen(true)}
            data-testid="button-more-menu"
            title="Settings"
          >
            <Settings className="h-6 w-6" />
          </Button>

          {currentUser.isAnonymous ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsAuthModalOpen(true)}
              data-testid="menu-sign-in"
              title="Sign In"
            >
              <UserIcon className="h-6 w-6" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              data-testid="menu-logout"
              title="Log Out"
            >
              <LogOut className="h-6 w-6" />
            </Button>
          )}

          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setIsMobileSidebarOpen(false)} data-testid="button-close-sidebar">
            <X className="h-6 w-6" />
          </Button>
        </div>
      </div>

      <Tabs defaultValue="conversations" className="flex-1 flex flex-col overflow-hidden">
        <TabsList className="mx-4 mt-2 grid w-auto grid-cols-2">
          <TabsTrigger value="conversations" className="gap-2" data-testid="tab-conversations">
            <MessageSquare className="h-4 w-4" />
            Chats
          </TabsTrigger>
          <TabsTrigger value="friends" className="gap-2" data-testid="tab-friends">
            <UserCircle className="h-4 w-4" />
            Friends
          </TabsTrigger>
        </TabsList>
        <TabsContent value="conversations" className="flex-1 overflow-hidden mt-0">
          <ConversationList
            conversations={conversations}
            selectedConversationId={selectedConversationId ?? undefined}
            onSelectConversation={(id) => {
              setSelectedConversationId(id);
              setIsMobileSidebarOpen(false);
            }}
            conversationSettings={conversationSettings}
            onConversationDeleted={handleConversationDeleted}
          />
        </TabsContent>
        <TabsContent value="friends" className="flex-1 overflow-hidden mt-0">
          <FriendsPanel currentUserId={currentUser.id} onSelectFriend={handleSelectFriend} />
        </TabsContent>
      </Tabs>
    </div>
  );

  return (
    <div className="flex overflow-hidden" style={{ position: "fixed", top: "var(--vt, 0px)", left: 0, right: 0, height: "var(--vh, 100dvh)", paddingTop: "env(safe-area-inset-top, 0px)" }}>
      <div className="hidden md:block w-80">
        {sidebar}
      </div>

      <div className="flex-1 flex flex-col">
        {selectedConversation ? (
          <>
            <div className="border-b bg-background p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Sheet open={isMobileSidebarOpen} onOpenChange={setIsMobileSidebarOpen}>
                  <SheetTrigger asChild>
                    <Button variant="ghost" size="icon" className="md:hidden">
                      <Menu className="h-5 w-5" />
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="left" className="p-0 w-full sm:w-80 [&>button]:hidden">
                    {sidebar}
                  </SheetContent>
                </Sheet>
                
                {selectedConversation.isGroup && selectedConversation.group ? (
                  <div className="flex items-center gap-3 p-2 -ml-2">
                    <UserAvatar
                      displayName={selectedConversation.group.name}
                      avatarColor={selectedConversation.group.avatarColor}
                      size="sm"
                      isOnline={false}
                    />
                    <div className="text-left">
                      <h3 className="font-semibold">{selectedConversation.group.name}</h3>
                      <p className="text-xs text-muted-foreground">
                        {selectedConversation.group.members.length} members
                      </p>
                    </div>
                  </div>
                ) : selectedConversation.otherUser ? (
                  <button
                    onClick={() => setSelectedUserProfile(selectedConversation.otherUser!)}
                    className="flex items-center gap-3 hover-elevate p-2 rounded-lg -ml-2"
                    data-testid="button-open-profile"
                  >
                    <UserAvatar
                      displayName={selectedConversation.otherUser.displayName}
                      avatarColor={selectedConversation.otherUser.avatarColor}
                      size="sm"
                      isOnline={selectedConversation.otherUser.isOnline ?? false}
                      nftImageUrl={selectedConversation.otherUser.nftImageUrl}
                    />
                    <div className="text-left">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold">{selectedConversation.otherUser.displayName}</h3>
                        {selectedConversation.otherUser.publicKey && encryptionService.loadKeyPair() && (
                          <Badge variant="secondary" className="flex items-center p-1" title="End-to-end encrypted">
                            <Lock className="w-3 h-3" />
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {selectedConversation.otherUser.isOnline ? "Online" : "Offline"}
                      </p>
                    </div>
                  </button>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                {selectedConversation.isGroup && selectedConversation.group && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={handleStartGroupCall}
                      data-testid="button-group-voice-call"
                      title="Start Audio Room"
                    >
                      <Phone className="h-5 w-5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={handleStartLivestream}
                      data-testid="button-go-live"
                      title="Go Live (Broadcast)"
                    >
                      <Radio className="h-5 w-5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setIsGroupAdminPanelOpen(true)}
                      data-testid="button-group-admin"
                      title="Group Admin Panel"
                    >
                      <Shield className="h-5 w-5" />
                    </Button>
                  </>
                )}
                {!selectedConversation.isGroup && selectedConversation.otherUser && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleStartCall("voice", {
                        id: selectedConversation.otherUser!.id,
                        displayName: selectedConversation.otherUser!.displayName,
                        avatarColor: selectedConversation.otherUser!.avatarColor,
                        isOnline: selectedConversation.otherUser!.isOnline ?? false,
                      })}
                      data-testid="button-voice-call"
                    >
                      <Phone className="h-5 w-5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleStartCall("video", {
                        id: selectedConversation.otherUser!.id,
                        displayName: selectedConversation.otherUser!.displayName,
                        avatarColor: selectedConversation.otherUser!.avatarColor,
                        isOnline: selectedConversation.otherUser!.isOnline ?? false,
                      })}
                      data-testid="button-video-call"
                    >
                      <Video className="h-5 w-5" />
                    </Button>
                    {/* Payment button — hidden pending App Store approval; code preserved */}
                    {false && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setIsPaymentModalOpen(true)}
                      data-testid="button-send-payment"
                    >
                      <DollarSign className="h-5 w-5" />
                    </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setShowReportDialog(true)}
                      title="Report user"
                      data-testid="button-report-user"
                    >
                      <Flag className="h-5 w-5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setShowBlockDialog(true)}
                      title={conversationSettings[selectedConversation.id]?.isBlocked ? "Unblock user" : "Block user"}
                      data-testid="button-block-user"
                    >
                      <Ban className="h-5 w-5" />
                    </Button>
                  </>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsSearchOpen(v => !v)}
                  data-testid="button-search-messages"
                >
                  <Search className="h-5 w-5" />
                </Button>
              </div>
            </div>

            {incomingGroupCall && (
              <IncomingGroupCallBanner
                call={incomingGroupCall}
                onJoin={() => {
                  setGroupCallState({ open: true, groupId: incomingGroupCall.groupId, groupName: incomingGroupCall.groupName });
                  setIncomingGroupCall(null);
                }}
                onDismiss={() => setIncomingGroupCall(null)}
              />
            )}

            <ChatArea
              messages={messages}
              currentUserId={currentUser.id}
              conversationId={selectedConversationId!}
              conversation={selectedConversation as unknown as Conversation}
              otherUserDisplayName={
                selectedConversation.isGroup && selectedConversation.group
                  ? selectedConversation.group.name
                  : selectedConversation.otherUser?.displayName || "User"
              }
              otherUserPublicKey={selectedConversation.otherUser?.publicKey || undefined}
              isOtherUserBlocked={conversationSettings[selectedConversation.id]?.isBlocked}
              onSendMessage={handleSendMessage}
              isLoading={messagesLoading}
              onOpenForward={setForwardMessage}
              searchOpen={isSearchOpen}
              onSearchClose={() => setIsSearchOpen(false)}
            />
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <Sheet open={isMobileSidebarOpen} onOpenChange={setIsMobileSidebarOpen}>
              <SheetTrigger asChild>
                <Button variant="outline" className="md:hidden mb-4">
                  <Menu className="h-5 w-5 mr-2" />
                  View Conversations
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="p-0 w-full sm:w-80 [&>button]:hidden">
                {sidebar}
              </SheetContent>
            </Sheet>

            <div className="text-muted-foreground space-y-3 max-w-sm">
              <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mx-auto">
                <MessageSquare className="w-8 h-8 text-muted-foreground" />
              </div>
              <p className="font-semibold text-xl text-foreground">TalkOnce</p>
              <p className="text-sm leading-relaxed">
                Select a conversation from the sidebar to start messaging, or find a friend to chat with.
              </p>
              <p className="text-xs opacity-60">
                End-to-end encrypted · Messages vanish after 3 days
              </p>
            </div>
          </div>
        )}
      </div>

      {selectedUserProfile && (
        <div className="hidden lg:block">
          <UserProfilePanel
            user={selectedUserProfile}
            onClose={() => setSelectedUserProfile(null)}
            onSendMessage={() => {
              setSelectedUserProfile(null);
            }}
          />
        </div>
      )}

      <AuthModal
        open={isAuthModalOpen}
        onOpenChange={setIsAuthModalOpen}
        onAuthSuccess={handleAuthSuccess}
        onContinueAnonymous={handleContinueAnonymous}
      />

      {callState.open && callState.type && callState.otherUser && currentUser && (
        <CallModal
          open={callState.open}
          onClose={() => setCallState({ open: false, type: null, otherUser: null, isOutgoing: true })}
          callType={callState.type}
          otherUser={callState.otherUser}
          currentUser={{
            id: currentUser.id,
            displayName: currentUser.displayName,
            avatarColor: currentUser.avatarColor,
          }}
          isOutgoing={callState.isOutgoing}
          sendWebSocketMessage={sendWebSocketMessage}
          incomingOffer={callState.incomingOffer}
        />
      )}

      <WalletPanel
        open={isWalletOpen}
        onClose={() => setIsWalletOpen(false)}
      />

      <CreateGroupDialog
        open={isCreateGroupOpen}
        onOpenChange={setIsCreateGroupOpen}
        currentUserId={currentUser.id}
      />

      {/* Block user confirmation dialog */}
      <AlertDialog open={showBlockDialog} onOpenChange={setShowBlockDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {conversationSettings[selectedConversation?.id ?? ""]?.isBlocked
                ? `Unblock ${selectedConversation?.otherUser?.displayName || "this user"}?`
                : `Block ${selectedConversation?.otherUser?.displayName || "this user"}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {conversationSettings[selectedConversation?.id ?? ""]?.isBlocked
                ? "This user will be able to send you messages again."
                : "Blocked users cannot message you and their content is removed from your feed instantly. This also sends an automatic report to our moderation team."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isHeaderActionSubmitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isHeaderActionSubmitting}
              onClick={async () => {
                if (conversationSettings[selectedConversation?.id ?? ""]?.isBlocked) {
                  setIsHeaderActionSubmitting(true);
                  try {
                    await apiRequest("DELETE", `/api/users/${selectedConversation!.otherUser!.id}/block`);
                    queryClient.invalidateQueries({ queryKey: ["/api/conversations"] });
                    queryClient.invalidateQueries({ queryKey: ["/api/conversations/settings"] });
                    setShowBlockDialog(false);
                    toast({ title: "User unblocked" });
                  } catch {
                    toast({ title: "Error", description: "Failed to unblock user", variant: "destructive" });
                  } finally {
                    setIsHeaderActionSubmitting(false);
                  }
                } else {
                  handleBlockFromHeader();
                }
              }}
              className={conversationSettings[selectedConversation?.id ?? ""]?.isBlocked ? "" : "bg-destructive text-destructive-foreground"}
              data-testid="button-confirm-block"
            >
              {isHeaderActionSubmitting ? "Please wait..." : conversationSettings[selectedConversation?.id ?? ""]?.isBlocked ? "Unblock" : "Block user"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Report user dialog */}
      <Dialog open={showReportDialog} onOpenChange={setShowReportDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Report {selectedConversation?.otherUser?.displayName || "user"}</DialogTitle>
            <DialogDescription>
              Help us understand what's happening. Our team reviews all reports within 24 hours.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <RadioGroup value={headerReportReason} onValueChange={setHeaderReportReason} className="space-y-2">
              {[
                { value: "spam", label: "Spam or scam" },
                { value: "harassment", label: "Harassment or bullying" },
                { value: "hate_speech", label: "Hate speech" },
                { value: "violence", label: "Violence or threats" },
                { value: "inappropriate", label: "Inappropriate content" },
                { value: "other", label: "Other" },
              ].map(r => (
                <div key={r.value} className="flex items-center gap-2">
                  <RadioGroupItem value={r.value} id={`header-${r.value}`} data-testid={`report-reason-header-${r.value}`} />
                  <Label htmlFor={`header-${r.value}`} className="font-normal cursor-pointer">{r.label}</Label>
                </div>
              ))}
            </RadioGroup>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setShowReportDialog(false); setHeaderReportReason(""); }} disabled={isHeaderActionSubmitting}>Cancel</Button>
            <Button variant="destructive" onClick={handleReportFromHeader} disabled={!headerReportReason || isHeaderActionSubmitting} data-testid="button-submit-header-report">
              {isHeaderActionSubmitting ? "Submitting..." : "Submit report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {selectedConversation && selectedConversation.otherUser && (
        <PaymentModal
          open={isPaymentModalOpen}
          onOpenChange={setIsPaymentModalOpen}
          recipientUser={selectedConversation.otherUser}
        />
      )}

      {selectedConversation && selectedConversation.isGroup && selectedConversation.group && (
        <GroupAdminPanel
          open={isGroupAdminPanelOpen}
          onOpenChange={setIsGroupAdminPanelOpen}
          groupId={selectedConversation.group.id}
          currentUserId={currentUser.id}
          isCurrentUserAdmin={selectedConversation.group.creatorId === currentUser.id}
        />
      )}

      {livestreamState.open && livestreamState.groupId && currentUser && (
        <LivestreamModal
          open={livestreamState.open}
          onClose={() => {
            setLivestreamState({
              open: false,
              groupId: null,
              streamId: null,
              isBroadcaster: false,
            });
          }}
          groupId={livestreamState.groupId}
          streamId={livestreamState.streamId}
          isBroadcaster={livestreamState.isBroadcaster}
          streamerId={livestreamState.streamerId}
          sendWebSocketMessage={sendWebSocketMessage}
          currentUserId={currentUser.id}
          wsMessage={livestreamWsMessage}
        />
      )}

      {groupCallState.open && groupCallState.groupId && groupCallState.groupName && currentUser && (
        <GroupCallModal
          open={groupCallState.open}
          onClose={() => setGroupCallState({ open: false, groupId: null, groupName: null })}
          groupId={groupCallState.groupId}
          groupName={groupCallState.groupName}
          currentUser={{
            id: currentUser.id,
            displayName: currentUser.displayName,
            avatarColor: currentUser.avatarColor || "#6366f1",
          }}
          sendWebSocketMessage={sendWebSocketMessage}
          wsMessage={groupCallWsMessage}
        />
      )}

      {/* Forward message modal */}
      <Sheet open={!!forwardMessage} onOpenChange={(o) => { if (!o) setForwardMessage(null); }}>
        <SheetContent side="bottom" className="h-auto max-h-[60vh]">
          {forwardMessage && (
            <div className="p-4">
              <h3 className="font-semibold mb-1">Forward Message</h3>
              <p className="text-sm text-muted-foreground mb-4">Select a conversation to forward to</p>
              <div className="space-y-2 overflow-y-auto max-h-[40vh]">
                {conversations.filter(c => c.id !== selectedConversationId).map(c => {
                  const name = c.isGroup && c.group ? c.group.name : c.otherUser?.displayName || "Unknown";
                  return (
                    <button
                      key={c.id}
                      onClick={() => handleForwardMessage(c.id)}
                      className="w-full flex items-center gap-3 p-3 rounded-lg hover-elevate text-left"
                      data-testid={`button-forward-to-${c.id}`}
                    >
                      <UserAvatar
                        displayName={name}
                        avatarColor={c.group?.avatarColor || c.otherUser?.avatarColor || "#888"}
                        size="sm"
                      />
                      <span className="font-medium text-sm">{name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* ReportBugButton hidden — restore by un-commenting */}
      {/* <div className="fixed bottom-4 left-4 z-50">
        <ReportBugButton />
      </div> */}

      <NetworkSettings
        open={isNetworkSettingsOpen}
        onOpenChange={setIsNetworkSettingsOpen}
        currentUserId={currentUser?.id || null}
        isAnonymous={currentUser?.isAnonymous}
        onDeleteAccount={() => {
          localStorage.removeItem("authUser");
          localStorage.removeItem("anonymousUser");
          setCurrentUser(null);
          setSelectedConversationId(null);
          queryClient.clear();
          setIsAuthModalOpen(true);
        }}
      />
    </div>
  );
}

function IncomingGroupCallBanner({
  call,
  onJoin,
  onDismiss,
}: {
  call: { groupId: string; groupName: string; callerName: string };
  onJoin: () => void;
  onDismiss: () => void;
}) {
  useEffect(() => {
    const timer = setTimeout(onDismiss, 30000);
    return () => clearTimeout(timer);
  }, [onDismiss]);

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2 bg-primary/10 border-b border-primary/20">
      <div className="flex items-center gap-2 min-w-0">
        <Phone className="h-4 w-4 text-primary shrink-0" />
        <span className="text-sm font-medium truncate">
          {call.callerName} started an audio room in {call.groupName}
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Button size="sm" onClick={onJoin} data-testid="button-join-group-call">
          Join
        </Button>
        <Button size="icon" variant="ghost" onClick={onDismiss} data-testid="button-dismiss-group-call">
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
