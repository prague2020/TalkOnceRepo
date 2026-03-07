import { useEffect, useRef, useState, useCallback } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Video, VideoOff, Mic, MicOff, PhoneOff } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

interface RemoteParticipant {
  id: string;
  displayName: string;
  avatarColor: string;
  stream: MediaStream | null;
  pc: RTCPeerConnection;
}

interface GroupCallModalProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  groupName: string;
  currentUser: { id: string; displayName: string; avatarColor: string };
  callType: "voice" | "video";
  sendWebSocketMessage: (msg: any) => void;
  wsMessage?: any;
}

export function GroupCallModal({
  open,
  onClose,
  groupId,
  groupName,
  currentUser,
  callType,
  sendWebSocketMessage,
  wsMessage,
}: GroupCallModalProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [participants, setParticipants] = useState<Map<string, RemoteParticipant>>(new Map());
  const [isJoined, setIsJoined] = useState(false);
  const [duration, setDuration] = useState(0);

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const iceServersRef = useRef<RTCIceServer[]>([]);
  const participantsRef = useRef<Map<string, RemoteParticipant>>(new Map());
  const isJoinedRef = useRef(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const { toast } = useToast();

  const fetchIceServers = useCallback(async () => {
    if (iceServersRef.current.length > 0) return iceServersRef.current;
    let iceServers: RTCIceServer[] = [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun.cloudflare.com:3478" },
    ];
    try {
      const res = await fetch("/api/turn-credentials");
      if (res.ok) {
        const data = await res.json();
        if (data.iceServers) iceServers = data.iceServers;
      }
    } catch {}
    iceServersRef.current = iceServers;
    return iceServers;
  }, []);

  const createPeerConnection = useCallback(
    async (
      peerId: string,
      peerDisplayName: string,
      peerAvatarColor: string,
      isOfferSide: boolean
    ) => {
      if (participantsRef.current.has(peerId)) return participantsRef.current.get(peerId)!.pc;

      const iceServers = await fetchIceServers();
      const pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 10 });

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!);
        });
      }

      const remoteStream = new MediaStream();
      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => remoteStream.addTrack(track));
        setParticipants((prev) => {
          const next = new Map(prev);
          const existing = next.get(peerId);
          if (existing) next.set(peerId, { ...existing, stream: remoteStream });
          return next;
        });
        const p = participantsRef.current.get(peerId);
        if (p) participantsRef.current.set(peerId, { ...p, stream: remoteStream });
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWebSocketMessage({
            type: "group_call_ice",
            targetId: peerId,
            candidate: event.candidate,
            groupId,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          participantsRef.current.delete(peerId);
          setParticipants((prev) => {
            const next = new Map(prev);
            next.delete(peerId);
            return next;
          });
        }
      };

      const participant: RemoteParticipant = {
        id: peerId,
        displayName: peerDisplayName,
        avatarColor: peerAvatarColor,
        stream: null,
        pc,
      };
      participantsRef.current.set(peerId, participant);
      setParticipants((prev) => new Map(prev).set(peerId, participant));

      if (isOfferSide) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWebSocketMessage({
          type: "group_call_offer",
          targetId: peerId,
          offer: pc.localDescription,
          groupId,
          callType,
          senderName: currentUser.displayName,
          senderAvatar: currentUser.avatarColor,
        });
      }

      return pc;
    },
    [fetchIceServers, sendWebSocketMessage, groupId, callType, currentUser]
  );

  const joinCall = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: callType === "video",
        audio: true,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      isJoinedRef.current = true;
      setIsJoined(true);

      sendWebSocketMessage({
        type: "group_call_joined",
        groupId,
        userId: currentUser.id,
        displayName: currentUser.displayName,
        avatarColor: currentUser.avatarColor,
        callType,
      });

      timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
    } catch {
      toast({ variant: "destructive", title: "Could not access camera/microphone" });
      onClose();
    }
  }, [callType, groupId, currentUser, sendWebSocketMessage, toast, onClose]);

  useEffect(() => {
    if (open) {
      joinCall();
    }
    return () => {
      if (isJoinedRef.current) {
        sendWebSocketMessage({
          type: "group_call_left",
          groupId,
          userId: currentUser.id,
        });
        isJoinedRef.current = false;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      participantsRef.current.forEach((p) => p.pc.close());
      participantsRef.current.clear();
      setParticipants(new Map());
      setIsJoined(false);
      setDuration(0);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [open]);

  useEffect(() => {
    if (!wsMessage || !isJoinedRef.current) return;
    const msg = wsMessage;

    if (msg.type === "group_call_joined" && msg.userId !== currentUser.id) {
      createPeerConnection(msg.userId, msg.displayName, msg.avatarColor || "#888", true);
    } else if (msg.type === "group_call_left") {
      const p = participantsRef.current.get(msg.userId);
      if (p) {
        p.pc.close();
        participantsRef.current.delete(msg.userId);
        setParticipants((prev) => {
          const next = new Map(prev);
          next.delete(msg.userId);
          return next;
        });
      }
    } else if (msg.type === "group_call_offer" && msg.fromId) {
      (async () => {
        const pc = await createPeerConnection(
          msg.fromId,
          msg.senderName || "Participant",
          msg.senderAvatar || "#888",
          false
        );
        await pc.setRemoteDescription(new RTCSessionDescription(msg.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendWebSocketMessage({
          type: "group_call_answer",
          targetId: msg.fromId,
          answer: pc.localDescription,
          groupId,
        });
      })();
    } else if (msg.type === "group_call_answer" && msg.fromId) {
      const p = participantsRef.current.get(msg.fromId);
      if (p) p.pc.setRemoteDescription(new RTCSessionDescription(msg.answer));
    } else if (msg.type === "group_call_ice" && msg.fromId) {
      const p = participantsRef.current.get(msg.fromId);
      if (p && msg.candidate) p.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
    }
  }, [wsMessage]);

  const handleLeave = () => {
    sendWebSocketMessage({
      type: "group_call_left",
      groupId,
      userId: currentUser.id,
    });
    isJoinedRef.current = false;
    onClose();
  };

  const toggleMute = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setIsMuted((m) => !m);
    }
  };

  const toggleVideo = () => {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setIsVideoOff((v) => !v);
    }
  };

  const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const participantArray = Array.from(participants.values());
  const totalCount = participantArray.length + 1;
  const gridCols =
    totalCount === 1 ? "grid-cols-1" :
    totalCount === 2 ? "grid-cols-2" :
    totalCount <= 4 ? "grid-cols-2" :
    "grid-cols-3";

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleLeave(); }}>
      <DialogContent className="max-w-3xl w-full p-0 gap-0 overflow-hidden translate-x-0 translate-y-0 top-0 left-0 right-0 bottom-0 fixed max-h-screen h-screen flex flex-col rounded-none sm:rounded-lg sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:h-[85vh] sm:max-h-[85vh]">
        <div className="flex items-center justify-between px-4 py-3 border-b bg-background shrink-0">
          <div>
            <p className="font-semibold text-sm">{groupName}</p>
            <p className="text-xs text-muted-foreground">
              {callType === "video" ? "Group video call" : "Group voice call"} · {totalCount} participant{totalCount !== 1 ? "s" : ""} · {fmt(duration)}
            </p>
          </div>
        </div>

        <div className="flex-1 bg-black overflow-auto p-2 min-h-0">
          <div className={cn("grid gap-2 auto-rows-fr h-full", gridCols)}>
            <LocalTile
              videoRef={localVideoRef}
              displayName={currentUser.displayName}
              avatarColor={currentUser.avatarColor}
              callType={callType}
              isVideoOff={isVideoOff}
              isMuted={isMuted}
            />
            {participantArray.map((p) => (
              <RemoteTile key={p.id} participant={p} callType={callType} />
            ))}
            {participantArray.length === 0 && (
              <div className="flex items-center justify-center text-white/40 text-sm col-start-2">
                Waiting for others to join...
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-center gap-3 px-4 py-4 border-t bg-background shrink-0">
          <Button
            size="icon"
            variant={isMuted ? "destructive" : "secondary"}
            onClick={toggleMute}
            data-testid="button-group-call-mute"
            title={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </Button>
          {callType === "video" && (
            <Button
              size="icon"
              variant={isVideoOff ? "destructive" : "secondary"}
              onClick={toggleVideo}
              data-testid="button-group-call-video-toggle"
              title={isVideoOff ? "Turn on camera" : "Turn off camera"}
            >
              {isVideoOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
            </Button>
          )}
          <Button
            variant="destructive"
            onClick={handleLeave}
            data-testid="button-group-call-leave"
            className="px-6"
          >
            <PhoneOff className="h-4 w-4 mr-2" />
            Leave
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function LocalTile({
  videoRef,
  displayName,
  avatarColor,
  callType,
  isVideoOff,
  isMuted,
}: {
  videoRef: React.RefObject<HTMLVideoElement>;
  displayName: string;
  avatarColor: string;
  callType: "voice" | "video";
  isVideoOff: boolean;
  isMuted: boolean;
}) {
  return (
    <div className="relative bg-zinc-800 rounded-lg overflow-hidden flex items-center justify-center min-h-[120px]">
      {callType === "video" && !isVideoOff ? (
        <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
      ) : (
        <div className="flex flex-col items-center gap-2">
          <Avatar className="h-16 w-16">
            <AvatarFallback style={{ backgroundColor: avatarColor }} className="text-white text-xl font-semibold">
              {displayName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span className="text-white text-sm">{displayName}</span>
        </div>
      )}
      <div className="absolute bottom-2 left-2 flex items-center gap-1">
        <span className="text-xs text-white bg-black/60 px-1.5 py-0.5 rounded">
          You{isMuted ? " (muted)" : ""}
        </span>
      </div>
    </div>
  );
}

function RemoteTile({
  participant,
  callType,
}: {
  participant: RemoteParticipant;
  callType: "voice" | "video";
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current && participant.stream) {
      videoRef.current.srcObject = participant.stream;
    }
  }, [participant.stream]);

  return (
    <div className="relative bg-zinc-800 rounded-lg overflow-hidden flex items-center justify-center min-h-[120px]">
      {callType === "video" && participant.stream ? (
        <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
      ) : (
        <div className="flex flex-col items-center gap-2">
          <Avatar className="h-16 w-16">
            <AvatarFallback
              style={{ backgroundColor: participant.avatarColor }}
              className="text-white text-xl font-semibold"
            >
              {participant.displayName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <span className="text-white text-sm">{participant.displayName}</span>
        </div>
      )}
      <div className="absolute bottom-2 left-2">
        <span className="text-xs text-white bg-black/60 px-1.5 py-0.5 rounded">
          {participant.displayName}
        </span>
      </div>
    </div>
  );
}
