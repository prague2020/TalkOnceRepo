import { Server as HTTPServer } from "http";
import { WebSocketServer, WebSocket } from "ws";

class WebSocketService {
  private wss: WebSocketServer | null = null;
  // Support multiple simultaneous connections per user (multi-tab / multi-device)
  private clients: Map<string, Set<WebSocket>> = new Map();

  initialize(server: HTTPServer) {
    this.wss = new WebSocketServer({ server, path: "/ws" });

    this.wss.on("connection", (ws: WebSocket) => {
      let clientId: string | null = null;

      ws.on("message", (data: string) => {
        try {
          const message = JSON.parse(data.toString());

          if (message.type === "auth" && message.userId) {
            clientId = message.userId;
            if (!this.clients.has(clientId)) {
              this.clients.set(clientId, new Set());
            }
            this.clients.get(clientId)!.add(ws);
            console.log(`[WebSocket] User authenticated: ${clientId}, total users: ${this.clients.size}`);

            this.broadcast({
              type: "user_online",
              userId: clientId,
            }, clientId);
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
            console.log(`[WebSocket] Connected users:`, Array.from(this.clients.keys()));
            this.sendToUser(message.recipientId, {
              type: "incoming_call",
              callerId: clientId,
              callerName: message.callerName,
              callerAvatar: message.callerAvatar,
              callType: message.callType,
              offer: message.offer,
            });
          } else if (message.type === "call_answer" && clientId) {
            this.sendToUser(message.callerId, {
              type: "call_answered",
              answer: message.answer,
            });
          } else if (message.type === "call_reject" && clientId) {
            this.sendToUser(message.callerId, {
              type: "call_rejected",
            });
          } else if (message.type === "ice_candidate" && clientId) {
            this.sendToUser(message.recipientId, {
              type: "ice_candidate",
              candidate: message.candidate,
            });
          } else if (message.type === "call_end" && clientId) {
            this.sendToUser(message.recipientId, {
              type: "call_ended",
            });
          }
          // Livestream signaling
          else if (message.type === "stream_started" && clientId) {
            this.broadcastToGroup(message.groupId, {
              type: "stream_started",
              streamId: message.streamId,
              streamerId: clientId,
              streamerName: message.streamerName,
              groupId: message.groupId,
            }, clientId);
          } else if (message.type === "stream_ended" && clientId) {
            this.broadcastToGroup(message.groupId, {
              type: "stream_ended",
              streamId: message.streamId,
              groupId: message.groupId,
            }, clientId);
          } else if (message.type === "stream_offer" && clientId) {
            this.sendToUser(message.viewerId, {
              type: "stream_offer",
              streamerId: clientId,
              offer: message.offer,
            });
          } else if (message.type === "stream_answer" && clientId) {
            this.sendToUser(message.streamerId, {
              type: "stream_answer",
              viewerId: clientId,
              answer: message.answer,
            });
          } else if (message.type === "stream_ice_candidate" && clientId) {
            this.sendToUser(message.targetId, {
              type: "stream_ice_candidate",
              fromId: clientId,
              candidate: message.candidate,
            });
          } else if (message.type === "request_stream" && clientId) {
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
          const sockets = this.clients.get(clientId);
          if (sockets) {
            sockets.delete(ws);
            if (sockets.size === 0) {
              this.clients.delete(clientId);
              this.broadcast({
                type: "user_offline",
                userId: clientId,
              }, clientId);
            }
          }
        }
      });

      ws.on("error", (error) => {
        console.error("WebSocket error:", error);
      });
    });
  }

  sendToUser(userId: string, message: any) {
    const sockets = this.clients.get(userId);
    if (!sockets || sockets.size === 0) {
      console.log(`[WebSocket] No connections for user ${userId} (${message.type})`);
      return;
    }
    const payload = JSON.stringify(message);
    sockets.forEach(ws => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    });
  }

  broadcast(message: any, excludeUserId?: string) {
    const payload = JSON.stringify(message);
    this.clients.forEach((sockets, userId) => {
      if (userId === excludeUserId) return;
      sockets.forEach(ws => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(payload);
        }
      });
    });
  }

  // DM: attempt delivery to both recipient AND sender (for sender's other open tabs/devices)
  notifyNewMessage(conversationId: string, senderId: string, recipientId: string, message: any) {
    const payload = { type: "new_message", conversationId, senderId, message };
    this.sendToUser(recipientId, payload);
    this.sendToUser(senderId, payload);
  }

  // Group: attempt delivery to all members with open connections
  notifyGroupMessage(conversationId: string, senderId: string, memberIds: string[], message: any) {
    const payload = { type: "new_message", conversationId, senderId, message };
    memberIds.forEach(memberId => {
      this.sendToUser(memberId, payload);
    });
  }

  broadcastToGroup(groupId: string, message: any, excludeUserId?: string) {
    const payload = JSON.stringify(message);
    this.clients.forEach((sockets, userId) => {
      if (userId === excludeUserId) return;
      sockets.forEach(ws => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(payload);
        }
      });
    });
  }
}

export const wsService = new WebSocketService();
