import { Server as HTTPServer } from "http";
import { WebSocketServer, WebSocket } from "ws";

interface ConnectedClient {
  ws: WebSocket;
  userId: string;
}

class WebSocketService {
  private wss: WebSocketServer | null = null;
  private clients: Map<string, ConnectedClient> = new Map();

  initialize(server: HTTPServer) {
    this.wss = new WebSocketServer({ server, path: "/ws" });

    this.wss.on("connection", (ws: WebSocket) => {
      let clientId: string | null = null;

      ws.on("message", (data: string) => {
        try {
          const message = JSON.parse(data.toString());

          if (message.type === "auth" && message.userId) {
            clientId = message.userId;
            this.clients.set(message.userId, { ws, userId: message.userId });
            console.log(`[WebSocket] User authenticated: ${message.userId}, total clients: ${this.clients.size}`);
            
            this.broadcast({
              type: "user_online",
              userId: message.userId,
            }, message.userId);
          } else if (message.type === "typing" && clientId) {
            this.sendToUser(message.recipientId, {
              type: "user_typing",
              userId: clientId,
              conversationId: message.conversationId,
            });
          } else if (message.type === "stop_typing" && clientId) {
            this.sendToUser(message.recipientId, {
              type: "user_stop_typing",
              userId: clientId,
              conversationId: message.conversationId,
            });
          } 
          // WebRTC Signaling
          else if (message.type === "call_offer" && clientId) {
            console.log(`[WebSocket] Call offer from ${clientId} to ${message.recipientId}`);
            console.log(`[WebSocket] Connected clients:`, Array.from(this.clients.keys()));
            // Forward call offer to recipient
            this.sendToUser(message.recipientId, {
              type: "incoming_call",
              callerId: clientId,
              callerName: message.callerName,
              callerAvatar: message.callerAvatar,
              callType: message.callType,
              offer: message.offer,
            });
          } else if (message.type === "call_answer" && clientId) {
            // Forward answer back to caller
            this.sendToUser(message.callerId, {
              type: "call_answered",
              answer: message.answer,
            });
          } else if (message.type === "call_reject" && clientId) {
            // Notify caller that call was rejected
            this.sendToUser(message.callerId, {
              type: "call_rejected",
            });
          } else if (message.type === "ice_candidate" && clientId) {
            // Forward ICE candidate to the other peer
            this.sendToUser(message.recipientId, {
              type: "ice_candidate",
              candidate: message.candidate,
            });
          } else if (message.type === "call_end" && clientId) {
            // Notify the other party that call ended
            this.sendToUser(message.recipientId, {
              type: "call_ended",
            });
          }
          // Livestream signaling
          else if (message.type === "stream_started" && clientId) {
            // Broadcast to all group members that a stream has started
            this.broadcastToGroup(message.groupId, {
              type: "stream_started",
              streamId: message.streamId,
              streamerId: clientId,
              streamerName: message.streamerName,
              groupId: message.groupId,
            }, clientId);
          } else if (message.type === "stream_ended" && clientId) {
            // Broadcast to all group members that the stream has ended
            this.broadcastToGroup(message.groupId, {
              type: "stream_ended",
              streamId: message.streamId,
              groupId: message.groupId,
            }, clientId);
          } else if (message.type === "stream_offer" && clientId) {
            // Broadcaster sends offer to a specific viewer
            this.sendToUser(message.viewerId, {
              type: "stream_offer",
              streamerId: clientId,
              offer: message.offer,
            });
          } else if (message.type === "stream_answer" && clientId) {
            // Viewer sends answer back to broadcaster
            this.sendToUser(message.streamerId, {
              type: "stream_answer",
              viewerId: clientId,
              answer: message.answer,
            });
          } else if (message.type === "stream_ice_candidate" && clientId) {
            // Forward ICE candidate between broadcaster and viewer
            const targetId = message.targetId;
            this.sendToUser(targetId, {
              type: "stream_ice_candidate",
              fromId: clientId,
              candidate: message.candidate,
            });
          } else if (message.type === "request_stream" && clientId) {
            // Viewer requests to join the stream - forward to broadcaster
            this.sendToUser(message.streamerId, {
              type: "viewer_joined",
              viewerId: clientId,
            });
          }
          // Group call signaling
          else if (message.type === "group_call_started" && clientId) {
            this.broadcastToGroup(message.groupId, {
              type: "group_call_started",
              groupId: message.groupId,
              callerId: clientId,
              callerName: message.callerName,
              callType: message.callType,
            }, clientId);
          } else if (message.type === "group_call_joined" && clientId) {
            this.broadcastToGroup(message.groupId, {
              type: "group_call_joined",
              groupId: message.groupId,
              userId: clientId,
              displayName: message.displayName,
              avatarColor: message.avatarColor,
              callType: message.callType,
            }, clientId);
          } else if (message.type === "group_call_left" && clientId) {
            this.broadcastToGroup(message.groupId, {
              type: "group_call_left",
              groupId: message.groupId,
              userId: clientId,
            }, clientId);
          } else if (message.type === "group_call_offer" && clientId) {
            this.sendToUser(message.targetId, {
              type: "group_call_offer",
              fromId: clientId,
              offer: message.offer,
              groupId: message.groupId,
              callType: message.callType,
              senderName: message.senderName,
              senderAvatar: message.senderAvatar,
            });
          } else if (message.type === "group_call_answer" && clientId) {
            this.sendToUser(message.targetId, {
              type: "group_call_answer",
              fromId: clientId,
              answer: message.answer,
              groupId: message.groupId,
            });
          } else if (message.type === "group_call_ice" && clientId) {
            this.sendToUser(message.targetId, {
              type: "group_call_ice",
              fromId: clientId,
              candidate: message.candidate,
              groupId: message.groupId,
            });
          }
        } catch (error) {
          console.error("WebSocket message error:", error);
        }
      });

      ws.on("close", () => {
        if (clientId) {
          this.clients.delete(clientId);
          
          this.broadcast({
            type: "user_offline",
            userId: clientId,
          }, clientId);
        }
      });

      ws.on("error", (error) => {
        console.error("WebSocket error:", error);
      });
    });
  }

  sendToUser(userId: string, message: any) {
    const client = this.clients.get(userId);
    if (client && client.ws.readyState === WebSocket.OPEN) {
      console.log(`[WebSocket] Sending ${message.type} to user ${userId}`);
      client.ws.send(JSON.stringify(message));
    } else {
      console.log(`[WebSocket] Failed to send ${message.type} to user ${userId} - client ${client ? 'exists but not open' : 'not found'}`);
    }
  }

  broadcast(message: any, excludeUserId?: string) {
    this.clients.forEach((client, userId) => {
      if (userId !== excludeUserId && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(JSON.stringify(message));
      }
    });
  }

  notifyNewMessage(conversationId: string, senderId: string, recipientId: string, message: any) {
    this.sendToUser(recipientId, {
      type: "new_message",
      conversationId,
      senderId,
      message,
    });
  }

  notifyGroupMessage(conversationId: string, senderId: string, memberIds: string[], message: any) {
    memberIds.forEach(memberId => {
      if (memberId !== senderId) {
        this.sendToUser(memberId, {
          type: "new_message",
          conversationId,
          senderId,
          message,
        });
      }
    });
  }

  broadcastToGroup(groupId: string, message: any, excludeUserId?: string) {
    this.clients.forEach((client, userId) => {
      if (userId !== excludeUserId && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(JSON.stringify(message));
      }
    });
  }
}

export const wsService = new WebSocketService();
