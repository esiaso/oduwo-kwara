# Send reminders by WhatsApp

WhatsApp carries the reminders about contributions and events. Birthday wishes and school updates stay on SMS and email.

## Before you start

- The system needs its public `https://` address first. See [Put the system on a server](server.md).
- You need a phone number that is **not** used in the WhatsApp app. It becomes the family's sending number.
- WhatsApp belongs to Meta, whose servers are outside Kenya. Each reminder gives it a member's phone number, first name, and
  the amount due or the event. Make sure your consent form says so, and ask the
  [Data Protection Commissioner](https://www.odpc.go.ke) what else is needed. Members can turn WhatsApp off for themselves.
- WhatsApp also requires that people agreed to hear from you there.
- Each delivered message costs about US$0.005 (checked in December 2026). See
  [Meta's prices](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing), under "Rest of Africa".

## Connect it

1. On [developers.facebook.com](https://developers.facebook.com/apps), create an app for a business and add **WhatsApp** to it.
   Add the family's number and a way to pay.
2. Fill these in in `.env` on the server:

   | Setting | Where to find it |
   |---|---|
   | `WHATSAPP_PHONE_ID` | The app's WhatsApp settings, "Phone number ID" |
   | `WHATSAPP_TOKEN` | A permanent token of a system user, with permission to send and manage WhatsApp messages. The token shown first lasts only a day |
   | `WHATSAPP_APP_SECRET` | The app's basic settings, "App secret" |
   | `WHATSAPP_VERIFY_TOKEN` | Make one up: `openssl rand -hex 16` |

3. Ask WhatsApp to approve the four texts. Use the "WhatsApp Business Account ID" from the same page:
   `docker compose run --rm api node dist/cli/create-whatsapp-templates.js THE-ACCOUNT-ID`
   Approval can take up to a day. Watch it under "Message templates" in WhatsApp Manager.
   **Do not go on until all four are approved.**
4. Start using it: `docker compose up -d`
5. In the app's WhatsApp settings, open "Webhooks". Enter `https://YOUR-ADDRESS/api/messages/whatsapp` and your
   `WHATSAPP_VERIFY_TOKEN`, then subscribe to **messages**. This is how the system learns that a message did not arrive.
6. Under **Family settings, Messages**, choose how reminders are sent.

## What happens when WhatsApp cannot deliver

With "WhatsApp, or SMS when it cannot be used", the same reminder is sent by SMS, or by email when there is no SMS. Both show
under **More, Messages**. Someone who turned those reminders off for SMS does not get one.

The texts are in `apps/api/src/messages/whatsapp-templates.ts`. WhatsApp sends only wording it has approved, so a changed
text needs a new name and a new approval.
