import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/UserAvatar";
import { Phone, PhoneOff, Mic, MicOff, Video, VideoOff } from "lucide-react";

interface CallModalProps {
  open: boolean;
  onClose: () => void;
  callType: "video" | "voice";
  otherUser: {
    displayName: string;
    avatarColor: string;
  };
  isOutgoing: boolean;
}

export function CallModal({ open, onClose, callType, otherUser, isOutgoing }: CallModalProps) {
  const [callStatus, setCallStatus] = useState<"calling" | "ringing" | "connected" | "ended">(
    isOutgoing ? "calling" : "ringing"
  );
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!open) return;

    // Initialize media stream
    const initializeMedia = async () => {
      try {
        const constraints = {
          audio: true,
          video: callType === "video" ? { facingMode: "user" } : false,
        };

        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        localStreamRef.current = stream;
        
        console.log("Media stream obtained:", {
          hasVideo: stream.getVideoTracks().length > 0,
          hasAudio: stream.getAudioTracks().length > 0,
          videoTrackSettings: stream.getVideoTracks()[0]?.getSettings()
        });

        // Initialize WebRTC peer connection
        const configuration: RTCConfiguration = {
          iceServers: [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
          ],
        };

        const peerConnection = new RTCPeerConnection(configuration);
        peerConnectionRef.current = peerConnection;

        // Add local stream tracks to peer connection
        stream.getTracks().forEach((track) => {
          peerConnection.addTrack(track, stream);
        });

        // Handle incoming remote stream
        peerConnection.ontrack = (event) => {
          if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = event.streams[0];
            setCallStatus("connected");
          }
        };

        // Handle ICE candidates
        peerConnection.onicecandidate = (event) => {
          if (event.candidate) {
            // TODO: Send ICE candidate to remote peer via WebSocket
            console.log("ICE candidate:", event.candidate);
          }
        };

        // Note: In a real implementation, the call would only transition to "connected"
        // when the remote peer answers via WebSocket signaling

      } catch (error) {
        console.error("Error accessing media devices:", error);
        alert("Failed to access camera/microphone. Please grant permissions and try again.");
        onClose();
      }
    };

    initializeMedia();

    return () => {
      // Cleanup
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => track.stop());
      }
      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
      }
    };
  }, [open, callType]);

  // Separate effect to attach stream to video element whenever it's available
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current && callType === "video") {
      localVideoRef.current.srcObject = localStreamRef.current;
      console.log("Local video srcObject attached/reattached");
      
      localVideoRef.current.play().catch((playError) => {
        console.error("Error playing local video:", playError);
      });
    }
  }, [callStatus, callType]); // Re-run when call status changes (which triggers re-render)

  const handleEndCall = () => {
    setCallStatus("ended");
    onClose();
  };

  const handleToggleMute = () => {
    if (localStreamRef.current) {
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        setIsMuted(!audioTrack.enabled);
      }
    }
  };

  const handleToggleVideo = () => {
    if (localStreamRef.current && callType === "video") {
      const videoTrack = localStreamRef.current.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        setIsVideoOff(!videoTrack.enabled);
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl h-[80vh]" data-testid="call-modal">
        <DialogHeader>
          <DialogTitle>
            {callType === "video" ? "Video Call" : "Voice Call"} - {otherUser.displayName}
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-4">
          {callStatus === "calling" && (
            <div className="w-full h-full flex flex-col items-center justify-center">
              <div className="text-center mb-4">
                <UserAvatar
                  displayName={otherUser.displayName}
                  avatarColor={otherUser.avatarColor}
                  size="lg"
                  isOnline={true}
                />
                <p className="mt-4 text-lg">Calling {otherUser.displayName}...</p>
                <Button
                  size="lg"
                  variant="destructive"
                  onClick={handleEndCall}
                  className="mt-6"
                  data-testid="button-cancel-call"
                >
                  <PhoneOff className="h-5 w-5 mr-2" />
                  Cancel
                </Button>
              </div>
              
              {/* Show local video preview during calling */}
              {callType === "video" && (
                <div className="w-64 h-48 bg-gray-800 rounded-lg overflow-hidden border-2 border-white mt-4">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                    data-testid="local-video-preview"
                  />
                </div>
              )}
            </div>
          )}

          {callStatus === "ringing" && (
            <div className="w-full h-full flex flex-col items-center justify-center">
              <div className="text-center mb-4">
                <UserAvatar
                  displayName={otherUser.displayName}
                  avatarColor={otherUser.avatarColor}
                  size="lg"
                  isOnline={true}
                />
                <p className="mt-4 text-lg">{otherUser.displayName} is calling...</p>
                <div className="flex gap-4 mt-6">
                  <Button
                    size="lg"
                    variant="default"
                    onClick={() => setCallStatus("connected")}
                    data-testid="button-accept-call"
                  >
                    <Phone className="h-5 w-5 mr-2" />
                    Accept
                  </Button>
                  <Button
                    size="lg"
                    variant="destructive"
                    onClick={handleEndCall}
                    data-testid="button-decline-call"
                  >
                    <PhoneOff className="h-5 w-5 mr-2" />
                    Decline
                  </Button>
                </div>
              </div>
              
              {/* Show local video preview during ringing */}
              {callType === "video" && (
                <div className="w-64 h-48 bg-gray-800 rounded-lg overflow-hidden border-2 border-white mt-4">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                    data-testid="local-video-preview"
                  />
                </div>
              )}
            </div>
          )}

          {callStatus === "connected" && (
            <div className="w-full h-full flex flex-col">
              {callType === "video" ? (
                <div className="flex-1 relative bg-black rounded-lg overflow-hidden">
                  {/* Remote video (full screen) */}
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className="w-full h-full object-cover"
                    data-testid="remote-video"
                  />
                  
                  {/* Local video (picture-in-picture) */}
                  <div className="absolute top-4 right-4 w-48 h-36 bg-gray-800 rounded-lg overflow-hidden border-2 border-white">
                    <video
                      ref={localVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                      data-testid="local-video"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center">
                  <UserAvatar
                    displayName={otherUser.displayName}
                    avatarColor={otherUser.avatarColor}
                    size="lg"
                    isOnline={true}
                  />
                </div>
              )}

              {/* Call controls */}
              <div className="flex items-center justify-center gap-4 mt-6">
                <Button
                  size="icon"
                  variant={isMuted ? "destructive" : "secondary"}
                  onClick={handleToggleMute}
                  data-testid="button-toggle-mute"
                >
                  {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </Button>

                {callType === "video" && (
                  <Button
                    size="icon"
                    variant={isVideoOff ? "destructive" : "secondary"}
                    onClick={handleToggleVideo}
                    data-testid="button-toggle-video"
                  >
                    {isVideoOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                  </Button>
                )}

                <Button
                  size="lg"
                  variant="destructive"
                  onClick={handleEndCall}
                  data-testid="button-end-call"
                >
                  <PhoneOff className="h-5 w-5 mr-2" />
                  End Call
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
