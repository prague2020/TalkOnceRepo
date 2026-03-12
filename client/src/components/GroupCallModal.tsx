import { useEffect, useRef, useState, useCallback } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Video, VideoOff, Mic, MicOff, PhoneOff, Pin } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

interface RemoteParticipant {
  id: string;
  displayName: string;
  avatarColor: string;
  stream: MediaStream | null;
  pc: RTCPeerConnection;
  isSpeaking?: boolean;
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
  const [pinnedId, setPinnedId] = useState<string | null>(null); // null = auto (first remote or self)
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const iceServersRef = useRef<RTCIceServer[]>([]);
  const participantsRef = useRef<Map<string, RemoteParticipant>>(new Map());
  const isJoinedRef = useRef(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  // One shared AudioContext created on first user gesture (iOS requirement)
  const sharedAudioCtxRef = useRef<AudioContext | null>(null);
  const audioAnalysersRef = useRef<Map<string, AnalyserNode>>(new Map());
  const speakingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const { toast } = useToast();

  // Must be called from a user-gesture context (joinCall tap) — iOS requires this
  const ensureAudioContext = useCallback(() => {
    if (!sharedAudioCtxRef.current || sharedAudioCtxRef.current.state === "closed") {
      sharedAudioCtxRef.current = new AudioContext();
    }
    // iOS suspends AudioContext until resumed inside a gesture
    if (sharedAudioCtxRef.current.state === "suspended") {
      sharedAudioCtxRef.current.resume().catch(() => {});
    }
    return sharedAudioCtxRef.current;
  }, []);

  // --- Audio level detection for active speaker ---
  const attachAudioAnalyser = useCallback((id: string, stream: MediaStream) => {
    const ctx = sharedAudioCtxRef.current;
    if (!ctx || ctx.state === "closed") return; // ctx not yet created — skip silently
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioAnalysersRef.current.set(id, analyser);
    } catch {}
  }, []);

  const detachAudioAnalyser = useCallback((id: string) => {
    audioAnalysersRef.current.delete(id);
  }, []);

