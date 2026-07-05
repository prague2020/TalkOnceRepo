# App Store Screenshots — Upload Instructions

## What's in this folder

Five new App Store screenshots for the TalkOnce iOS app, sized exactly **1290 × 2796 px** (iPhone 15 Pro Max / 6.7" display, required by App Store Connect):

| File | Feature shown | Caption |
|---|---|---|
| `1-conversations.png` | Conversation list (Messages screen) | "All your chats. Zero data collected." |
| `2-chat.png` | Active 1:1 chat thread | "Messages that vanish. Conversations that don't." |
| `3-stories.png` | Stories feed | "Share moments. Not your identity." |
| `4-wallet.png` | QP wallet / balance & activity | "Send money as easily as sending a message." |
| `5-settings.png` | Settings / profile screen | "Go fully anonymous. No email required." |

None of these show the login/sign-in screen, which was the reason Apple rejected the previous submission (Guideline 2.3.3 — Accurate Metadata). Each screen shows realistic, representative app content (mock data, no real user info) with a caption overlay at the top describing the feature.

There are also three older screenshot files in this folder (`screenshot_chat.png`, `screenshot_conversations.png`, `screenshot_send_qp.png`) left over from the prior rejected submission — these are the wrong dimensions (1284×2778) and should **not** be uploaded. You can delete them or just ignore them.

## How to upload to App Store Connect

1. Go to [appstoreconnect.apple.com](https://appstoreconnect.apple.com) and sign in.
2. Select **My Apps** → **TalkOnce**.
3. In the left sidebar, select the version you're preparing for submission (or create a new version under **App Store** tab → **+ Version or Platform**).
4. Scroll to the **App Previews and Screenshots** section.
5. Select the **6.7" Display** size category (iPhone 15 Pro Max / 16 Pro Max) — this is the only size required; App Store Connect will scale down for other device sizes automatically if you don't provide them separately.
6. If old rejected screenshots are already attached, remove them first (hover over each image → click the **X** / trash icon).
7. Drag and drop the 5 new PNGs from this folder (`1-conversations.png` through `5-settings.png`) into the upload area, in that numeric order — App Store Connect displays them left-to-right in the order uploaded, and this order tells a clear "what can I do with this app" story (chat → conversation → stories → wallet → privacy).
8. Wait for all 5 to finish uploading and show thumbnails with no error badges.
9. Scroll down and click **Save** (top-right) to persist the changes to this version.
10. Continue through the rest of your App Store Connect submission (What's New text, build selection, etc.) and submit for review as usual.

### Notes
- No further resizing is needed — these are already the exact required pixel dimensions for the 6.7" display size class.
- If you use the same screenshots for the 6.5" (iPhone 11 Pro Max/XS Max) or other display classes, App Store Connect will let you copy from another size — use that instead of re-uploading resized files.
- Double check in the App Store Connect preview that no screenshot shows a login/sign-up screen before submitting, to directly address the prior 2.3.3 rejection reason.
