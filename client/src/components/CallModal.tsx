import { useEffect, useRef, useState, useCallback } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/UserAvatar";
import { Phone, PhoneOff, Mic, MicOff, Video, VideoOff, Bug, Wifi, WifiOff, Minimize2, Maximize2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { errorCollector } from "@/lib/errorCollector";
import { NativeApp } from "@/lib/native";

interface CallModalProps {
  open: boolean;
  onClose: () => void;
  callType: "video" | "voice";
  otherUser: {
    id: string;
    displayName: string;
    avatarColor: string;
  };
  currentUser: {
    id: string;
    displayName: string;
    avatarColor: string;
  };
  isOutgoing: boolean;
  sendWebSocketMessage: (message: any) => void;
  incomingOffer?: RTCSessionDescriptionInit;
}

export function CallModal({ 
  open, 
  onClose, 
  callType, 
  otherUser, 
  currentUser,
  isOutgoing,
  sendWebSocketMessage,
  incomingOffer
}: CallModalProps) {
  const [callStatus, setCallStatus] = useState<"calling" | "ringing" | "connected" | "reconnecting" | "ended">(
    isOutgoing ? "calling" : "ringing"
  );
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [debugLogs, setDebugLogs] = useState<Array<{ time: string; type: 'log' | 'error'; message: string }>>([]);
  const [isSubmittingBugReport, setIsSubmittingBugReport] = useState(false);
  const [videoAutoplayBlocked, setVideoAutoplayBlocked] = useState(false);
  const [connectionProgress, setConnectionProgress] = useState<string>("Initializing...");
  const [showDebugOverlay, setShowDebugOverlay] = useState(false); // Debug overlay hidden — set true to restore
  const [networkQuality, setNetworkQuality] = useState<"good" | "slow">("good");
  const [isCondensedMode, setIsCondensedMode] = useState(false);
  const [manualCondensedMode, setManualCondensedMode] = useState<boolean | null>(null); // User override
  const networkQualityRef = useRef({ 
    packetsLost: 0, 
    lastPacketsReceived: 0, 
    consecutiveSlowChecks: 0,
    lastBytesReceived: 0,
    lastStatsTime: 0
  });
  const disconnectionTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const { toast } = useToast();
  
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const iceCandidateQueueRef = useRef<RTCIceCandidate[]>([]);
  const statsIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const sendWebSocketMessageRef = useRef(sendWebSocketMessage);
  const currentUserRef = useRef(currentUser);
  const otherUserRef = useRef(otherUser);
  const hasInitializedRef = useRef(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const ringtoneIntervalRef = useRef<NodeJS.Timeout | null>(null);
  
  // Keep refs updated
  useEffect(() => {
    sendWebSocketMessageRef.current = sendWebSocketMessage;
    currentUserRef.current = currentUser;
    otherUserRef.current = otherUser;
  }, [sendWebSocketMessage, currentUser, otherUser]);

  // Debug logging helper with prominent console output
  const addDebugLog = useCallback((message: string, type: 'log' | 'error' = 'log') => {
    const time = new Date().toLocaleTimeString();
    setDebugLogs(prev => [...prev.slice(-29), { time, type, message }]); // Keep last 30 logs
    
    // Update visible progress for key events
    if (message.includes('Step 1:')) setConnectionProgress("Fetching TURN servers...");
    else if (message.includes('Step 3:')) setConnectionProgress("TURN servers ready");
    else if (message.includes('ICE gathering: In progress')) setConnectionProgress("Testing network connectivity...");
    else if (message.includes('TURN relay available')) setConnectionProgress("Network OK - TURN available");
    else if (message.includes('NO TURN relay')) setConnectionProgress("WARNING: No TURN relay!");
    else if (message.includes('ICE connection state: checking')) setConnectionProgress("Connecting to peer...");
    else if (message.includes('ICE connection successful')) setConnectionProgress("Connected!");
    else if (message.includes('ICE connection FAILED')) setConnectionProgress("CONNECTION FAILED");
    else if (message.includes('Only local candidates')) setConnectionProgress("ERROR: Firewall blocking");
    
    // Prominent console logging with clear prefixes
    const prefix = '🔵 [TURN-DEBUG]';
    const errorPrefix = '🔴 [TURN-ERROR]';
    
    if (type === 'error') {
      console.error(`${errorPrefix} ${time}: ${message}`);
    } else {
      console.log(`${prefix} ${time}: ${message}`);
    }
  }, []);

  // Submit bug report with video call debug logs
  const handleSubmitBugReport = useCallback(async () => {
    setIsSubmittingBugReport(true);
    try {
      const browserInfo = errorCollector.getBrowserInfo();
      const consoleErrors = errorCollector.getErrorsAsString();
      
      // Format debug logs for submission
      const debugLogsFormatted = debugLogs
        .map(log => `[${log.time}] ${log.type === 'error' ? 'ERROR' : 'LOG'}: ${log.message}`)
        .join('\n');

      const combinedDebugLogs = `=== Video Call Debug Logs ===\n${debugLogsFormatted}\n\n=== Console Errors ===\n${consoleErrors}`;

      await apiRequest("POST", "/api/error-reports", {
        consoleErrors: consoleErrors || "No console errors",
        debugLogs: combinedDebugLogs,
        url: window.location.href,
        userAgent: navigator.userAgent,
        browserName: browserInfo.browserName,
        browserVersion: browserInfo.browserVersion,
        deviceType: browserInfo.deviceType,
      });

      toast({
        title: "Bug report submitted",
        description: "Thank you! Video call debug logs sent to admin.",
      });

      errorCollector.clearErrors();
    } catch (error) {
      console.error("Failed to submit bug report:", error);
      toast({
        title: "Failed to submit report",
        description: "Please try again later.",
        variant: "destructive",
      });
    } finally {
      setIsSubmittingBugReport(false);
    }
  }, [debugLogs, toast]);

  // Function to play outbound ringing sound (when calling someone)
  const playOutboundRinging = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    
    const playRingTone = () => {
      const ctx = audioContextRef.current!;
      const oscillator1 = ctx.createOscillator();
      const oscillator2 = ctx.createOscillator();
      const gainNode = ctx.createGain();
      
      oscillator1.frequency.value = 440; // A4 note
      oscillator2.frequency.value = 480; // Slightly higher for dual tone
      oscillator1.connect(gainNode);
      oscillator2.connect(gainNode);
      gainNode.connect(ctx.destination);
      
      gainNode.gain.value = 0.1; // Lower volume
      
      oscillator1.start();
      oscillator2.start();
      
      setTimeout(() => {
        oscillator1.stop();
        oscillator2.stop();
      }, 1000); // 1 second ring
    };
    
    // Play immediately
    playRingTone();
    
    // Then repeat every 3 seconds
    ringtoneIntervalRef.current = setInterval(playRingTone, 3000);
  }, []);

  // Function to play inbound ringing sound (when receiving a call)
  const playInboundRinging = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    
    const playRingTone = () => {
      const ctx = audioContextRef.current!;
      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();
      
      oscillator.frequency.value = 523; // C5 note - higher pitched for incoming
      oscillator.connect(gainNode);
      gainNode.connect(ctx.destination);
      
      gainNode.gain.value = 0.15; // Slightly louder for incoming
      
      oscillator.start();
      
      setTimeout(() => {
        oscillator.stop();
      }, 400); // Shorter beep for incoming
      
      // Second beep
      setTimeout(() => {
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.frequency.value = 523;
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        gain2.gain.value = 0.15;
        osc2.start();
        setTimeout(() => osc2.stop(), 400);
      }, 600);
    };
    
    // Play immediately
    playRingTone();
    
    // Then repeat every 2 seconds
    ringtoneIntervalRef.current = setInterval(playRingTone, 2000);
  }, []);

  // Function to stop ringing
  const stopRinging = useCallback(() => {
    if (ringtoneIntervalRef.current) {
      clearInterval(ringtoneIntervalRef.current);
      ringtoneIntervalRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
  }, []);

  // Play ringing sounds based on call status
  useEffect(() => {
    if (callStatus === "calling") {
      playOutboundRinging();
    } else if (callStatus === "ringing") {
      playInboundRinging();
    } else {
      stopRinging();
    }
    
    return () => {
      stopRinging();
    };
  }, [callStatus, playOutboundRinging, playInboundRinging, stopRinging]);

  // Attach local stream when video element mounts or stream changes
  useEffect(() => {
    if (localStreamRef.current && localVideoRef.current && callType === "video") {
      const videoElement = localVideoRef.current;
      
      // Only attach if not already attached
      if (videoElement.srcObject !== localStreamRef.current) {
        addDebugLog("Attaching local stream to video element");
        videoElement.srcObject = localStreamRef.current;
        videoElement.play().catch((err) => {
          addDebugLog(`Error playing local video: ${err}`, 'error');
        });
      }
    }
  }, [callType, addDebugLog]);

  // Attach remote stream when connected - check element's srcObject to prevent re-attachment
  useEffect(() => {
    // Only attach when connected AND we have both stream and element
    if (
      callStatus === "connected" && 
      remoteStreamRef.current && 
      remoteVideoRef.current && 
      callType === "video"
    ) {
      const videoElement = remoteVideoRef.current;
      const currentStream = remoteStreamRef.current;
      
      // Only attach if this specific video element doesn't already have this stream
      if (videoElement.srcObject !== currentStream) {
        addDebugLog("Attaching remote stream to video element");
        videoElement.srcObject = currentStream;
        
        // iOS requires user interaction for unmuted video autoplay
        // Try to play, and if it fails, the user can tap the video to start it
        const playPromise = videoElement.play();
        
        if (playPromise !== undefined) {
          playPromise
            .then(() => {
              addDebugLog("Remote video playing successfully");
              setVideoAutoplayBlocked(false);
            })
            .catch((err) => {
              addDebugLog(`Remote video autoplay blocked (${err.name}): ${err.message}`, 'error');
              setVideoAutoplayBlocked(true);
              
              // On iOS, add a one-time click listener to start playback
              const playOnClick = () => {
                videoElement.play()
                  .then(() => {
                    addDebugLog("Remote video playing after user interaction");
                    setVideoAutoplayBlocked(false);
                  })
                  .catch((e) => addDebugLog(`Still failed to play: ${e}`, 'error'));
              };
              
              videoElement.addEventListener('click', playOnClick, { once: true });
            });
        }
      }
    }
  }, [callStatus, callType, addDebugLog]);

  // Initialize media and peer connection
  useEffect(() => {
    if (!open) {
      hasInitializedRef.current = false;
      return;
    }
    
    // Prevent re-initialization if already initialized
    if (hasInitializedRef.current) {
      addDebugLog("Skipping re-initialization - already initialized");
      return;
    }
    
    hasInitializedRef.current = true;

    const initializeMedia = async () => {
      try {
        // Try to get requested media, with fallback for video calls
        let stream: MediaStream;
        let isAudioOnlyFallback = false;
        
        const audioConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        };
        
        const isLowDataMode = localStorage.getItem("lowDataMode") === "true";
        const videoConstraints = callType === "video" ? (isLowDataMode ? {
          facingMode: "user",
          width: { max: 320 },
          height: { max: 240 },
          frameRate: { max: 15 },
        } : {
          facingMode: "user",
          width: { ideal: 640, max: 1280 },
          height: { ideal: 480, max: 720 },
          frameRate: { ideal: 24, max: 30 }
        }) : false;

        addDebugLog(`Requesting ${callType} media`);
        
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: audioConstraints,
            video: videoConstraints,
          });
          addDebugLog(`Got stream: ${stream.getVideoTracks().length} video, ${stream.getAudioTracks().length} audio tracks`);
        } catch (mediaError: any) {
          // If video call failed due to camera issues, try audio-only fallback
          if (callType === "video" && 
              (mediaError.name === 'NotFoundError' || 
               mediaError.name === 'DevicesNotFoundError' || 
               mediaError.name === 'NotReadableError' ||
               mediaError.name === 'OverconstrainedError')) {
            addDebugLog(`Video acquisition failed (${mediaError.name}) - trying audio-only fallback`, 'error');
            
            try {
              stream = await navigator.mediaDevices.getUserMedia({
                audio: audioConstraints,
                video: false,
              });
              isAudioOnlyFallback = true;
              addDebugLog(`Audio-only fallback successful: ${stream.getAudioTracks().length} audio tracks`);
              
              toast({
                title: "Camera Not Available",
                description: "Continuing with audio only. You can still see the other person if they have video.",
              });
            } catch (audioError) {
              // Audio also failed, rethrow original error
              throw mediaError;
            }
          } else {
            // Not a camera issue or not a video call, rethrow
            throw mediaError;
          }
        }
        
        // Check if all tracks are actually live and usable
        const tracks = stream.getTracks();
        addDebugLog(`Media stream obtained: ${tracks.length} tracks`);
        
        // Check each track's state and remove dead/ending tracks
        const deadTracks: string[] = [];
        tracks.forEach(track => {
          addDebugLog(`Track ${track.kind} - readyState: ${track.readyState}, enabled: ${track.enabled}`);
          
          if (track.readyState === 'ended') {
            deadTracks.push(track.kind);
            stream.removeTrack(track);
            addDebugLog(`Removed dead ${track.kind} track from stream`, 'error');
          }
        });
        
        // If we requested video but don't have a live video track, warn the user
        if (callType === "video" && !stream.getVideoTracks().some(t => t.readyState === 'live')) {
          addDebugLog('No camera available - falling back to audio-only', 'error');
          toast({
            title: "No Camera Found",
            description: "Your camera is not available. Continuing with audio only.",
            variant: "destructive",
          });
        }
        
        localStreamRef.current = stream;

        // Monitor local stream tracks and replace if they end
        stream.getTracks().forEach(track => {
          track.onended = async () => {
            addDebugLog(`Local ${track.kind} track ENDED - attempting to replace`, 'error');
            try {
              // Get new track of the same type
              const newStream = await navigator.mediaDevices.getUserMedia({
                audio: track.kind === 'audio',
                video: track.kind === 'video' ? { facingMode: "user" } : false,
              });
              
              const newTrack = newStream.getTracks()[0];
              addDebugLog(`Replacing ${track.kind} track`);
              
              // Replace track in peer connection
              const sender = peerConnectionRef.current?.getSenders().find(s => s.track?.kind === track.kind);
              if (sender) {
                await sender.replaceTrack(newTrack);
                addDebugLog(`${track.kind} track replaced successfully`);
              }
              
              // Update local stream
              if (localStreamRef.current) {
                localStreamRef.current.removeTrack(track);
                localStreamRef.current.addTrack(newTrack);
              }
            } catch (error) {
              addDebugLog(`Failed to replace ${track.kind} track: ${error}`, 'error');
            }
          };
          track.onmute = () => {
            addDebugLog(`Local ${track.kind} track MUTED`, 'error');
          };
          track.onunmute = () => {
            addDebugLog(`Local ${track.kind} track unmuted`);
          };
        });

        // Attach local stream to video element
        if (localVideoRef.current && callType === "video") {
          localVideoRef.current.srcObject = stream;
          await localVideoRef.current.play().catch((err) => {
            addDebugLog(`Error playing local video: ${err}`, 'error');
          });
        }

        // Check if force relay mode is enabled (for testing TURN servers)
        const forceRelayMode = localStorage.getItem("forceRelayMode") === "true";
        addDebugLog(`Force relay mode: ${forceRelayMode ? 'ENABLED' : 'disabled'}`);
        
        // Fetch TURN credentials from our backend (Metered.ca)
        let iceServers: RTCIceServer[] = [
          // Fallback STUN servers
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun.cloudflare.com:3478" },
        ];
        
        addDebugLog("━━━ TURN SERVER SETUP ━━━");
        try {
          addDebugLog("Step 1: Fetching TURN credentials from Metered.ca...");
          const turnStartTime = Date.now();
          const turnResponse = await fetch("/api/turn-credentials");
          const turnLatency = Date.now() - turnStartTime;
          
          if (turnResponse.ok) {
            const turnData = await turnResponse.json();
            addDebugLog(`Step 2: API responded in ${turnLatency}ms ✓`);
            
            if (turnData.iceServers && Array.isArray(turnData.iceServers)) {
              iceServers = turnData.iceServers;
              
              // Count server types
              let stunCount = 0;
              let turnCount = 0;
              let turnsCount = 0;
              
              iceServers.forEach((server) => {
                const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
                urls.forEach(url => {
                  if (url.startsWith('stun:')) stunCount++;
                  else if (url.startsWith('turns:')) turnsCount++;
                  else if (url.startsWith('turn:')) turnCount++;
                });
              });
              
              addDebugLog(`Step 3: Received ${iceServers.length} servers: ${stunCount} STUN, ${turnCount} TURN, ${turnsCount} TURNS ✓`);
              
              // Log each server for debugging
              iceServers.forEach((server, i) => {
                const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
                const hasAuth = server.username ? '(authenticated)' : '(no auth)';
                urls.forEach(url => {
                  const serverType = url.startsWith('stun:') ? '📡 STUN' : 
                                    url.startsWith('turns:') ? '🔒 TURNS' : '📶 TURN';
                  addDebugLog(`   ${serverType}: ${url} ${hasAuth}`);
                });
              });
              
              addDebugLog("Step 4: TURN credentials configured ✓");
            } else {
              addDebugLog(`❌ Step 2 FAILED: Invalid response format`, 'error');
              addDebugLog(`   Response: ${JSON.stringify(turnData)}`, 'error');
            }
          } else {
            addDebugLog(`❌ Step 1 FAILED: API returned ${turnResponse.status}`, 'error');
            const errorText = await turnResponse.text();
            addDebugLog(`   Error: ${errorText}`, 'error');
            addDebugLog("   Falling back to STUN-only (will fail on restrictive networks)", 'error');
          }
        } catch (error) {
          addDebugLog(`❌ Step 1 FAILED: Network error fetching TURN credentials`, 'error');
          addDebugLog(`   Error: ${error}`, 'error');
          addDebugLog("   Falling back to STUN-only (will fail on restrictive networks)", 'error');
        }
        addDebugLog("━━━━━━━━━━━━━━━━━━━━━━━━");
        
        // Initialize WebRTC peer connection with Metered.ca TURN servers
        const configuration: RTCConfiguration = {
          iceServers,
          iceCandidatePoolSize: 10,
          bundlePolicy: "max-bundle", // Better for mobile - reduces ports needed
          rtcpMuxPolicy: "require", // Required for iOS compatibility
          // Force relay-only mode when testing TURN servers
          iceTransportPolicy: forceRelayMode ? "relay" : "all",
        };

        const peerConnection = new RTCPeerConnection(configuration);
        peerConnectionRef.current = peerConnection;
        
        addDebugLog("Peer connection created");

        // Add local stream tracks to peer connection
        stream.getTracks().forEach((track) => {
          addDebugLog(`Adding local ${track.kind} track to peer connection`);
          peerConnection.addTrack(track, stream);
        });

        if (isLowDataMode) {
          addDebugLog("Low Data Mode: capping bitrates (video 150kbps, audio 16kbps)");
          peerConnection.getSenders().forEach(async (sender) => {
            if (!sender.track) return;
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            if (sender.track.kind === "video") {
              params.encodings[0].maxBitrate = 150_000;
            } else if (sender.track.kind === "audio") {
              params.encodings[0].maxBitrate = 16_000;
            }
            try {
              await sender.setParameters(params);
              addDebugLog(`Bitrate cap applied to ${sender.track.kind} sender`);
            } catch (err) {
              addDebugLog(`Failed to set bitrate cap for ${sender.track.kind}: ${err}`, 'error');
            }
          });
        }

        // Handle incoming remote stream
        peerConnection.ontrack = (event) => {
          addDebugLog(`Received remote track: ${event.track.kind}, streams: ${event.streams.length}, readyState: ${event.track.readyState}`);
          console.log('[CallModal] ontrack event:', event);
          console.log('[CallModal] Remote track:', event.track);
          console.log('[CallModal] Remote streams:', event.streams);
          
          // Monitor track state
          event.track.onended = () => {
            addDebugLog(`Remote ${event.track.kind} track ENDED - continuing with remaining tracks`, 'error');
          };
          
          event.track.onmute = () => {
            addDebugLog(`Remote ${event.track.kind} track MUTED - may unmute soon`, 'error');
          };
          
          event.track.onunmute = () => {
            addDebugLog(`Remote ${event.track.kind} track unmuted`);
            // When video track unmutes, ensure the video is playing
            if (event.track.kind === 'video' && remoteVideoRef.current && remoteStreamRef.current) {
              const videoElement = remoteVideoRef.current;
              if (videoElement.paused) {
                addDebugLog("Track unmuted - resuming video playback");
                videoElement.play().catch(err => {
                  addDebugLog(`Failed to resume video after unmute: ${err.message}`, 'error');
                });
              }
            }
          };
          
          // Store remote stream (ontrack fires for each track - audio and video)
          if (event.streams[0]) {
            const stream = event.streams[0];
            console.log('[CallModal] Remote stream tracks:', stream.getTracks());
            
            // Monitor stream state
            stream.addEventListener('inactive', () => {
              addDebugLog('Remote stream became INACTIVE', 'error');
            });
            
            if (!remoteStreamRef.current) {
              addDebugLog(`Storing remote stream with ${stream.getTracks().length} tracks`);
              remoteStreamRef.current = stream;
              setCallStatus("connected");
            } else if (remoteStreamRef.current !== stream) {
              // Update if it's a different stream
              addDebugLog("Updating remote stream");
              remoteStreamRef.current = stream;
            }
            
            // Attach stream to video element for video calls
            if (remoteVideoRef.current && callType === "video") {
              const videoElement = remoteVideoRef.current;
              const needsNewSrcObject = videoElement.srcObject !== remoteStreamRef.current;
              
              if (needsNewSrcObject) {
                addDebugLog("Attaching remote stream to video element");
                console.log('[CallModal] Attaching remote stream to video element:', videoElement);
                videoElement.srcObject = remoteStreamRef.current;
                
                // Use a small delay to let the srcObject settle before calling play
                // This prevents "play() interrupted by new load request" errors
                setTimeout(() => {
                  if (videoElement.srcObject === remoteStreamRef.current) {
                    videoElement.play().catch((err) => {
                      addDebugLog(`Remote video autoplay issue (${err.name}): ${err.message}`, 'error');
                      console.error('[CallModal] Remote video autoplay issue:', err);
                      // ONLY show overlay for NotAllowedError (iOS permission issue)
                      if (err.name === 'NotAllowedError') {
                        setVideoAutoplayBlocked(true);
                      }
                    });
                  }
                }, 100);
              } else {
                addDebugLog("Remote stream already attached - skipping duplicate attachment");
              }
            }
            
            // ALWAYS attach stream to audio element for voice calls (and as backup for video)
            // This ensures audio plays even when video element is hidden
            if (remoteAudioRef.current) {
              const audioElement = remoteAudioRef.current;
              const needsNewAudioSrc = audioElement.srcObject !== remoteStreamRef.current;
              
              if (needsNewAudioSrc) {
                addDebugLog(`Attaching remote stream to audio element (${callType} call)`);
                audioElement.srcObject = remoteStreamRef.current;
                
                setTimeout(() => {
                  if (audioElement.srcObject === remoteStreamRef.current) {
                    audioElement.play().catch((err) => {
                      addDebugLog(`Remote audio autoplay issue (${err.name}): ${err.message}`, 'error');
                      console.error('[CallModal] Remote audio autoplay issue:', err);
                    });
                  }
                }, 100);
              }
            } else {
              console.log('[CallModal] No audio element ref available');
            }
          } else {
            console.error('[CallModal] ontrack event has no streams!');
            addDebugLog('WARNING: Received track with no associated stream', 'error');
          }
        };

        // Handle ICE candidates with detailed network diagnostics
        peerConnection.onicecandidate = (event) => {
          if (event.candidate) {
            const candidateType = event.candidate.type || 'unknown';
            const protocol = event.candidate.protocol || '';
            const address = event.candidate.address || 'unknown';
            const port = event.candidate.port || 'unknown';
            
            addDebugLog(`ICE candidate: type=${candidateType}, protocol=${protocol}, address=${address}:${port}`);
            
            // Detect TURN relay (good - works through firewalls)
            if (candidateType === 'relay') {
              addDebugLog('✅ TURN relay candidate - will work through strict firewalls/NAT');
            }
            // Detect STUN server reflexive (okay - works through basic NAT)
            else if (candidateType === 'srflx') {
              addDebugLog('✅ STUN server-reflexive candidate - NAT traversal working');
            }
            // Detect host candidate (limited - only works on same network)
            else if (candidateType === 'host') {
              addDebugLog(`⚠️ Host candidate only - may fail if firewall/NAT present`);
            }
            
            sendWebSocketMessage({
              type: "ice_candidate",
              recipientId: otherUser.id,
              candidate: event.candidate,
            });
          } else {
            // ICE gathering complete
            addDebugLog('ICE candidate gathering complete');
          }
        };

        // Monitor connection state
        peerConnection.onconnectionstatechange = () => {
          addDebugLog(`Connection state: ${peerConnection.connectionState}`);
          
          if (peerConnection.connectionState === 'connected') {
            // Clear any pending disconnection timeout
            if (disconnectionTimeoutRef.current) {
              clearTimeout(disconnectionTimeoutRef.current);
              disconnectionTimeoutRef.current = null;
            }
            setCallStatus('connected');
            addDebugLog('Connection restored/established');
          } else if (peerConnection.connectionState === 'failed') {
            addDebugLog('Connection FAILED - attempting recovery', 'error');
            setCallStatus('reconnecting');
            // Start disconnection timeout - only give up after 30 seconds
            if (!disconnectionTimeoutRef.current) {
              disconnectionTimeoutRef.current = setTimeout(() => {
                addDebugLog('Connection failed for 30s - ending call', 'error');
                onClose();
              }, 30000);
            }
          } else if (peerConnection.connectionState === 'disconnected') {
            addDebugLog('Connection DISCONNECTED - attempting to reconnect', 'error');
            setCallStatus('reconnecting');
            // Start disconnection timeout - only give up after 30 seconds
            if (!disconnectionTimeoutRef.current) {
              disconnectionTimeoutRef.current = setTimeout(() => {
                addDebugLog('Disconnected for 30s - ending call', 'error');
                onClose();
              }, 30000);
            }
          } else if (peerConnection.connectionState === 'closed') {
            addDebugLog('Connection CLOSED', 'error');
          }
        };

        // Track signaling state for debugging
        peerConnection.onsignalingstatechange = () => {
          const state = peerConnection.signalingState;
          const stateEmoji = state === 'stable' ? '✓' : state === 'closed' ? '✗' : '⋯';
          addDebugLog(`Signaling state: ${state} ${stateEmoji}`);
        };

        peerConnection.oniceconnectionstatechange = async () => {
          addDebugLog(`ICE connection state: ${peerConnection.iceConnectionState}`);
          
          if (peerConnection.iceConnectionState === 'connected' || peerConnection.iceConnectionState === 'completed') {
            addDebugLog('━━━ CONNECTION ESTABLISHED ━━━');
            addDebugLog('✅ ICE connection successful!');
            
            // Log which candidate pair won and the connection type
            peerConnection.getStats().then(stats => {
              let localType = '';
              let remoteType = '';
              let localAddress = '';
              let remoteAddress = '';
              let protocol = '';
              
              stats.forEach(report => {
                if (report.type === 'candidate-pair' && report.state === 'succeeded') {
                  // Find the actual candidate details
                  stats.forEach(candidateReport => {
                    if (candidateReport.id === report.localCandidateId) {
                      localType = candidateReport.candidateType || 'unknown';
                      localAddress = `${candidateReport.address}:${candidateReport.port}`;
                      protocol = candidateReport.protocol || '';
                    }
                    if (candidateReport.id === report.remoteCandidateId) {
                      remoteType = candidateReport.candidateType || 'unknown';
                      remoteAddress = `${candidateReport.address}:${candidateReport.port}`;
                    }
                  });
                }
              });
              
              if (localType) {
                const connectionMethod = localType === 'relay' ? '📶 TURN Relay' :
                                        localType === 'srflx' ? '📡 STUN (NAT traversal)' :
                                        localType === 'host' ? '🏠 Direct (same network)' : localType;
                addDebugLog(`Connection method: ${connectionMethod}`);
                addDebugLog(`   Local: ${localType} @ ${localAddress}`);
                addDebugLog(`   Remote: ${remoteType} @ ${remoteAddress}`);
                addDebugLog(`   Protocol: ${protocol.toUpperCase()}`);
              }
              addDebugLog("━━━━━━━━━━━━━━━━━━━━━━━━");
            });
            
            // Clear disconnection timeout if ICE is connected
            if (disconnectionTimeoutRef.current) {
              clearTimeout(disconnectionTimeoutRef.current);
              disconnectionTimeoutRef.current = null;
            }
          } else if (peerConnection.iceConnectionState === 'failed') {
            addDebugLog('❌ ICE connection FAILED - likely firewall/NAT issue', 'error');
            addDebugLog('TROUBLESHOOT: Check firewall, antivirus, or corporate network restrictions', 'error');
            setCallStatus('reconnecting');
            // Attempt ICE restart
            try {
              const offer = await peerConnection.createOffer({ iceRestart: true });
              await peerConnection.setLocalDescription(offer);
              addDebugLog('ICE restart offer created, sending to peer');
              sendWebSocketMessage({
                type: "call_offer",
                recipientId: otherUser.id,
                callerName: currentUser.displayName,
                callerAvatar: currentUser.avatarColor,
                callType,
                offer,
              });
            } catch (error) {
              addDebugLog(`ICE restart failed: ${error}`, 'error');
            }
          } else if (peerConnection.iceConnectionState === 'disconnected') {
            addDebugLog('ICE connection DISCONNECTED - will attempt restart if not reconnected in 5s', 'error');
            setCallStatus('reconnecting');
            // Wait 5 seconds to see if it reconnects naturally
            setTimeout(async () => {
              if (peerConnection.iceConnectionState === 'disconnected') {
                addDebugLog('Still disconnected after 5s, attempting ICE restart');
                try {
                  const offer = await peerConnection.createOffer({ iceRestart: true });
                  await peerConnection.setLocalDescription(offer);
                  sendWebSocketMessageRef.current({
                    type: "call_offer",
                    recipientId: otherUserRef.current.id,
                    callerName: currentUserRef.current.displayName,
                    callerAvatar: currentUserRef.current.avatarColor,
                    callType,
                    offer,
                  });
                } catch (error) {
                  addDebugLog(`Delayed ICE restart failed: ${error}`, 'error');
                }
              }
            }, 5000);
          } else if (peerConnection.iceConnectionState === 'closed') {
            addDebugLog('ICE connection CLOSED', 'error');
          }
        };

        peerConnection.onicegatheringstatechange = () => {
          const gatherState = peerConnection.iceGatheringState;
          
          if (gatherState === 'new') {
            addDebugLog("━━━ ICE CANDIDATE GATHERING ━━━");
            addDebugLog("ICE gathering: Starting...");
          } else if (gatherState === 'gathering') {
            addDebugLog("ICE gathering: In progress, testing TURN servers...");
          } else if (gatherState === 'complete') {
            addDebugLog("ICE gathering: Complete!");
            
            // When gathering completes, summarize what types we got
            peerConnection.getStats().then(stats => {
              let hasRelay = false;
              let hasSrflx = false;
              let hasHost = false;
              let relayCandidates: string[] = [];
              let srflxCandidates: string[] = [];
              let hostCandidates: string[] = [];
              
              stats.forEach(report => {
                if (report.type === 'local-candidate') {
                  if (report.candidateType === 'relay') {
                    hasRelay = true;
                    relayCandidates.push(`${report.address}:${report.port} via ${report.relayProtocol || report.protocol}`);
                  }
                  if (report.candidateType === 'srflx') {
                    hasSrflx = true;
                    srflxCandidates.push(`${report.address}:${report.port}`);
                  }
                  if (report.candidateType === 'host') {
                    hasHost = true;
                    hostCandidates.push(`${report.address}:${report.port}`);
                  }
                }
              });
              
              addDebugLog("━━━ NETWORK SUMMARY ━━━");
              addDebugLog(`Host candidates: ${hostCandidates.length} (local network only)`);
              addDebugLog(`STUN candidates: ${srflxCandidates.length} (NAT traversal)`);
              addDebugLog(`TURN candidates: ${relayCandidates.length} (relay through firewall)`);
              
              if (hasRelay) {
                addDebugLog(`✅ SUCCESS: TURN relay available - calls will work through firewalls`);
                relayCandidates.forEach(c => addDebugLog(`   📶 Relay: ${c}`));
              } else if (hasSrflx) {
                addDebugLog(`⚠️  WARNING: STUN working but NO TURN relay`, 'error');
                addDebugLog(`   Calls may FAIL on restrictive networks`, 'error');
                addDebugLog(`   Possible causes:`, 'error');
                addDebugLog(`   - TURN server credentials invalid`, 'error');
                addDebugLog(`   - Firewall blocking TURN ports (80, 443, 3478)`, 'error');
                addDebugLog(`   - Corporate network blocking relay traffic`, 'error');
              } else if (hasHost) {
                addDebugLog('❌ CRITICAL: Only local candidates found!', 'error');
                addDebugLog('   ALL STUN/TURN servers are being blocked', 'error');
                addDebugLog('   Check: VPN, firewall, antivirus, or corporate network', 'error');
              } else {
                addDebugLog('❌ CRITICAL: No candidates found at all!', 'error');
                addDebugLog('   WebRTC may be disabled or blocked', 'error');
              }
              addDebugLog("━━━━━━━━━━━━━━━━━━━━━━━━");
            });
          }
        };

        // Monitor connection quality and switch to condensed mode if slow
        statsIntervalRef.current = setInterval(async () => {
          if (peerConnection.connectionState === 'connected') {
            try {
              const stats = await peerConnection.getStats();
              let totalPacketsLost = 0;
              let totalPacketsReceived = 0;
              let totalBytesReceived = 0;
              let jitter = 0;
              const now = Date.now();
              
              stats.forEach(report => {
                if (report.type === 'inbound-rtp' && report.kind === 'video') {
                  totalPacketsLost += report.packetsLost || 0;
                  totalPacketsReceived += report.packetsReceived || 0;
                  jitter = Math.max(jitter, report.jitter || 0);
                  totalBytesReceived += report.bytesReceived || 0;
                }
              });
              
              const packetsThisInterval = totalPacketsReceived - networkQualityRef.current.lastPacketsReceived;
              const lostThisInterval = totalPacketsLost - networkQualityRef.current.packetsLost;
              
              // Calculate actual bitrate from bytes delta
              const bytesThisInterval = totalBytesReceived - networkQualityRef.current.lastBytesReceived;
              const timeDeltaMs = now - networkQualityRef.current.lastStatsTime;
              const timeDeltaSec = timeDeltaMs > 0 ? timeDeltaMs / 1000 : 2;
              const currentBitrate = timeDeltaSec > 0 ? (bytesThisInterval * 8) / timeDeltaSec / 1000 : 0; // kbps
              
              // Update refs for next interval
              networkQualityRef.current.lastPacketsReceived = totalPacketsReceived;
              networkQualityRef.current.packetsLost = totalPacketsLost;
              networkQualityRef.current.lastBytesReceived = totalBytesReceived;
              networkQualityRef.current.lastStatsTime = now;
              
              // Calculate loss rate for this interval
              let isSlowConnection = false;
              
              // Only evaluate after first interval (when we have a previous sample)
              if (timeDeltaMs > 0 && packetsThisInterval >= 0) {
                const lossRate = (packetsThisInterval + lostThisInterval) > 0 
                  ? (lostThisInterval / (packetsThisInterval + lostThisInterval)) * 100 
                  : 0;
                
                // Consider slow if: >15% packet loss, high jitter (>100ms), or very low bitrate (<100kbps for video)
                if (lossRate > 15 || jitter > 0.1 || (currentBitrate > 0 && currentBitrate < 100)) {
                  isSlowConnection = true;
                  addDebugLog(`Slow connection: loss=${lossRate.toFixed(1)}%, jitter=${(jitter*1000).toFixed(0)}ms, bitrate=${currentBitrate.toFixed(0)}kbps`, 'error');
                }
              }
              
              // Track consecutive slow checks to avoid flickering
              if (isSlowConnection) {
                networkQualityRef.current.consecutiveSlowChecks++;
              } else {
                networkQualityRef.current.consecutiveSlowChecks = Math.max(0, networkQualityRef.current.consecutiveSlowChecks - 1);
              }
              
              // Switch to slow mode after 3 consecutive slow checks, back to good after 3 good checks
              const newQuality = networkQualityRef.current.consecutiveSlowChecks >= 3 ? "slow" : 
                                 networkQualityRef.current.consecutiveSlowChecks === 0 ? "good" : networkQuality;
              
              if (newQuality !== networkQuality) {
                setNetworkQuality(newQuality);
                // Auto-switch to condensed mode when slow (unless user manually overrode)
                if (manualCondensedMode === null) {
                  setIsCondensedMode(newQuality === "slow");
                }
              }
            } catch (error) {
              // Stats collection failed, not critical
            }
          }
        }, 2000);

        // If outgoing call, create and send offer
        if (isOutgoing) {
          addDebugLog("━━━ SIGNALING: OUTGOING CALL ━━━");
          addDebugLog("Step 1: Creating SDP offer...");
          const offer = await peerConnection.createOffer();
          addDebugLog(`Step 2: Offer created (${offer.sdp?.length || 0} bytes)`);
          
          await peerConnection.setLocalDescription(offer);
          addDebugLog("Step 3: Local description set ✓");
          console.log('[CallModal] Created offer:', offer);
          console.log('[CallModal] Local description set:', peerConnection.localDescription);
          
          addDebugLog(`Step 4: Sending offer to ${otherUserRef.current.displayName} (${otherUserRef.current.id})`);
          sendWebSocketMessageRef.current({
            type: "call_offer",
            recipientId: otherUserRef.current.id,
            callerName: currentUserRef.current.displayName,
            callerAvatar: currentUserRef.current.avatarColor,
            callType,
            offer,
          });
          addDebugLog("Step 5: Offer sent via WebSocket ✓");
          addDebugLog("Waiting for answer from recipient...");
          addDebugLog("━━━━━━━━━━━━━━━━━━━━━━━━");
        } else {
          addDebugLog("━━━ SIGNALING: INCOMING CALL ━━━");
          addDebugLog(`Received call from ${otherUserRef.current.displayName}`);
          addDebugLog("Waiting for user to accept/decline...");
          addDebugLog("━━━━━━━━━━━━━━━━━━━━━━━━");
        }
        // For incoming call, just initialize media and wait for user to accept

      } catch (error: any) {
        const errorName = error?.name || 'Unknown';
        const errorMessage = error?.message || String(error);
        
        addDebugLog(`Error accessing media devices: ${errorName} - ${errorMessage}`, 'error');
        
        // Provide specific error messages based on error type
        if (errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError') {
          toast({
            title: "Camera/Microphone Permission Denied",
            description: callType === "video" 
              ? "Please allow camera and microphone access in your browser settings to make video calls."
              : "Please allow microphone access in your browser settings to make voice calls.",
            variant: "destructive",
          });
        } else if (errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError') {
          toast({
            title: "No Camera/Microphone Found",
            description: callType === "video"
              ? "No camera or microphone detected on your device."
              : "No microphone detected on your device.",
            variant: "destructive",
          });
        } else if (errorName === 'NotReadableError') {
          toast({
            title: "Camera/Microphone In Use",
            description: "Your camera or microphone is already being used by another application. Please close other apps and try again.",
            variant: "destructive",
          });
        } else {
          toast({
            title: "Media Access Failed",
            description: `Failed to access ${callType === "video" ? "camera/microphone" : "microphone"}: ${errorMessage}`,
            variant: "destructive",
          });
        }
        
        onClose();
      }
    };

    initializeMedia();

    return () => {
      // Cleanup
      addDebugLog("Cleaning up call resources");
      
      // Sync debug logs to global collector so they persist after call ends
      setDebugLogs(currentLogs => {
        errorCollector.addCallDebugLogs(currentLogs);
        console.log('🔵 [TURN-DEBUG] Synced', currentLogs.length, 'debug logs to global collector for bug reports');
        return currentLogs;
      });
      
      if (statsIntervalRef.current) {
        clearInterval(statsIntervalRef.current);
        statsIntervalRef.current = null;
      }
      if (disconnectionTimeoutRef.current) {
        clearTimeout(disconnectionTimeoutRef.current);
        disconnectionTimeoutRef.current = null;
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => track.stop());
      }
      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
      }
      localStreamRef.current = null;
      remoteStreamRef.current = null;
    };
  }, [open, callType, isOutgoing]);

  // Handle accepting incoming call
  const handleAcceptCall = useCallback(async () => {
    if (!peerConnectionRef.current || !incomingOffer) {
      addDebugLog("❌ Cannot accept: No peer connection or offer", 'error');
      return;
    }

    try {
      addDebugLog("━━━ SIGNALING: ACCEPTING CALL ━━━");
      addDebugLog(`Step 1: Setting remote description (offer: ${incomingOffer.sdp?.length || 0} bytes)`);
      console.log('[CallModal] Incoming offer:', incomingOffer);
      await peerConnectionRef.current.setRemoteDescription(new RTCSessionDescription(incomingOffer));
      addDebugLog("Step 2: Remote description set ✓");
      console.log('[CallModal] Remote description set:', peerConnectionRef.current.remoteDescription);
      
      // Process any queued ICE candidates
      const queuedCount = iceCandidateQueueRef.current.length;
      addDebugLog(`Step 3: Processing ${queuedCount} queued ICE candidates`);
      while (iceCandidateQueueRef.current.length > 0) {
        const candidate = iceCandidateQueueRef.current.shift();
        if (candidate) {
          await peerConnectionRef.current.addIceCandidate(candidate);
        }
      }
      if (queuedCount > 0) addDebugLog(`Step 3: Added ${queuedCount} candidates ✓`);
      
      addDebugLog("Step 4: Creating SDP answer...");
      // Create answer with options to handle asymmetric media (caller has video, we might not)
      const answerOptions: RTCAnswerOptions = {
        offerToReceiveAudio: true,
        offerToReceiveVideo: callType === "video", // We can receive video even if we can't send it
      };
      const answer = await peerConnectionRef.current.createAnswer(answerOptions);
      addDebugLog(`Step 5: Answer created (${answer.sdp?.length || 0} bytes)`);
      
      await peerConnectionRef.current.setLocalDescription(answer);
      addDebugLog("Step 6: Local description set ✓");
      console.log('[CallModal] Created answer:', answer);
      console.log('[CallModal] Local description set:', peerConnectionRef.current.localDescription);
      
      addDebugLog(`Step 7: Sending answer to caller ${otherUserRef.current.displayName}`);
      sendWebSocketMessageRef.current({
        type: "call_answer",
        callerId: otherUserRef.current.id,
        answer,
      });
      addDebugLog("Step 8: Answer sent via WebSocket ✓");
      addDebugLog("━━━━━━━━━━━━━━━━━━━━━━━━");
      addDebugLog("Waiting for ICE connection...");
      
      setCallStatus("connected");
    } catch (error) {
      addDebugLog(`❌ Error accepting call: ${error}`, 'error');
      console.error('[CallModal] Error accepting call:', error);
    }
  }, [otherUser.id, sendWebSocketMessage, incomingOffer, addDebugLog, callType]);

  // Handle rejecting incoming call
  const handleRejectCall = useCallback(() => {
    // Stop all media tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        track.stop();
        addDebugLog(`Stopped ${track.kind} track`);
      });
    }
    
    sendWebSocketMessageRef.current({
      type: "call_reject",
      callerId: otherUserRef.current.id,
    });
    onClose();
  }, [onClose, addDebugLog]);

  // Handle ending call
  const handleEndCall = useCallback(() => {
    // Stop all media tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        track.stop();
        addDebugLog(`Stopped ${track.kind} track`);
      });
    }
    
    sendWebSocketMessageRef.current({
      type: "call_end",
      recipientId: otherUserRef.current.id,
    });
    setCallStatus("ended");
    onClose();
  }, [onClose, addDebugLog]);

  // Handle receiving answer from remote peer
  const handleCallAnswered = useCallback(async (answer: RTCSessionDescriptionInit) => {
    if (!peerConnectionRef.current) {
      addDebugLog("❌ Received answer but no peer connection!", 'error');
      return;
    }
    
    try {
      addDebugLog("━━━ SIGNALING: RECEIVED ANSWER ━━━");
      addDebugLog(`Step 1: Got answer from recipient (${answer.sdp?.length || 0} bytes)`);
      console.log('[CallModal] Received answer:', answer);
      
      await peerConnectionRef.current.setRemoteDescription(new RTCSessionDescription(answer));
      addDebugLog("Step 2: Remote description set ✓");
      console.log('[CallModal] Remote description set:', peerConnectionRef.current.remoteDescription);
      
      // Process any queued ICE candidates
      const queuedCount = iceCandidateQueueRef.current.length;
      addDebugLog(`Step 3: Processing ${queuedCount} queued ICE candidates`);
      while (iceCandidateQueueRef.current.length > 0) {
        const candidate = iceCandidateQueueRef.current.shift();
        if (candidate) {
          console.log('[CallModal] Adding queued ICE candidate:', candidate);
          await peerConnectionRef.current.addIceCandidate(candidate);
        }
      }
      if (queuedCount > 0) addDebugLog(`Step 3: Added ${queuedCount} candidates ✓`);
      
      addDebugLog("━━━━━━━━━━━━━━━━━━━━━━━━");
      addDebugLog("Signaling complete! Waiting for ICE connection...");
      setConnectionProgress("Signaling done, connecting...");
      
      setCallStatus("connected");
    } catch (error) {
      addDebugLog(`❌ Error handling answer: ${error}`, 'error');
      console.error('[CallModal] Error handling answer:', error);
    }
  }, [addDebugLog]);

  // Handle receiving ICE candidate from remote peer
  const handleIceCandidate = useCallback(async (candidate: RTCIceCandidateInit) => {
    const candidateType = candidate.candidate?.includes('relay') ? 'relay' : 
                         candidate.candidate?.includes('srflx') ? 'srflx' : 
                         candidate.candidate?.includes('host') ? 'host' : 'unknown';
    
    // If no peer connection yet, queue the candidate for later
    if (!peerConnectionRef.current) {
      addDebugLog(`📥 Remote ICE (${candidateType}): Queued (no peer connection yet)`);
      iceCandidateQueueRef.current.push(new RTCIceCandidate(candidate));
      return;
    }

    try {
      console.log('[CallModal] Received ICE candidate:', candidate);
      
      // If we have a remote description, add the candidate immediately
      if (peerConnectionRef.current.remoteDescription) {
        addDebugLog(`📥 Remote ICE (${candidateType}): Added`);
        await peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(candidate));
      } else {
        // Queue the candidate until we have a remote description
        addDebugLog(`📥 Remote ICE (${candidateType}): Queued (no remote desc yet)`);
        iceCandidateQueueRef.current.push(new RTCIceCandidate(candidate));
      }
    } catch (error) {
      addDebugLog(`❌ Error adding remote ICE: ${error}`, 'error');
      console.error('[CallModal] Error adding ICE candidate:', error);
    }
  }, [addDebugLog]);

  // Expose handlers for parent component to call
  useEffect(() => {
    (window as any).handleCallAnswered = handleCallAnswered;
    (window as any).handleIceCandidate = handleIceCandidate;
    
    // Process any ICE candidates that were queued before handler was ready
    const pendingCandidates = (window as any).pendingIceCandidates;
    if (pendingCandidates && pendingCandidates.length > 0) {
      addDebugLog(`Processing ${pendingCandidates.length} pre-queued ICE candidates`);
      pendingCandidates.forEach((candidate: RTCIceCandidateInit) => {
        handleIceCandidate(candidate);
      });
      (window as any).pendingIceCandidates = [];
    }
    
    return () => {
      delete (window as any).handleCallAnswered;
      delete (window as any).handleIceCandidate;
    };
  }, [handleCallAnswered, handleIceCandidate, addDebugLog]);

  // End call when app goes to background (native) or tab becomes hidden (web)
  useEffect(() => {
    if (!open) return;

    let ended = false;

    const endCallOnce = () => {
      if (ended) return;
      ended = true;
      handleEndCall();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        endCallOnce();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    let nativeListenerHandle: { remove: () => Promise<void> } | undefined;
    let cancelled = false;

    const registerNativeListener = async () => {
      const handle = NativeApp.addStateChangeListener((state) => {
        if (!state.isActive) {
          endCallOnce();
        }
      });
      if (handle) {
        const resolved = await handle;
        if (cancelled) {
          resolved.remove();
        } else {
          nativeListenerHandle = resolved;
        }
      }
    };

    registerNativeListener();

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (nativeListenerHandle) {
        nativeListenerHandle.remove();
      }
    };
  }, [open, handleEndCall]);

  // Cleanup when modal closes
  useEffect(() => {
    if (!open) {
      // Stop all media tracks when modal closes
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => {
          track.stop();
        });
        localStreamRef.current = null;
      }
      if (remoteStreamRef.current) {
        remoteStreamRef.current = null;
      }
      if (peerConnectionRef.current) {
        peerConnectionRef.current.close();
        peerConnectionRef.current = null;
      }
      // Clear debug logs
      setDebugLogs([]);
    }
  }, [open]);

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

  const handleDialogClose = useCallback((isOpen: boolean) => {
    if (!isOpen) {
      // When dialog is closed via X or Escape, end the call properly
      handleEndCall();
    }
  }, [handleEndCall]);

  // Determine if we should show full-screen video
  const isVideoConnected = (callStatus === "connected" || callStatus === "reconnecting") && callType === "video";
  const showFullScreen = isVideoConnected && !isCondensedMode;
  
  // Toggle condensed mode handler
  const handleToggleCondensedMode = () => {
    const newMode = !isCondensedMode;
    setIsCondensedMode(newMode);
    setManualCondensedMode(newMode); // Mark as user override
  };

  return (
    <Dialog open={open} onOpenChange={handleDialogClose}>
      <DialogContent 
        className={showFullScreen 
          ? "fixed inset-0 w-screen h-screen max-w-none max-h-none m-0 p-0 rounded-none border-0 bg-black translate-x-0 translate-y-0 overflow-hidden"
          : "max-w-4xl h-[80vh]"
        } 
        data-testid="call-modal"
      >
        {/* Header - only show when not full-screen video */}
        {!showFullScreen && (
          <DialogHeader>
            <DialogTitle>
              {callType === "video" ? "Video Call" : "Voice Call"} - {otherUser.displayName}
            </DialogTitle>
          </DialogHeader>
        )}

        {/* Hidden audio element for voice calls - ALWAYS MOUNTED to ensure audio plays */}
        <audio
          ref={remoteAudioRef}
          autoPlay
          playsInline
          data-testid="remote-audio"
          style={{ display: 'none' }}
        />

        {/* FULL-SCREEN VIDEO LAYOUT (WhatsApp-style) */}
        <div className={`${isVideoConnected ? "flex flex-col h-full" : "hidden"}`}>
          {/* Slow connection banner */}
          {networkQuality === "slow" && isCondensedMode && (
            <div className="bg-amber-500/90 text-black px-4 py-2 flex items-center justify-center gap-2 text-sm font-medium">
              <WifiOff className="h-4 w-4" />
              Slow internet = condensed screen
              <Button 
                size="sm" 
                variant="outline" 
                className="ml-2 h-6 px-2 text-xs bg-white/20 border-black/30 hover:bg-white/30"
                onClick={handleToggleCondensedMode}
              >
                <Maximize2 className="h-3 w-3 mr-1" />
                Expand
              </Button>
            </div>
          )}
          
          {/* Video container - full screen or condensed */}
          <div className={`relative flex-1 bg-black ${isCondensedMode ? "max-w-2xl mx-auto w-full" : ""}`}>
            {/* Remote video - fills container */}
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="w-full h-full object-cover"
              data-testid="remote-video"
            />
            
            {/* Local video - picture-in-picture in corner */}
            <div className={`absolute bg-gray-800 rounded-lg overflow-hidden border-2 border-white/50 shadow-lg z-10 ${
              isCondensedMode 
                ? "bottom-20 right-4 w-24 h-18" 
                : "bottom-24 right-6 w-48 h-36"
            }`}>
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
                data-testid="local-video"
              />
            </div>
            
            {/* Caller info overlay at top */}
            <div className="absolute top-0 left-0 right-0 bg-gradient-to-b from-black/60 to-transparent p-4 z-10">
              <div className="flex items-center gap-3">
                <UserAvatar
                  displayName={otherUser.displayName}
                  avatarColor={otherUser.avatarColor}
                  size="sm"
                  isOnline={true}
                />
                <div>
                  <p className="text-white font-medium text-lg">{otherUser.displayName}</p>
                  <div className="flex items-center gap-2 text-white/70 text-sm">
                    {networkQuality === "good" ? (
                      <><Wifi className="h-3 w-3" /> Good connection</>
                    ) : (
                      <><WifiOff className="h-3 w-3 text-amber-400" /> Poor connection</>
                    )}
                  </div>
                </div>
                
                {/* Full-screen toggle button */}
                <Button
                  size="icon"
                  variant="ghost"
                  className="ml-auto text-white hover:bg-white/20"
                  onClick={handleToggleCondensedMode}
                  data-testid="button-toggle-fullscreen"
                >
                  {isCondensedMode ? <Maximize2 className="h-5 w-5" /> : <Minimize2 className="h-5 w-5" />}
                </Button>
              </div>
            </div>
            
            {/* Controls at bottom */}
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-6 z-10">
              <div className="flex items-center justify-center gap-4">
                <Button
                  size="icon"
                  variant={isMuted ? "destructive" : "secondary"}
                  className="h-14 w-14 rounded-full"
                  onClick={handleToggleMute}
                  data-testid="button-toggle-mute-fullscreen"
                >
                  {isMuted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
                </Button>

                <Button
                  size="icon"
                  variant={isVideoOff ? "destructive" : "secondary"}
                  className="h-14 w-14 rounded-full"
                  onClick={handleToggleVideo}
                  data-testid="button-toggle-video-fullscreen"
                >
                  {isVideoOff ? <VideoOff className="h-6 w-6" /> : <Video className="h-6 w-6" />}
                </Button>
                
                {/* Debug toggle hidden — restore by removing className="hidden" */}
                <Button
                  size="icon"
                  variant={showDebugOverlay ? "default" : "secondary"}
                  className="h-14 w-14 rounded-full hidden"
                  onClick={() => setShowDebugOverlay(!showDebugOverlay)}
                  data-testid="button-toggle-debug-fullscreen"
                >
                  <Bug className="h-6 w-6" />
                </Button>

                <Button
                  size="lg"
                  variant="destructive"
                  className="h-14 px-8 rounded-full"
                  onClick={handleEndCall}
                  data-testid="button-end-call-fullscreen"
                >
                  <PhoneOff className="h-6 w-6" />
                </Button>
              </div>
            </div>
            
            {/* Reconnecting overlay */}
            {callStatus === "reconnecting" && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/50 z-20">
                <div className="text-center text-white">
                  <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white mx-auto mb-3"></div>
                  <p className="text-lg font-semibold">Reconnecting...</p>
                </div>
              </div>
            )}
            
            {/* Autoplay blocked overlay */}
            {videoAutoplayBlocked && callStatus === "connected" && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/70 cursor-pointer z-20"
                   onClick={() => {
                     if (remoteVideoRef.current) {
                       remoteVideoRef.current.play()
                         .then(() => setVideoAutoplayBlocked(false))
                         .catch((e) => console.error("Failed to play:", e));
                     }
                   }}>
                <div className="text-center text-white">
                  <div className="bg-white/20 rounded-full p-6 mb-4 mx-auto w-24 h-24 flex items-center justify-center">
                    <Video className="h-12 w-12" />
                  </div>
                  <p className="text-lg font-semibold">Tap to start video</p>
                  <p className="text-sm text-gray-300 mt-1">iOS requires interaction to play video</p>
                </div>
              </div>
            )}
            
            {/* Debug overlay */}
            {showDebugOverlay && (
              <div className="absolute top-20 left-4 right-4 bg-black/80 text-white p-3 rounded-lg text-xs font-mono z-30 max-h-40 overflow-y-auto">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-green-400 font-bold">{connectionProgress}</span>
                  <button 
                    onClick={() => setShowDebugOverlay(false)}
                    className="text-gray-400 hover:text-white"
                  >
                    [x]
                  </button>
                </div>
                <div className="space-y-0.5">
                  {debugLogs.slice(-5).map((log, i) => (
                    <div key={i} className={log.type === 'error' ? 'text-red-400' : 'text-gray-300'}>
                      {log.message}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-4 relative">
          {/* Connection Status Debug Overlay - Always visible during call setup */}
          {showDebugOverlay && (callStatus === "calling" || callStatus === "ringing") && (
            <div className="absolute bottom-4 left-4 right-4 bg-black/80 text-white p-3 rounded-lg text-sm font-mono z-30 max-h-48 overflow-y-auto">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-gray-400">Connection Progress</span>
                <button 
                  onClick={() => setShowDebugOverlay(false)}
                  className="text-gray-400 hover:text-white text-xs"
                >
                  [Hide]
                </button>
              </div>
              <div className="text-green-400 font-bold mb-2">{connectionProgress}</div>
              <div className="space-y-1 text-xs">
                {debugLogs.slice(-8).map((log, i) => (
                  <div key={i} className={log.type === 'error' ? 'text-red-400' : 'text-gray-300'}>
                    {log.message}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Calling state */}
          <div className={`w-full h-full flex flex-col items-center justify-center ${
            callStatus === "calling" ? "" : "hidden"
          }`}>
            <div className="text-center mb-4">
              <UserAvatar
                displayName={otherUser.displayName}
                avatarColor={otherUser.avatarColor}
                size="lg"
                isOnline={true}
              />
              <p className="mt-4 text-lg">Calling {otherUser.displayName}...</p>
              <p className="mt-2 text-sm text-gray-400">{connectionProgress}</p>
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
          </div>

          {/* Ringing state */}
          <div className={`w-full h-full flex flex-col items-center justify-center ${
            callStatus === "ringing" ? "" : "hidden"
          }`}>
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
                  onClick={handleAcceptCall}
                  data-testid="button-accept-call"
                >
                  <Phone className="h-5 w-5 mr-2" />
                  Accept
                </Button>
                <Button
                  size="lg"
                  variant="destructive"
                  onClick={handleRejectCall}
                  data-testid="button-decline-call"
                >
                  <PhoneOff className="h-5 w-5 mr-2" />
                  Decline
                </Button>
              </div>
            </div>
          </div>

          {/* Connected state - Voice calls only (video uses full-screen layout above) */}
          <div className={`w-full h-full flex flex-col ${
            (callStatus === "connected" || callStatus === "reconnecting") && callType === "voice" ? "" : "hidden"
          }`}>
            <div className="flex-1 flex items-center justify-center relative">
              <UserAvatar
                displayName={otherUser.displayName}
                avatarColor={otherUser.avatarColor}
                size="lg"
                isOnline={true}
              />
              {callStatus === "reconnecting" && (
                <div className="absolute inset-0 flex items-center justify-center bg-background/80">
                  <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-3"></div>
                    <p className="text-lg font-semibold">Reconnecting...</p>
                    <p className="text-sm text-muted-foreground mt-1">Attempting to restore connection</p>
                  </div>
                </div>
              )}
            </div>
              
            {/* Debug overlay for voice calls */}
            {showDebugOverlay && (
              <div className="absolute top-4 left-4 right-4 bg-black/70 text-white p-2 rounded-lg text-xs font-mono z-30 max-h-32 overflow-y-auto">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-green-400 font-bold">{connectionProgress}</span>
                  <button 
                    onClick={() => setShowDebugOverlay(false)}
                    className="text-gray-400 hover:text-white"
                  >
                    [x]
                  </button>
                </div>
                <div className="space-y-0.5">
                  {debugLogs.slice(-5).map((log, i) => (
                    <div key={i} className={log.type === 'error' ? 'text-red-400' : 'text-gray-300'}>
                      {log.message}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-center gap-4 mt-6 relative z-30">
              <Button
                size="icon"
                variant={isMuted ? "destructive" : "secondary"}
                onClick={handleToggleMute}
                data-testid="button-toggle-mute"
              >
                {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </Button>
              
              {/* Debug toggle hidden — restore by removing className="hidden" */}
              <Button
                size="icon"
                variant={showDebugOverlay ? "default" : "secondary"}
                className="hidden"
                onClick={() => setShowDebugOverlay(!showDebugOverlay)}
                data-testid="button-toggle-debug"
                title="Toggle connection info"
              >
                <Bug className="h-5 w-5" />
              </Button>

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
        </div>

        {/* Bug Report Button hidden — restore by removing the outer false && */}
        {false && !showFullScreen && (
          <div className="border-t border-border mt-4 pt-2 relative z-30">
            <Button
              variant="outline"
              size="sm"
              onClick={handleSubmitBugReport}
              disabled={isSubmittingBugReport || debugLogs.length === 0}
              className="w-full gap-2"
              data-testid="button-report-video-bug"
            >
              <Bug className="h-4 w-4" />
              {isSubmittingBugReport ? "Sending..." : "Report Video Call Issue"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
