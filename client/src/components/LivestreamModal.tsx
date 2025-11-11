import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Video, VideoOff, Mic, MicOff, PhoneOff, Users } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface LivestreamModalProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  streamId: string | null;
  isBroadcaster: boolean;
  streamerId?: string;
  sendWebSocketMessage: (message: any) => void;
  currentUserId: string;
}

export function LivestreamModal({
  open,
  onClose,
  groupId,
  streamId,
  isBroadcaster,
  streamerId,
  sendWebSocketMessage,
  currentUserId,
}: LivestreamModalProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [viewerCount, setViewerCount] = useState(0);
  const { toast } = useToast();

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  // Initialize broadcaster stream
  useEffect(() => {
    if (!open || !isBroadcaster) return;

    const initBroadcasterStream = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });

        localStreamRef.current = stream;

        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      } catch (error) {
        console.error("Failed to get user media:", error);
        toast({
          title: "Camera access denied",
          description: "Please allow camera and microphone access",
          variant: "destructive",
        });
      }
    };

    initBroadcasterStream();

    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, [open, isBroadcaster, toast]);

  // Initialize viewer connection
  useEffect(() => {
    if (!open || isBroadcaster || !streamerId) return;

    const initViewerConnection = async () => {
      const pc = new RTCPeerConnection({
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
          { urls: "stun:stun2.l.google.com:19302" },
          // TURN servers for firewall/NAT traversal
          {
            urls: "turn:openrelay.metered.ca:80",
            username: "openrelayproject",
            credential: "openrelayproject",
          },
          {
            urls: "turn:openrelay.metered.ca:443",
            username: "openrelayproject",
            credential: "openrelayproject",
          },
          {
            urls: "turn:openrelay.metered.ca:443?transport=tcp",
            username: "openrelayproject",
            credential: "openrelayproject",
          },
        ],
        iceCandidatePoolSize: 10,
      });

      pc.ontrack = (event) => {
        if (remoteVideoRef.current && event.streams[0]) {
          remoteVideoRef.current.srcObject = event.streams[0];
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWebSocketMessage({
            type: "stream_ice_candidate",
            targetId: streamerId,
            candidate: event.candidate,
          });
        }
      };

      peerConnectionRef.current = pc;

      // Request stream from broadcaster
      sendWebSocketMessage({
        type: "request_stream",
        streamerId,
        viewerId: currentUserId,
      });
    };

    initViewerConnection();

    return () => {
      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
      }
    };
  }, [open, isBroadcaster, streamerId, sendWebSocketMessage, currentUserId]);

  const toggleMute = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach(track => {
        track.enabled = !track.enabled;
      });
      setIsMuted(!isMuted);
    }
  };

  const toggleVideo = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach(track => {
        track.enabled = !track.enabled;
      });
      setIsVideoOff(!isVideoOff);
    }
  };

  const endStream = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => track.stop());
    }

    if (isBroadcaster && streamId) {
      sendWebSocketMessage({
        type: "stream_ended",
        streamId,
        groupId,
      });
    }

    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl h-[80vh]">
        <DialogHeader>
          <DialogTitle>
            {isBroadcaster ? "Live Broadcast" : "Watching Live"}
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 relative bg-black rounded-lg overflow-hidden">
          {isBroadcaster ? (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover"
              data-testid="video-local-stream"
            />
          ) : (
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="w-full h-full object-cover"
              data-testid="video-remote-stream"
            />
          )}

          {isBroadcaster && (
            <div className="absolute top-4 right-4 bg-red-500 text-white px-3 py-1 rounded-full text-sm font-semibold flex items-center gap-2">
              <div className="w-2 h-2 bg-white rounded-full animate-pulse" />
              LIVE
            </div>
          )}

          {isBroadcaster && (
            <div className="absolute top-4 left-4 bg-black/50 text-white px-3 py-1 rounded-full text-sm flex items-center gap-2">
              <Users className="w-4 h-4" />
              {viewerCount} watching
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-4 p-4">
          {isBroadcaster && (
            <>
              <Button
                variant={isMuted ? "destructive" : "secondary"}
                size="icon"
                onClick={toggleMute}
                className="rounded-full h-12 w-12"
                data-testid="button-toggle-mute"
              >
                {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </Button>

              <Button
                variant={isVideoOff ? "destructive" : "secondary"}
                size="icon"
                onClick={toggleVideo}
                className="rounded-full h-12 w-12"
                data-testid="button-toggle-video"
              >
                {isVideoOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
              </Button>
            </>
          )}

          <Button
            variant="destructive"
            size="icon"
            onClick={endStream}
            className="rounded-full h-12 w-12"
            data-testid="button-end-stream"
          >
            <PhoneOff className="h-5 w-5" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
