# WhatsApp webhook and invite flow

## Webhook setup

Configure the Meta webhook callback URL:

```text
https://your-domain.com/api/whatsapp/webhook
```

Set `WHATSAPP_VERIFY_TOKEN` to a random string and use the same value in Meta. Set `WHATSAPP_APP_SECRET` so every POST is signature-verified.

## Invite sequence

1. Manager selects a shift and eligible talent.
2. `POST /api/casting/invite` creates shift invites and conversation sessions.
3. The talent receives a `shift_invite_v1` template with campaign, role, date, report time, venue, and pay.
4. The talent taps Accept or Decline.
5. Accept checks the headcount. If a slot is open, the assignment is created and the talent moves to contract signing. If full, the talent moves to standby.
6. After contract signing, the talent confirms the dress code.
7. Confirmation unlocks venue details and the reporting PIN.

## Conversation states

| State | Trigger | Next state |
|---|---|---|
| awaiting_shift_response | Invite sent | awaiting_contract, standby, or idle |
| awaiting_contract | Talent accepts | awaiting_dress_code |
| awaiting_dress_code | Talent confirms rules | confirmed |
| confirmed | Complete | confirmed |
| standby | Shift full | standby |

## Idempotency

Every inbound provider message ID is stored with a unique constraint. Meta retries do not create duplicate acceptances or duplicate replies.

## Security

- Verify the `X-Hub-Signature-256` header with HMAC SHA-256.
- Normalize phone numbers to the `2547...` format before matching talent.
- Use the service-role client only inside the webhook handler, never in the browser.
- Do not expose venue details or PINs until contract and dress-code gates are complete.