  // Poll audio levels every 500ms to detect who's speaking
  useEffect(() => {
    if (!isJoined) return;
    speakingIntervalRef.current = setInterval(() => {
      if (audioAnalysersRef.current.size === 0) return;
      let loudestId: string | null = null;
      let loudestLevel = 8; // threshold — below this is silence
      const data = new Uint8Array(64);
      audioAnalysersRef.current.forEach((analyser, id) => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        if (avg > loudestLevel) {
          loudestLevel = avg;
          loudestId = id;
        }
      });
      setSpeakingId(loudestId);
    }, 500);
    return () => {
      if (speakingIntervalRef.current) clearInterval(speakingIntervalRef.current);
    };
  }, [isJoined]);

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
        attachAudioAnalyser(peerId, remoteStream);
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
          detachAudioAnalyser(peerId);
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
    [fetchIceServers, sendWebSocketMessage, groupId, callType, currentUser, attachAudioAnalyser, detachAudioAnalyser]
  );

  const joinCall = useCallback(async () => {
    try {
      // Create (or resume) the shared AudioContext now, while we're inside a user gesture.
      // iOS Safari will only allow AudioContext creation here — not from async callbacks later.
      ensureAudioContext();

      const stream = await navigator.mediaDevices.getUserMedia({
        video: callType === "video",
        audio: true,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      // Attach analyser for local mic so we can detect when we're speaking
      attachAudioAnalyser("__local__", stream);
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
  }, [callType, groupId, currentUser, sendWebSocketMessage, toast, onClose, ensureAudioContext, attachAudioAnalyser]);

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
      audioAnalysersRef.current.clear();
      if (sharedAudioCtxRef.current) {
        sharedAudioCtxRef.current.close().catch(() => {});
        sharedAudioCtxRef.current = null;
      }
      setParticipants(new Map());
      setIsJoined(false);
      setDuration(0);
      setPinnedId(null);
      if (timerRef.current) clearInterval(timerRef.current);
      if (speakingIntervalRef.current) clearInterval(speakingIntervalRef.current);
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
        detachAudioAnalyser(msg.userId);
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

  const fmt = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const participantArray = Array.from(participants.values());
  const totalCount = participantArray.length + 1; // +1 for self

  // Determine spotlight: pinned > active speaker > first remote > self
  const autoSpotlightId =
    speakingId && (speakingId === "__local__" || participants.has(speakingId))
      ? speakingId
      : participantArray.length > 0
      ? participantArray[0].id
      : "__local__";

  const spotlightId = pinnedId ?? autoSpotlightId;
  const spotlightIsLocal = spotlightId === "__local__";
  const spotlightParticipant = spotlightIsLocal ? null : participants.get(spotlightId);

  // Thumbnail strip = everyone except spotlight
  const thumbnailIds = [
    ...participantArray.filter((p) => p.id !== spotlightId).map((p) => p.id),
    ...(spotlightIsLocal ? [] : ["__local__"]),
  ];

  const showThumbnailStrip = totalCount > 1;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleLeave(); }}>
      <DialogContent className="max-w-3xl w-full p-0 gap-0 overflow-hidden fixed inset-0 max-h-screen h-screen flex flex-col rounded-none sm:rounded-lg sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:h-[85vh] sm:max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b bg-background shrink-0">
          <div>
            <p className="font-semibold text-sm">{groupName}</p>
            <p className="text-xs text-muted-foreground">
              {callType === "video" ? "Group video" : "Group voice"} · {totalCount} participant{totalCount !== 1 ? "s" : ""} · {fmt(duration)}
            </p>
          </div>
        </div>

        {/* Main area */}
        <div className="flex-1 bg-black flex flex-col min-h-0 overflow-hidden">

          {/* Spotlight */}
          <div className="flex-1 relative min-h-0">
            {spotlightIsLocal ? (
              <LocalTile
                videoRef={localVideoRef}
                displayName={currentUser.displayName}
                avatarColor={currentUser.avatarColor}
                callType={callType}
                isVideoOff={isVideoOff}
                isMuted={isMuted}
                isSpeaking={speakingId === "__local__"}
                isSpotlight
              />
            ) : spotlightParticipant ? (
              <RemoteTile
                participant={spotlightParticipant}
                callType={callType}
                isSpeaking={speakingId === spotlightParticipant.id}
                isPinned={pinnedId === spotlightParticipant.id}
                onPin={() => setPinnedId(pinnedId === spotlightParticipant.id ? null : spotlightParticipant.id)}
                isSpotlight
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-white/40 text-sm">
                Waiting for others to join...
              </div>
            )}
          </div>

          {/* Thumbnail strip */}
          {showThumbnailStrip && (
            <div className="shrink-0 flex gap-2 p-2 bg-black/80 overflow-x-auto">
              {thumbnailIds.map((id) => {
                if (id === "__local__") {
                  return (
                    <div
                      key="__local__"
                      className={cn(
                        "relative shrink-0 rounded-lg overflow-hidden cursor-pointer",
                        "w-24 h-16 sm:w-32 sm:h-[72px]",
                        speakingId === "__local__" && "ring-2 ring-green-400"
                      )}
                      onClick={() => setPinnedId(null)}
                      data-testid="thumbnail-local"
                    >
                      <LocalTile
                        videoRef={localVideoRef}
                        displayName={currentUser.displayName}
                        avatarColor={currentUser.avatarColor}
                        callType={callType}
                        isVideoOff={isVideoOff}
                        isMuted={isMuted}
                        isSpeaking={speakingId === "__local__"}
                      />
                    </div>
                  );
                }
                const p = participants.get(id);
                if (!p) return null;
                return (
                  <div
                    key={id}
                    className={cn(
                      "relative shrink-0 rounded-lg overflow-hidden cursor-pointer",
                      "w-24 h-16 sm:w-32 sm:h-[72px]",
                      speakingId === id && "ring-2 ring-green-400",
                      pinnedId === id && "ring-2 ring-primary"
                    )}
                    onClick={() => setPinnedId(pinnedId === id ? null : id)}
                    data-testid={`thumbnail-${id}`}
                    title={`Pin ${p.displayName}`}
                  >
                    <RemoteTile
                      participant={p}
                      callType={callType}
                      isSpeaking={speakingId === id}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Controls */}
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

// ─── Spotlight tile ─────────────────────────────────────────────────────────

function LocalTile({
  videoRef,
  displayName,
  avatarColor,
  callType,
  isVideoOff,
  isMuted,
  isSpeaking,
  isSpotlight = false,
}: {
  videoRef: React.RefObject<HTMLVideoElement>;
  displayName: string;
  avatarColor: string;
  callType: "voice" | "video";
  isVideoOff: boolean;
  isMuted: boolean;
  isSpeaking?: boolean;
  isSpotlight?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative bg-zinc-800 flex items-center justify-center w-full h-full",
        isSpeaking && isSpotlight && "ring-2 ring-inset ring-green-400"
      )}
    >
      {callType === "video" && !isVideoOff ? (
        <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
      ) : (
        <div className="flex flex-col items-center gap-2">
          <Avatar className={isSpotlight ? "h-20 w-20" : "h-10 w-10"}>
            <AvatarFallback
              style={{ backgroundColor: avatarColor }}
              className="text-white font-semibold"
            >
              {displayName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          {isSpotlight && <span className="text-white text-sm">{displayName}</span>}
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
  isSpeaking,
  isPinned,
  onPin,
  isSpotlight = false,
}: {
  participant: RemoteParticipant;
  callType: "voice" | "video";
  isSpeaking?: boolean;
  isPinned?: boolean;
  onPin?: () => void;
  isSpotlight?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current && participant.stream) {
      videoRef.current.srcObject = participant.stream;
      videoRef.current.play().catch(() => {});
    }
  }, [participant.stream]);

  return (
    <div
      className={cn(
        "relative bg-zinc-800 flex items-center justify-center w-full h-full",
        isSpeaking && isSpotlight && "ring-2 ring-inset ring-green-400"
      )}
    >
      {callType === "video" && participant.stream ? (
        <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
      ) : (
        <div className="flex flex-col items-center gap-2">
          <Avatar className={isSpotlight ? "h-20 w-20" : "h-10 w-10"}>
            <AvatarFallback
              style={{ backgroundColor: participant.avatarColor }}
              className="text-white font-semibold"
            >
              {participant.displayName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          {isSpotlight && (
            <span className="text-white text-sm">{participant.displayName}</span>
          )}
        </div>
      )}
      <div className="absolute bottom-2 left-2">
        <span className="text-xs text-white bg-black/60 px-1.5 py-0.5 rounded">
          {participant.displayName}
        </span>
      </div>
      {isSpotlight && onPin && (
        <button
          className={cn(
            "absolute top-2 right-2 p-1.5 rounded-full bg-black/50 text-white transition-opacity",
            isPinned ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          )}
          onClick={(e) => { e.stopPropagation(); onPin(); }}
          title={isPinned ? "Unpin" : "Pin this participant"}
          data-testid={`button-pin-${participant.id}`}
        >
          <Pin className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
