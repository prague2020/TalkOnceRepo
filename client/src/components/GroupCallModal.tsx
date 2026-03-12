import { useEffect, useRef, useState, useCallback } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Mic, MicOff, PhoneOff, Hand } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

interface RemoteParticipant {
  id: string;
  displayName: string;
  avatarColor: string;
  stream: MediaStream | null;
  pc: RTCPeerConnection;
  isMuted?: boolean;
  handRaised?: boolean;
}

interface GroupCallModalProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  groupName: string;
  currentUser: { id: string; displayName: string; avatarColor: string };
  callType?: "voice" | "video"; // kept for API compatibility, always treated as voice
  sendWebSocketMessage: (msg: any) => void;
  wsMessage?: any;
}

export function GroupCallModal({
  open,
  onClose,
  groupId,
  groupName,
  currentUser,
  sendWebSocketMessage,
  wsMessage,
}: GroupCallModalProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [participants, setParticipants] = useState<Map<string, RemoteParticipant>>(new Map());
  const [isJoined, setIsJoined] = useState(false);
  const [duration, setDuration] = useState(0);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([]);
  const participantsRef = useRef<Map<string, RemoteParticipant>>(new Map());
  const isJoinedRef = useRef(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const sharedAudioCtxRef = useRef<AudioContext | null>(null);
  const audioAnalysersRef = useRef<Map<string, AnalyserNode>>(new Map());
  const speakingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const { toast } = useToast();

  // Create shared AudioContext during user gesture (iOS requirement)
  const ensureAudioContext = useCallback(() => {
    if (!sharedAudioCtxRef.current || sharedAudioCtxRef.current.state === "closed") {
      sharedAudioCtxRef.current = new AudioContext();
    }
    if (sharedAudioCtxRef.current.state === "suspended") {
      sharedAudioCtxRef.current.resume().catch(() => {});
    }
    return sharedAudioCtxRef.current;
  }, []);

  const attachAudioAnalyser = useCallback((id: string, stream: MediaStream) => {
    const ctx = sharedAudioCtxRef.current;
    if (!ctx || ctx.state === "closed") return;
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

  // Poll audio levels every 400ms — detect active speaker
  useEffect(() => {
    if (!isJoined) return;
    speakingIntervalRef.current = setInterval(() => {
      if (audioAnalysersRef.current.size === 0) return;
      let loudestId: string | null = null;
      let loudestLevel = 10;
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
    }, 400);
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
    async (peerId: string, peerDisplayName: string, peerAvatarColor: string, isOfferSide: boolean) => {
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
        // Play remote audio via an Audio element (not video — audio-only room)
        const audio = new Audio();
        audio.srcObject = remoteStream;
        audio.autoplay = true;
        audio.play().catch(() => {});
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
          sendWebSocketMessage({ type: "group_call_ice", targetId: peerId, candidate: event.candidate, groupId });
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
        id: peerId, displayName: peerDisplayName, avatarColor: peerAvatarColor, stream: null, pc,
      };
      participantsRef.current.set(peerId, participant);
      setParticipants((prev) => new Map(prev).set(peerId, participant));

      if (isOfferSide) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWebSocketMessage({
          type: "group_call_offer", targetId: peerId, offer: pc.localDescription,
          groupId, callType: "voice", senderName: currentUser.displayName, senderAvatar: currentUser.avatarColor,
        });
      }

      return pc;
    },
    [fetchIceServers, sendWebSocketMessage, groupId, currentUser, attachAudioAnalyser, detachAudioAnalyser]
  );

  const joinCall = useCallback(async () => {
    try {
      ensureAudioContext();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      localStreamRef.current = stream;
      attachAudioAnalyser("__local__", stream);
      isJoinedRef.current = true;
      setIsJoined(true);
      sendWebSocketMessage({
        type: "group_call_joined", groupId, userId: currentUser.id,
        displayName: currentUser.displayName, avatarColor: currentUser.avatarColor, callType: "voice",
      });
      timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
    } catch {
      toast({ variant: "destructive", title: "Could not access microphone" });
      onClose();
    }
  }, [groupId, currentUser, sendWebSocketMessage, toast, onClose, ensureAudioContext, attachAudioAnalyser]);

  useEffect(() => {
    if (open) joinCall();
    return () => {
      if (isJoinedRef.current) {
        sendWebSocketMessage({ type: "group_call_left", groupId, userId: currentUser.id });
        isJoinedRef.current = false;
      }
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      participantsRef.current.forEach((p) => p.pc.close());
      participantsRef.current.clear();
      audioAnalysersRef.current.clear();
      sharedAudioCtxRef.current?.close().catch(() => {});
      sharedAudioCtxRef.current = null;
      setParticipants(new Map());
      setIsJoined(false);
      setDuration(0);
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
        setParticipants((prev) => { const next = new Map(prev); next.delete(msg.userId); return next; });
      }
    } else if (msg.type === "group_call_offer" && msg.fromId) {
      (async () => {
        const pc = await createPeerConnection(msg.fromId, msg.senderName || "Participant", msg.senderAvatar || "#888", false);
        await pc.setRemoteDescription(new RTCSessionDescription(msg.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendWebSocketMessage({ type: "group_call_answer", targetId: msg.fromId, answer: pc.localDescription, groupId });
      })();
    } else if (msg.type === "group_call_answer" && msg.fromId) {
      participantsRef.current.get(msg.fromId)?.pc.setRemoteDescription(new RTCSessionDescription(msg.answer));
    } else if (msg.type === "group_call_ice" && msg.fromId) {
      const p = participantsRef.current.get(msg.fromId);
      if (p && msg.candidate) p.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
    } else if (msg.type === "group_call_hand_raised") {
      setParticipants((prev) => {
        const next = new Map(prev);
        const p = next.get(msg.userId);
        if (p) next.set(msg.userId, { ...p, handRaised: msg.raised });
        return next;
      });
    }
  }, [wsMessage]);

  const handleLeave = () => {
    sendWebSocketMessage({ type: "group_call_left", groupId, userId: currentUser.id });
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

  const toggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    sendWebSocketMessage({ type: "group_call_hand_raised", groupId, userId: currentUser.id, raised: next });
  };

  const fmt = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  const participantArray = Array.from(participants.values());
  const totalCount = participantArray.length + 1;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleLeave(); }}>
      <DialogContent className="max-w-lg w-full p-0 gap-0 overflow-hidden fixed inset-0 max-h-screen h-screen flex flex-col rounded-none sm:rounded-xl sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:h-auto sm:max-h-[80vh]">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b shrink-0">
          <div>
            <p className="font-semibold">{groupName}</p>
            <p className="text-xs text-muted-foreground">
              Audio room · {totalCount} participant{totalCount !== 1 ? "s" : ""} · {fmt(duration)}
            </p>
          </div>
        </div>

        {/* Participant grid */}
        <div className="flex-1 overflow-y-auto p-5">
          <div className="flex flex-wrap gap-5 justify-center">

            {/* Self */}
            <ParticipantTile
              displayName={currentUser.displayName}
              avatarColor={currentUser.avatarColor}
              isSpeaking={speakingId === "__local__"}
              isMuted={isMuted}
              handRaised={handRaised}
              isYou
            />

            {/* Remote participants */}
            {participantArray.map((p) => (
              <ParticipantTile
                key={p.id}
                displayName={p.displayName}
                avatarColor={p.avatarColor}
                isSpeaking={speakingId === p.id}
                isMuted={p.isMuted}
                handRaised={p.handRaised}
              />
            ))}

            {participantArray.length === 0 && (
              <p className="text-muted-foreground text-sm mt-4">Waiting for others to join…</p>
            )}
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center justify-center gap-3 px-5 py-4 border-t shrink-0">
          <Button
            size="icon"
            variant={isMuted ? "destructive" : "secondary"}
            onClick={toggleMute}
            data-testid="button-group-call-mute"
            title={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </Button>

          <Button
            size="icon"
            variant={handRaised ? "default" : "secondary"}
            onClick={toggleHand}
            data-testid="button-group-call-hand"
            title={handRaised ? "Lower hand" : "Raise hand"}
          >
            <Hand className="h-5 w-5" />
          </Button>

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

// ─── Participant tile ────────────────────────────────────────────────────────

function ParticipantTile({
  displayName,
  avatarColor,
  isSpeaking,
  isMuted,
  handRaised,
  isYou = false,
}: {
  displayName: string;
  avatarColor: string;
  isSpeaking?: boolean;
  isMuted?: boolean;
  handRaised?: boolean;
  isYou?: boolean;
}) {
  return (
    <div className="flex flex-col items-center gap-2 w-20" data-testid={`participant-tile-${displayName}`}>
      <div className="relative">
        {/* Speaking ring */}
        <div
          className={cn(
            "rounded-full transition-all duration-150",
            isSpeaking
              ? "p-[3px] bg-green-400"
              : "p-[3px] bg-transparent"
          )}
        >
          <Avatar className="h-14 w-14">
            <AvatarFallback
              style={{ backgroundColor: avatarColor }}
              className="text-white text-xl font-semibold"
            >
              {displayName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
        </div>

        {/* Muted badge */}
        {isMuted && (
          <div className="absolute -bottom-1 -right-1 bg-destructive rounded-full p-0.5">
            <MicOff className="h-3 w-3 text-white" />
          </div>
        )}

        {/* Hand raised badge */}
        {handRaised && (
          <div className="absolute -top-1 -right-1 bg-yellow-400 rounded-full p-0.5">
            <Hand className="h-3 w-3 text-black" />
          </div>
        )}
      </div>

      <span className="text-xs text-center truncate w-full text-foreground">
        {isYou ? `${displayName} (you)` : displayName}
      </span>
    </div>
  );
}
